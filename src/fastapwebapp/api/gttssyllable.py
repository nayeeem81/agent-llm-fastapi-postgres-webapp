# src/fastapwebapp/api/gttssyllable.py
import json
import os
import re
from typing import Literal

import librosa
import numpy as np
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel
from pydub import AudioSegment
from scipy.signal import butter, filtfilt, find_peaks

from fastapwebapp.config import config

router_gttssyllable = APIRouter(prefix="/syllables", tags=["GTTS Syllables"])

STORAGE_ROOT = str(config.STORAGE_ROOT)
GENERATED_DIR = os.path.join(STORAGE_ROOT, "generated")


class SyllableSliderUpdate(BaseModel):
    sentence_id: int
    mode: Literal["natural", "count"] = "natural"
    word_index: int
    syllable_index: int
    new_frequency_shift: float = 0.0
    new_amplitude_db: float = 0.0


class SyllableConsolidateRequest(BaseModel):
    sentence_id: int
    mode: Literal["natural", "count"] = "natural"
    sentence_pitch_shift: float = 0.0
    sentence_volume_db: float = 0.0
    syllable_adjustments: list[dict] = []


# ==========================================================================
# SYLLABLE SLICING HELPERS (FAST IN-MEMORY NATURAL RMS + COUNT LENGTH)
# ==========================================================================
def split_word_by_vowel_clusters(word: str) -> list[str]:
    """Splits a word into text chunks based on vowel clusters (count/length method)."""
    clean_word = re.sub(r"[^a-zA-Z]", "", word)
    if not clean_word:
        return [word] if word else []
    if len(clean_word) <= 3:
        return [clean_word]

    syllables = re.findall(
        r"[^aeiouyAEIOUY]*[aeiouyAEIOUY]+(?:[^aeiouyAEIOUY](?![aeiouyAEIOUY]))*",
        clean_word,
    )
    joined = "".join(syllables)
    if len(joined) < len(clean_word) and syllables:
        syllables[-1] += clean_word[len(joined) :]

    return syllables if syllables else [clean_word]


def _bandpass_vowel_filter(
    y: np.ndarray, sr: int, lowcut: float = 300.0, highcut: float = 3000.0
) -> np.ndarray:
    """Isolates human vowel formants (300-3000 Hz) and suppresses fricative consonants."""
    nyq = 0.5 * sr
    if highcut >= nyq:
        highcut = nyq - 100.0
    b, a = butter(N=4, Wn=[lowcut / nyq, highcut / nyq], btype="band")
    return filtfilt(b, a, y)


def detect_natural_rms_intervals_from_segment(
    word_audio: AudioSegment,
    min_syllable_ms: int = 140,
    prominence_threshold: float = 0.08,
) -> list[tuple[int, int]]:
    """
    Fast in-memory RMS vowel peak & valley detector directly from PyDub AudioSegment
    (avoids disk/resampling overhead per word).
    """
    total_ms = len(word_audio)
    sr = word_audio.frame_rate
    mono = word_audio.set_channels(1)
    samples = np.array(mono.get_array_of_samples(), dtype=np.float32)

    if len(samples) < 1024:
        return [(0, total_ms)]

    max_val = np.max(np.abs(samples))
    if max_val > 0:
        samples = samples / max_val

    y_vowels = _bandpass_vowel_filter(samples, sr)
    hop_length = 256
    frame_length = 1024
    rms = librosa.feature.rms(
        y=y_vowels, frame_length=frame_length, hop_length=hop_length
    )[0]

    if rms.max() > 0:
        rms = rms / rms.max()

    min_frames = max(1, int((min_syllable_ms / 1000.0) * sr / hop_length))
    peaks, _ = find_peaks(rms, distance=min_frames, prominence=prominence_threshold)

    if len(peaks) <= 1:
        return [(0, total_ms)]

    cut_points_ms = [0]
    for i in range(len(peaks) - 1):
        p1, p2 = peaks[i], peaks[i + 1]
        valley_frame = p1 + int(np.argmin(rms[p1:p2]))
        valley_ms = int((valley_frame * hop_length / sr) * 1000)
        cut_points_ms.append(valley_ms)
    cut_points_ms.append(total_ms)

    return [
        (cut_points_ms[i], cut_points_ms[i + 1]) for i in range(len(cut_points_ms) - 1)
    ]


def generate_dual_syllable_files(sentence_id: int) -> dict:
    """
    Generates BOTH syllable JSONs & WAV sets from metadata_{sentence_id}.json without overwriting it:
      1. syllables_natural_{sentence_id}.json (Acoustic RMS vowel peak + valley detection)
      2. syllables_count_{sentence_id}.json   (Proportional vowel-cluster length slicing)
    """
    metadata_path = os.path.normpath(
        os.path.join(GENERATED_DIR, f"metadata_{sentence_id}.json")
    )
    if not os.path.exists(metadata_path):
        raise FileNotFoundError(f"Base metadata not found: {metadata_path}")

    with open(metadata_path, "r", encoding="utf-8") as f:
        metadata = json.load(f)

    out_natural_dir = os.path.normpath(
        os.path.join(
            GENERATED_DIR, "segments", f"sentence_{sentence_id}", "syllables_natural"
        )
    )
    out_count_dir = os.path.normpath(
        os.path.join(
            GENERATED_DIR, "segments", f"sentence_{sentence_id}", "syllables_count"
        )
    )
    os.makedirs(out_natural_dir, exist_ok=True)
    os.makedirs(out_count_dir, exist_ok=True)

    natural_words = []
    count_words = []

    for word_item in metadata.get("words_timeline", []):
        word_idx = word_item["word_index"]
        word_text = word_item["text"]
        word_rel_path = word_item["segment_file"]
        word_start_offset = word_item.get("start_time", 0.0)
        word_abs_path = os.path.normpath(os.path.join(STORAGE_ROOT, word_rel_path))

        if not os.path.exists(word_abs_path):
            continue

        word_audio = AudioSegment.from_wav(word_abs_path)
        clean_word = (
            "".join(c for c in word_text if c.isalnum()).lower() or f"w{word_idx}"
        )

        # --- METHOD A: NATURAL ACOUSTIC RMS SLICING (IN-MEMORY) ---
        nat_intervals = detect_natural_rms_intervals_from_segment(word_audio)
        nat_entries = []
        for syl_idx, (start_ms, end_ms) in enumerate(nat_intervals, start=1):
            seg = word_audio[start_ms:end_ms]
            if len(seg) > 15:
                seg = seg.fade_in(5).fade_out(5)

            fname = f"word_{word_idx:03d}_{clean_word}_nat_{syl_idx:02d}.wav"
            seg.export(os.path.join(out_natural_dir, fname), format="wav")
            rel_path = (
                f"generated/segments/sentence_{sentence_id}/syllables_natural/{fname}"
            )

            local_s = round(start_ms / 1000.0, 3)
            local_e = round(end_ms / 1000.0, 3)
            nat_entries.append(
                {
                    "syllable_index": syl_idx,
                    "label": f"{word_text} [{syl_idx}]",
                    "local_start_time": local_s,
                    "local_end_time": local_e,
                    "global_start_time": round(word_start_offset + local_s, 3),
                    "global_end_time": round(word_start_offset + local_e, 3),
                    "syllable_file": rel_path,
                    "applied_frequency_shift_hz": 0.0,
                    "applied_amplitude_db": 0.0,
                }
            )

        natural_words.append(
            {
                "word_index": word_idx,
                "original_word": word_text,
                "word_segment_file": word_rel_path,
                "syllable_count": len(nat_entries),
                "syllables": nat_entries,
            }
        )

        # --- METHOD B: COUNT / PROPORTIONAL LENGTH SLICING ---
        syl_chunks = split_word_by_vowel_clusters(word_text)
        total_chars = sum(len(s) for s in syl_chunks) or 1
        word_dur_ms = len(word_audio)
        cursor_ms = 0
        cnt_entries = []

        for syl_idx, syl_text in enumerate(syl_chunks, start=1):
            slice_ms = int(word_dur_ms * (len(syl_text) / total_chars))
            end_ms = (
                word_dur_ms
                if syl_idx == len(syl_chunks)
                else min(word_dur_ms, cursor_ms + slice_ms)
            )

            seg = word_audio[cursor_ms:end_ms]
            if len(seg) > 15:
                seg = seg.fade_in(5).fade_out(5)

            clean_syl = (
                "".join(c for c in syl_text if c.isalnum()).lower() or f"s{syl_idx}"
            )
            fname = f"word_{word_idx:03d}_{clean_syl}_cnt_{syl_idx:02d}.wav"
            seg.export(os.path.join(out_count_dir, fname), format="wav")
            rel_path = (
                f"generated/segments/sentence_{sentence_id}/syllables_count/{fname}"
            )

            local_s = round(cursor_ms / 1000.0, 3)
            local_e = round(end_ms / 1000.0, 3)
            cnt_entries.append(
                {
                    "syllable_index": syl_idx,
                    "label": syl_text,
                    "local_start_time": local_s,
                    "local_end_time": local_e,
                    "global_start_time": round(word_start_offset + local_s, 3),
                    "global_end_time": round(word_start_offset + local_e, 3),
                    "syllable_file": rel_path,
                    "applied_frequency_shift_hz": 0.0,
                    "applied_amplitude_db": 0.0,
                }
            )
            cursor_ms = end_ms

        count_words.append(
            {
                "word_index": word_idx,
                "original_word": word_text,
                "word_segment_file": word_rel_path,
                "syllable_count": len(cnt_entries),
                "syllables": cnt_entries,
            }
        )

    base_header = {
        "sentence_id": sentence_id,
        "original_sentence": metadata.get("original_sentence", ""),
        "master_mp3_path": metadata.get(
            "master_mp3_path", f"generated/sentence_{sentence_id}.mp3"
        ),
        "source_metadata_path": f"generated/metadata_{sentence_id}.json",
        "total_duration_seconds": metadata.get("total_duration_seconds", 0.0),
    }

    nat_json_path = os.path.normpath(
        os.path.join(GENERATED_DIR, f"syllables_natural_{sentence_id}.json")
    )
    cnt_json_path = os.path.normpath(
        os.path.join(GENERATED_DIR, f"syllables_count_{sentence_id}.json")
    )

    with open(nat_json_path, "w", encoding="utf-8") as f:
        json.dump(
            {**base_header, "mode": "natural", "words": natural_words},
            f,
            indent=4,
            ensure_ascii=False,
        )

    with open(cnt_json_path, "w", encoding="utf-8") as f:
        json.dump(
            {**base_header, "mode": "count", "words": count_words},
            f,
            indent=4,
            ensure_ascii=False,
        )

    return {
        "natural_json": f"generated/syllables_natural_{sentence_id}.json",
        "count_json": f"generated/syllables_count_{sentence_id}.json",
    }


def apply_pitch_and_volume(
    audio_segment: AudioSegment, pitch_shift: float, gain_db: float
) -> AudioSegment:
    """Applies pitch shift and volume gain (dB) to a syllable segment."""
    modified = audio_segment
    if pitch_shift != 0.0:
        new_sample_rate = int(modified.frame_rate * (2.0**pitch_shift))
        modified = modified._spawn(
            modified.raw_data, overrides={"frame_rate": new_sample_rate}
        )
        modified = modified.set_frame_rate(audio_segment.frame_rate)
    if gain_db != 0.0:
        modified = modified + gain_db
    return modified


# ==========================================================================
# FASTAPI ENDPOINTS FOR UI DROPDOWN, SLIDERS & CONSOLIDATION
# ==========================================================================
@router_gttssyllable.get("/{sentence_id}")
async def get_syllable_metadata(
    sentence_id: int,
    mode: Literal["natural", "count"] = Query(default="natural"),
):
    """Fetches syllables_natural_{id}.json or syllables_count_{id}.json cleanly without 404 spam."""
    filename = f"syllables_{mode}_{sentence_id}.json"
    json_path = os.path.normpath(os.path.join(GENERATED_DIR, filename))

    if not os.path.exists(json_path):
        return {"ready": False, "sentence_id": sentence_id, "mode": mode}

    with open(json_path, "r", encoding="utf-8") as f:
        data = json.load(f)
    return {"ready": True, **data}


@router_gttssyllable.post("/update-slider")
async def update_syllable_slider(data: SyllableSliderUpdate):
    """Updates pitch & volume for a single syllable and re-consolidates sentence_{id}.mp3."""
    json_filename = f"syllables_{data.mode}_{data.sentence_id}.json"
    json_path = os.path.normpath(os.path.join(GENERATED_DIR, json_filename))
    master_mp3_path = os.path.normpath(
        os.path.join(GENERATED_DIR, f"sentence_{data.sentence_id}.mp3")
    )

    if not os.path.exists(json_path):
        raise HTTPException(status_code=404, detail=f"Missing file: {json_filename}")

    with open(json_path, "r", encoding="utf-8") as f:
        syl_data = json.load(f)

    target_found = False
    consolidated_audio = AudioSegment.empty()

    for word_entry in syl_data.get("words", []):
        for syl_entry in word_entry.get("syllables", []):
            if (
                word_entry["word_index"] == data.word_index
                and syl_entry["syllable_index"] == data.syllable_index
            ):
                syl_entry["applied_frequency_shift_hz"] = data.new_frequency_shift
                syl_entry["applied_amplitude_db"] = data.new_amplitude_db
                target_found = True

            syl_wav_path = os.path.normpath(
                os.path.join(STORAGE_ROOT, syl_entry["syllable_file"])
            )
            if not os.path.exists(syl_wav_path):
                raise HTTPException(
                    status_code=404, detail=f"Missing syllable WAV: {syl_wav_path}"
                )

            seg = AudioSegment.from_wav(syl_wav_path)
            seg = apply_pitch_and_volume(
                seg,
                syl_entry["applied_frequency_shift_hz"],
                syl_entry["applied_amplitude_db"],
            )
            consolidated_audio += seg

    if not target_found:
        raise HTTPException(
            status_code=404,
            detail=f"Word {data.word_index} / Syllable {data.syllable_index} not found in {json_filename}.",
        )

    consolidated_audio.export(master_mp3_path, format="mp3")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(syl_data, f, indent=4, ensure_ascii=False)

    return {
        "status": "success",
        "mode": data.mode,
        "sentence_id": data.sentence_id,
        "mp3_relative_path": f"generated/sentence_{data.sentence_id}.mp3",
    }


@router_gttssyllable.post("/consolidate-modifications")
async def consolidate_syllable_modifications(data: SyllableConsolidateRequest):
    """Creates a NEW versioned MP3 and JSON without overwriting original sentence_{id}.mp3 or base JSONs."""
    json_filename = f"syllables_{data.mode}_{data.sentence_id}.json"
    json_path = os.path.normpath(os.path.join(GENERATED_DIR, json_filename))

    if not os.path.exists(json_path):
        raise HTTPException(
            status_code=404, detail=f"Missing syllable metadata: {json_filename}"
        )

    with open(json_path, "r", encoding="utf-8") as f:
        syl_data = json.load(f)

    adj_map = {
        (int(item["word_index"]), int(item["syllable_index"])): item
        for item in data.syllable_adjustments
    }

    consolidated_audio = AudioSegment.empty()

    for word_entry in syl_data.get("words", []):
        w_idx = int(word_entry["word_index"])
        for syl_entry in word_entry.get("syllables", []):
            s_idx = int(syl_entry["syllable_index"])
            adj = adj_map.get((w_idx, s_idx), {})

            pitch = float(adj.get("pitch_shift", 0.0)) + float(
                data.sentence_pitch_shift
            )
            vol = float(adj.get("volume_db", 0.0)) + float(data.sentence_volume_db)

            syl_entry["applied_frequency_shift_hz"] = float(adj.get("pitch_shift", 0.0))
            syl_entry["applied_amplitude_db"] = float(adj.get("volume_db", 0.0))

            syl_wav_path = os.path.normpath(
                os.path.join(STORAGE_ROOT, syl_entry["syllable_file"])
            )
            if not os.path.exists(syl_wav_path):
                raise HTTPException(
                    status_code=404, detail=f"Missing syllable WAV: {syl_wav_path}"
                )

            seg = AudioSegment.from_wav(syl_wav_path)
            seg = apply_pitch_and_volume(seg, pitch, vol)
            consolidated_audio += seg

    mod_num = 1
    while True:
        mod_tag = f"syl_{data.mode}_mod_{mod_num:03d}"
        out_mp3_name = f"sentence_{data.sentence_id}_{mod_tag}.mp3"
        out_mp3_path = os.path.normpath(os.path.join(GENERATED_DIR, out_mp3_name))
        if not os.path.exists(out_mp3_path):
            break
        mod_num += 1

    out_json_name = f"syllables_{data.mode}_{data.sentence_id}_mod_{mod_num:03d}.json"
    out_json_path = os.path.normpath(os.path.join(GENERATED_DIR, out_json_name))

    consolidated_audio.export(out_mp3_path, format="mp3")
    with open(out_json_path, "w", encoding="utf-8") as out_f:
        json.dump(
            {
                **syl_data,
                "mod_tag": mod_tag,
                "applied_sentence_pitch_shift": data.sentence_pitch_shift,
                "applied_sentence_volume_db": data.sentence_volume_db,
            },
            out_f,
            indent=4,
            ensure_ascii=False,
        )

    return {
        "status": "success",
        "data": {
            "mod_tag": mod_tag,
            "assets": {
                "master_mp3": f"generated/{out_mp3_name}",
                "metadata_json": f"generated/{out_json_name}",
            },
        },
    }
