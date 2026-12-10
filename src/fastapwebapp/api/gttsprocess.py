import json
import os
import traceback
from io import BytesIO
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from gtts import gTTS
from pydantic import BaseModel, Field
from pydub import AudioSegment
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

# Adjust these project imports to match your existing module paths
from fastapwebapp.config import config
from fastapwebapp.data.database import async_session, get_db
from fastapwebapp.data.model import Sentence, Word

router_gttsprocess = APIRouter(prefix="/process", tags=["Gtts Processor"])

# ==========================================================================
# DECOUPLED STORAGE CORE INITIALIZATION (/app/storage in Docker, D:\StudioStorage on Windows)
# ==========================================================================
STORAGE_ROOT = str(config.STORAGE_ROOT)
GENERATED_DIR = os.path.join(STORAGE_ROOT, "generated")
SEGMENTS_BASE_DIR = os.path.join(GENERATED_DIR, "segments")

os.makedirs(GENERATED_DIR, exist_ok=True)
os.makedirs(SEGMENTS_BASE_DIR, exist_ok=True)


class TTSRequest(BaseModel):
	text: str = Field(..., min_length=1)
	voice: Literal["male", "female"] = "male"
	language: str = "english"
	speed: float = Field(default=1.0, ge=0.5, le=2.0)


async def generate_tts_and_metadata_task(
	sentence_id: int,
	text: str,
	voice: str = "male",
	language: str = "english",
	speed: float = 1.0,
):
	"""
	AUTO-HEALING WORKER: Compiles TTS audio tracks, saves physical assets to GENERATED_DIR,
	and commits sentence and word metadata structures cleanly without transaction lockups.
	"""
	try:
		language_codes = {"english": "en", "en": "en", "bangla": "bn", "bn": "bn"}
		language_tlds = {"english": "us", "en": "us", "bangla": "com.bd", "bn": "com.bd"}

		lang_key = language.strip().lower()
		language_code = language_codes.get(lang_key, "en")
		language_tld = language_tlds.get(lang_key, "us")

		# Reuse module-level GENERATED_DIR and SEGMENTS_BASE_DIR constants
		absolute_mp3_path = os.path.normpath(os.path.join(GENERATED_DIR, f"sentence_{sentence_id}.mp3"))
		absolute_json_path = os.path.normpath(os.path.join(GENERATED_DIR, f"metadata_{sentence_id}.json"))
		sentence_segments_dir = os.path.join(SEGMENTS_BASE_DIR, f"sentence_{sentence_id}")

		# Portable relative path for DB and JSON metadata
		relative_mp3_path = f"generated/sentence_{sentence_id}.mp3"

		os.makedirs(sentence_segments_dir, exist_ok=True)

		# 1. Download full sentence track from Google TTS
		tts = gTTS(
			text=text,
			lang=language_code,
			tld=language_tld,
			slow=speed < 1.0,
		)
		tts.save(absolute_mp3_path)

		# 2. Slice into sub-words using PyDub
		sound = AudioSegment.from_mp3(absolute_mp3_path)
		words = text.split()

		total_duration = sound.duration_seconds
		duration_per_word = total_duration / len(words) if words else 0

		words_timeline = []
		current_time = 0.0

		with open(absolute_mp3_path, "rb") as audio_file:
			master_mp3_bytes = audio_file.read()

		async with async_session() as session:
			stmt = select(Sentence).where(Sentence.id == sentence_id)
			res = await session.execute(stmt)
			sentence_row = res.scalars().first()

			if not sentence_row:
				print(f"Background Error: Sentence ID {sentence_id} not found in DB.")
				return

			for idx, word in enumerate(words, start=1):
				start_ms = int(current_time * 1000)
				end_ms = int((current_time + duration_per_word) * 1000)

				word_segment = sound[start_ms:end_ms]

				clean_word = "".join(c for c in word if c.isalnum()).lower() or f"token{idx}"
				segment_filename = f"word_{idx:03d}_{clean_word}.wav"

				word_absolute_path = os.path.normpath(os.path.join(sentence_segments_dir, segment_filename))
				word_segment.export(word_absolute_path, format="wav")

				word_relative_path = f"generated/segments/sentence_{sentence_id}/{segment_filename}"

				word_buffer = BytesIO()
				word_segment.export(word_buffer, format="wav")
				word_raw_bytes = word_buffer.getvalue()

				db_word = Word(
					sentence_id=sentence_id,
					text_content=word,
					word_order=idx,
					audio_bytes=word_raw_bytes,
					mp3_file_path=word_relative_path,
				)
				session.add(db_word)

				words_timeline.append({
					"word_index": idx,
					"text": word,
					"start_time": round(current_time, 2),
					"end_time": round(current_time + duration_per_word, 2),
					"segment_file": word_relative_path,
					"applied_frequency_shift_hz": 0.0,
					"applied_amplitude_db": 0.0,
				})
				current_time += duration_per_word

			project_data = {
				"original_sentence": text,
				"voice": voice,
				"language": language_code,
				"tld": language_tld,
				"speed": speed,
				"master_mp3_path": relative_mp3_path,
				"total_duration_seconds": round(total_duration, 2),
				"words_timeline": words_timeline,
			}

			with open(absolute_json_path, "w", encoding="utf-8") as f:
				json.dump(project_data, f, indent=4, ensure_ascii=False)

			sentence_row.audio_bytes = master_mp3_bytes
			sentence_row.mp3_file_path = relative_mp3_path
			sentence_row.original_sentence_json = project_data

			await session.flush()
			await session.commit()
			print(f"Transaction settled successfully! Row entries and file assets initialized for ID #{sentence_id}")

	except Exception as e:
		print(f"Core background compilation crash details: {str(e)}")
		traceback.print_exc()


@router_gttsprocess.post("/generate-speech-processing", status_code=status.HTTP_201_CREATED)
async def generate_speech(
	payload: TTSRequest,
	background_tasks: BackgroundTasks,
	db: AsyncSession = Depends(get_db),
):
	"""
	Receives sentence text and TTS preferences, provisions primary database row entry instantly,
	hands off generation workloads to background tasks, and returns expected asset paths.
	"""
	clean_text = payload.text.strip()
	if not clean_text:
		raise HTTPException(status_code=400, detail="Text cannot be empty or whitespace only.")

	supported_languages = {"english", "en", "bangla", "bn"}
	if payload.language.strip().lower() not in supported_languages:
		raise HTTPException(status_code=400, detail="Language must be English or Bangla.")

	try:
		new_sentence = Sentence(
			text_content=clean_text,
			audio_bytes=None,
			mp3_file_path=None,
			original_sentence_json=None,
			modified_sentence_json=None,
		)
		db.add(new_sentence)

		await db.flush()
		sentence_id = int(new_sentence.id)
		await db.commit()

		background_tasks.add_task(
			generate_tts_and_metadata_task,
			sentence_id=sentence_id,
			text=clean_text,
			voice=payload.voice,
			language=payload.language,
			speed=payload.speed,
		)

		return {
			"status": "processing",
			"sentence_id": sentence_id,
			"message": "Speech tracking record provisioned. Core asset engine initialized in background.",
			"expected_paths": {
				"audio": os.path.normpath(os.path.join(GENERATED_DIR, f"sentence_{sentence_id}.mp3")),
				"json": os.path.normpath(os.path.join(GENERATED_DIR, f"metadata_{sentence_id}.json")),
			},
		}
	except HTTPException:
		raise
	except Exception as e:
		await db.rollback()
		print(f"Route Crash Error Details: {str(e)}")
		traceback.print_exc()
		raise HTTPException(status_code=500, detail=f"Database initialization failure: {str(e)}")
