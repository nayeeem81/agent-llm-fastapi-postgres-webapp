# src\fastapwebapp\api\gttsagent.py
import os
import io
from pathlib import Path
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse, StreamingResponse
from gtts import gTTS
from fastapwebapp.config import config

router_gttsagent = APIRouter(prefix="/agent", tags=["Agent Operations"])

AUDIO_DIR = config.STORAGE_ROOT / "audio_files"
AUDIO_DIR.mkdir(parents=True, exist_ok=True)

@router_gttsagent.get("/generate-tts")
async def generate_tts(text: str, voice: str = "male", language: str = "english", speed: float = 1.0):
	"""
	Stream generated speech. gTTS does not support gender selection or arbitrary speed,
	so speed values below 1 use its slow mode and other values use normal speed.
	"""
	if not text.strip():
		raise HTTPException(status_code=400, detail="Text cannot be empty")

	if voice.lower() not in {"male", "female"}:
		raise HTTPException(status_code=400, detail="Voice must be male or female")

	language_codes = {"english": "en", "en": "en", "bangla": "bn", "bn": "bn"}
	language_code = language_codes.get(language.lower())
	if language_code is None:
		raise HTTPException(status_code=400, detail="Language must be English or Bangla")

	language_tlds = {"english": "us", "en": "us", "bangla": "com.bd", "bn": "com.bd"}
	language_tld = language_tlds.get(language.lower())
	if language_tld is None:
		raise HTTPException(status_code=400, detail="Language must be English or Bangla")

	if not 0.5 <= speed <= 2.0:
		raise HTTPException(status_code=400, detail="Speed must be between 0.5 and 2.0")
		
	try:
		mp3_fp = io.BytesIO()
		tts = gTTS(text=text, lang=language_code, tld=language_tld, slow=speed < 1.0)
		tts.write_to_fp(mp3_fp)
		mp3_fp.seek(0)
		
		return StreamingResponse(
			mp3_fp,
			headers={"Content-Disposition": 'inline; filename="speech.mp3"'},
			media_type="audio/mpeg",
		)
	except Exception as e:
		raise HTTPException(status_code=500, detail=f"Audio runtime stream processing failure: {str(e)}")



@router_gttsagent.get("/play-file/{filename}")
async def play_audio_file(filename: str):
	file_path = AUDIO_DIR / filename
	
	# Debug print: This will print out exactly WHERE the server is looking in your terminal!
	print(f"DEBUG: Looking for file at -> {file_path.resolve()}")
	
	if not file_path.exists() or not file_path.is_file():
		raise HTTPException(status_code=404, detail="File missing on disk")
		
	# Make sure your media_type matches the file extension (.wav or .mp3)
	media_type = "audio/mpeg"

	if filename.endswith(".mp3"): 
		media_type = "audio/mpeg"
	else: 
		media_type = "audio/wav"

	return FileResponse(path=file_path, media_type=media_type)