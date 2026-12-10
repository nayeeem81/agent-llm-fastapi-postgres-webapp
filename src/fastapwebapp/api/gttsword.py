from datetime import datetime, timezone
from io import BytesIO
import json
from pathlib import Path
import re
import traceback
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from pydub import AudioSegment
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from fastapwebapp.config import config
from fastapwebapp.data.database import get_db
from fastapwebapp.data.model import Sentence, SentenceHistory, Word, WordHistory

router_gttsword = APIRouter(prefix="/words", tags=["Word Frequency & Amplitude Customizer"])


class WordAdjustment(BaseModel):
	word_index: int
	pitch_shift: float
	volume_db: float


class ConsolidateRequest(BaseModel):
	sentence_id: int
	sentence_pitch_shift: float = 0.0
	sentence_volume_db: float = 0.0
	adjustments: List[WordAdjustment]


STORAGE_ROOT = Path(config.STORAGE_ROOT).resolve()
GENERATED_DIR = STORAGE_ROOT / "generated"
SEGMENTS_BASE_DIR = GENERATED_DIR / "segments"


def apply_dsp_tweaks(audio: AudioSegment, pitch: float, volume: float) -> AudioSegment:
	"""Modifies the frequency profile and gain metrics of an audio fragment."""
	modified_audio = audio + volume

	if pitch != 0:
		new_sample_rate = int(modified_audio.frame_rate * (2.0 ** pitch))
		spawned = modified_audio._spawn(
			modified_audio.raw_data,
			overrides={"frame_rate": new_sample_rate},
		)
		modified_audio = spawned.set_frame_rate(modified_audio.frame_rate)

	return modified_audio


@router_gttsword.post("/parse/{sentence_id}", status_code=status.HTTP_201_CREATED)
async def parse_sentence_into_words(sentence_id: int, db: AsyncSession = Depends(get_db)):
	"""
	Finds a sentence, parses its string into clean sequential words (preserving Bangla matras),
	and saves them to the 'words' table mapped to their exact chronological order index.
	"""
	try:
		stmt = select(Sentence).where(Sentence.id == sentence_id)
		result = await db.exec(stmt)
		sentence = result.one_or_none()

		if not sentence:
			raise HTTPException(status_code=404, detail=f"Sentence ID {sentence_id} not found.")

		clear_stmt = select(Word).where(Word.sentence_id == sentence_id)
		clear_res = await db.exec(clear_stmt)
		for w in clear_res.all():
			await db.delete(w)

		# Split by whitespace and strip surrounding punctuation so Bangla matras/hasantas stay intact
		raw_tokens = [
			tok.strip(".,!?;:\"'()—–-।")
			for tok in sentence.text_content.split()
			if tok.strip(".,!?;:\"'()—–-।")
		]
		if not raw_tokens:
			raise HTTPException(status_code=400, detail="Sentence string contains no parseable words.")

		new_words = [
			Word(
				sentence_id=sentence.id,
				text_content=token,
				word_order=index,
				audio_bytes=None,
				mp3_file_path=None,
			)
			for index, token in enumerate(raw_tokens, start=1)
		]

		db.add_all(new_words)
		await db.commit()
		return {"message": f"Successfully compiled {len(new_words)} words for Sentence #{sentence_id}."}

	except HTTPException:
		await db.rollback()
		raise
	except Exception as e:
		await db.rollback()
		raise HTTPException(
			status_code=500,
			detail=f"An error occurred while parsing the text layout: {str(e)}",
		)


@router_gttsword.post("/consolidate-modifications")
async def consolidate_modifications(payload: ConsolidateRequest, db: AsyncSession = Depends(get_db)):
    """
    Reads pristine word fragments from STORAGE_ROOT, applies combined pitch/volume modifiers,
    writes versioned outputs (sentence_{id}_mod_001.mp3, metadata_{id}_mod_001.json,
    and word_{idx:03d}_mod_001.wav), and commits database history snapshots.
    """
    try:
        sentence_stmt = select(Sentence).where(Sentence.id == payload.sentence_id)
        sentence_res = await db.execute(sentence_stmt)
        sentence = sentence_res.scalars().first()

        if not sentence:
            raise HTTPException(status_code=404, detail=f"Sentence ID {payload.sentence_id} missing in DB.")

        # Always read from the pristine original metadata_{id}.json so edits never compound distortion
        base_json_path = GENERATED_DIR / f"metadata_{payload.sentence_id}.json"
        sentence_segments_dir = SEGMENTS_BASE_DIR / f"sentence_{payload.sentence_id}"
        sentence_segments_dir.mkdir(parents=True, exist_ok=True)

        if not base_json_path.exists():
            raise HTTPException(
                status_code=404,
                detail=f"Original analysis metadata map missing at: {base_json_path}",
            )

        with open(base_json_path, "r", encoding="utf-8") as f:
            original_data = json.load(f)

        # Determine next sequential mod number (_mod_001, _mod_002, ...)
        existing_mods = sorted(GENERATED_DIR.glob(f"sentence_{payload.sentence_id}_mod_*.mp3"))
        next_mod_num = len(existing_mods) + 1
        mod_tag = f"mod_{next_mod_num:03d}"

        mod_mp3_filename = f"sentence_{payload.sentence_id}_{mod_tag}.mp3"
        mod_json_filename = f"metadata_{payload.sentence_id}_{mod_tag}.json"

        mod_mp3_path = GENERATED_DIR / mod_mp3_filename
        mod_json_path = GENERATED_DIR / mod_json_filename

        adj_map = {item.word_index: item for item in payload.adjustments}
        modified_timeline = []
        consolidated_track = AudioSegment.empty()

        # Archive parent sentence snapshot
        sentence_hist_stmt = select(SentenceHistory).where(SentenceHistory.sentence_id == sentence.id)
        s_hist_res = await db.execute(sentence_hist_stmt)
        next_s_version = len(s_hist_res.scalars().all()) + 1

        db.add(
            SentenceHistory(
                sentence_id=sentence.id,
                text_content=sentence.text_content,
                version=next_s_version,
            )
        )

        for word_meta in original_data["words_timeline"]:
            idx = word_meta["word_index"]
            raw_seg_path = Path(word_meta.get("source_segment_file") or word_meta["segment_file"])
            word_wav_path = raw_seg_path if raw_seg_path.is_absolute() else (STORAGE_ROOT / raw_seg_path)

            if not word_wav_path.exists():
                raise HTTPException(
                    status_code=404,
                    detail=f"Original fragment missing at location: {word_wav_path}",
                )

            raw_word_audio = AudioSegment.from_wav(str(word_wav_path))

            word_pitch = adj_map[idx].pitch_shift if idx in adj_map else 0.0
            word_volume = adj_map[idx].volume_db if idx in adj_map else 0.0

            total_pitch = payload.sentence_pitch_shift + word_pitch
            total_volume = payload.sentence_volume_db + word_volume

            processed_word_audio = apply_dsp_tweaks(raw_word_audio, total_pitch, total_volume)
            consolidated_track += processed_word_audio

            word_buffer = BytesIO()
            processed_word_audio.export(word_buffer, format="wav")
            word_raw_bytes = word_buffer.getvalue()

            word_stmt = select(Word).where(Word.sentence_id == sentence.id, Word.word_order == idx)
            word_res = await db.execute(word_stmt)
            live_word = word_res.scalars().first()

            # Versioned word WAV: word_001_mod_001.wav, word_001_mod_002.wav, ...
            word_mod_filename = f"word_{idx:03d}_{mod_tag}.wav"
            word_relative_mod_path = f"generated/segments/sentence_{payload.sentence_id}/{word_mod_filename}"
            word_absolute_mod_path = STORAGE_ROOT / word_relative_mod_path

            processed_word_audio.export(str(word_absolute_mod_path), format="wav")

            if live_word:
                word_hist_stmt = select(WordHistory).where(WordHistory.word_id == live_word.id)
                w_hist_res = await db.execute(word_hist_stmt)
                next_w_version = len(w_hist_res.scalars().all()) + 1

                db.add(
                    WordHistory(
                        word_id=live_word.id,
                        text_content=live_word.text_content,
                        version=next_w_version,
                    )
                )

                live_word.audio_bytes = word_raw_bytes
                live_word.mp3_file_path = word_relative_mod_path

            modified_word_entry = word_meta.copy()
            modified_word_entry["applied_frequency_shift_hz"] = word_pitch
            modified_word_entry["applied_amplitude_db"] = word_volume
            modified_word_entry["source_segment_file"] = raw_seg_path.as_posix()
            modified_word_entry["segment_file"] = word_relative_mod_path
            modified_timeline.append(modified_word_entry)

        # Build new versioned metadata JSON snapshot
        modified_data = original_data.copy()
        modified_data["mod_version"] = mod_tag
        modified_data["master_mp3_path"] = f"generated/{mod_mp3_filename}"
        modified_data["applied_sentence_pitch_shift"] = payload.sentence_pitch_shift
        modified_data["applied_sentence_volume_db"] = payload.sentence_volume_db
        modified_data["words_timeline"] = modified_timeline

        with open(mod_json_path, "w", encoding="utf-8") as f:
            json.dump(modified_data, f, indent=4, ensure_ascii=False)

        # Export new versioned master MP3 without touching original sentence_{id}.mp3
        consolidated_track.export(str(mod_mp3_path), format="mp3")
        master_buffer = BytesIO()
        consolidated_track.export(master_buffer, format="mp3")

        sentence.audio_bytes = master_buffer.getvalue()
        sentence.mp3_file_path = f"generated/{mod_mp3_filename}"
        sentence.modified_sentence_json = modified_data
        sentence.modified_at = datetime.now(timezone.utc)
        sentence.version = (sentence.version or 1) + 1

        await db.commit()

        return {
            "status": "success",
            "code": status.HTTP_200_OK,
            "message": f"DSP pipeline rendering complete ({mod_tag}). Database synchronized successfully.",
            "data": {
                "sentence_id": payload.sentence_id,
                "mod_tag": mod_tag,
                "version": sentence.version,
                "total_words_processed": len(modified_timeline),
                "modified_at": sentence.modified_at.isoformat(),
                "assets": {
                    "original_mp3": f"generated/sentence_{payload.sentence_id}.mp3",
                    "master_mp3": f"generated/{mod_mp3_filename}",
                    "metadata_json": f"generated/{mod_json_filename}",
                },
            },
        }

    except HTTPException:
        await db.rollback()
        raise
    except Exception as e:
        await db.rollback()
        print(f"Consolidation Error: {str(e)}")
        traceback.print_exc()
        raise HTTPException(
            status_code=500,
            detail=f"Database transaction operations failure: {str(e)}",
        )
