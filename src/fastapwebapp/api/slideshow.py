import json
import mimetypes
import os
from pathlib import Path
from typing import Optional
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

from fastapwebapp.config import config
from fastapwebapp.utils.media_scanner import Folder, process_single_folder
from fastapwebapp.utils.play_scheduler import PlaySchedule, build_play_schedule

router_slideshow = APIRouter(tags=["media"])

media_config = {
	"image_folder": "",
	"mp3_folder_path": "",
	"video_folder_path": "",
}

VALID_IMAGE_EXTENSIONS = (".png", ".jpg", ".jpeg", ".bmp", ".gif", ".webp")
VALID_AUDIO_EXTENSIONS = (".mp3", ".wav", ".flac", ".ogg", ".m4a")
VALID_VIDEO_EXTENSIONS = (".mp4", ".mov", ".avi", ".mkv", ".webm", ".wmv")


class ConfigSchema(BaseModel):
	image_folder: str
	mp3_folder_path: str
	video_folder_path: Optional[str] = ""


class StorySelectSchema(BaseModel):
	folder_name: str


def normalize_media_path(raw_path: str) -> str:
	"""Translates Windows host paths under D:\\StudioStorage to container STORAGE_ROOT."""
	if not raw_path:
		return ""
	cleaned = raw_path.strip().replace("\\", "/")
	for host_prefix in ("D:/StudioStorage", "d:/StudioStorage"):
		if cleaned == host_prefix or cleaned.startswith(host_prefix + "/"):
			rel_part = cleaned[len(host_prefix) :].lstrip("/")
			return os.path.normpath(os.path.join(str(config.STORAGE_ROOT), rel_part))
	return os.path.normpath(raw_path.strip())


@router_slideshow.post("/select-story")
async def select_story_folder(payload: StorySelectSchema):
	"""Sets image, audio, and video paths to the selected story subfolder inside STORIES_DIR."""
	safe_folder = os.path.basename(payload.folder_name.strip())
	story_dir = config.STORIES_DIR / safe_folder

	if not story_dir.is_dir():
		raise HTTPException(
			status_code=404,
			detail=f"Story folder not found: {story_dir}",
		)

	resolved_path = str(story_dir.resolve())
	media_config["image_folder"] = resolved_path
	media_config["mp3_folder_path"] = resolved_path
	media_config["video_folder_path"] = resolved_path
	return {"status": "success", "config": media_config}


@router_slideshow.post("/config")
async def update_config(payload: ConfigSchema):
	"""Updates the active local paths used by the system."""
	img_dir = normalize_media_path(payload.image_folder)
	mp3_dir = normalize_media_path(payload.mp3_folder_path)
	vid_dir = normalize_media_path(payload.video_folder_path or "")

	if img_dir and not os.path.isdir(img_dir):
		raise HTTPException(
			status_code=400,
			detail=f"Image folder path not found: {img_dir}",
		)
	if mp3_dir and not os.path.isdir(mp3_dir):
		raise HTTPException(
			status_code=400,
			detail=f"MP3 folder path not found: {mp3_dir}",
		)
	if vid_dir and not os.path.isdir(vid_dir):
		raise HTTPException(
			status_code=400,
			detail=f"Video folder path not found: {vid_dir}",
		)

	media_config["image_folder"] = img_dir
	media_config["mp3_folder_path"] = mp3_dir
	media_config["video_folder_path"] = vid_dir
	return {"status": "success", "config": media_config}


@router_slideshow.get("/config")
async def get_config():
	"""Returns the current path configurations."""
	return media_config


@router_slideshow.get("/schedule", response_model=PlaySchedule)
async def get_active_story_schedule(rebuild: bool = False):
	"""
	Returns (or generates) <FolderName>_schedule.json for the currently active story.
	Pass ?rebuild=true to force regenerating the schedule from the scanned folder JSON.
	"""
	folder_path = media_config.get("image_folder")
	if not folder_path or not os.path.isdir(folder_path):
		raise HTTPException(status_code=400, detail="No active story folder selected.")

	story_dir = Path(folder_path)
	folder_name = story_dir.name
	schedule_path = story_dir / f"{folder_name}_schedule.json"
	folder_json_path = story_dir / f"{folder_name}.json"

	if schedule_path.is_file() and not rebuild:
		try:
			with open(schedule_path, "r", encoding="utf-8") as f:
				return PlaySchedule(**json.load(f))
		except Exception:
			pass  # Fall through to rebuild if schedule file is corrupted or outdated

	if folder_json_path.is_file():
		with open(folder_json_path, "r", encoding="utf-8") as f:
			folder_obj = Folder(**json.load(f))
	else:
		folder_obj = process_single_folder(folder_name, base_path=story_dir.parent)

	return build_play_schedule(folder_obj, base_path=story_dir.parent)


@router_slideshow.get("/images")
async def get_images():
	"""Returns list of valid image files from configured folder."""
	folder = media_config["image_folder"]
	if not folder or not os.path.isdir(folder):
		return {"images": [], "message": "No valid folder path configured yet."}
	try:
		images = [
			f for f in os.listdir(folder) if f.lower().endswith(VALID_IMAGE_EXTENSIONS)
		]
		return {"images": sorted(images)}
	except Exception as err:
		raise HTTPException(
			status_code=500, detail=f"Failed to read image folder: {str(err)}"
		)


@router_slideshow.get("/images/{filename}")
async def serve_image(filename: str):
	"""Serves individual image file from configured folder."""
	folder = media_config["image_folder"]
	if not folder:
		raise HTTPException(status_code=400, detail="Folder path not set")

	safe_filename = os.path.basename(filename)
	file_path = os.path.join(folder, safe_filename)

	if not os.path.isfile(file_path):
		raise HTTPException(status_code=404, detail="Image not found")
	return FileResponse(file_path)


@router_slideshow.get("/mp3-files")
async def get_mp3_playlist():
	"""Returns list of audio files from configured folder."""
	folder = media_config["mp3_folder_path"]
	if not folder or not os.path.isdir(folder):
		return {"files": [], "message": "No valid MP3 folder path configured yet."}

	try:
		mp3_files = [
			f for f in os.listdir(folder) if f.lower().endswith(VALID_AUDIO_EXTENSIONS)
		]
		return {"files": sorted(mp3_files)}
	except Exception as err:
		raise HTTPException(
			status_code=500, detail=f"Failed to read MP3 folder: {str(err)}"
		)


@router_slideshow.get("/mp3/{filename}")
async def serve_mp3(filename: str):
	"""Serves individual audio file from configured folder."""
	folder = media_config["mp3_folder_path"]
	if not folder:
		raise HTTPException(status_code=400, detail="MP3 folder path not set")

	safe_filename = os.path.basename(filename)
	file_path = os.path.join(folder, safe_filename)

	if not os.path.isfile(file_path):
		raise HTTPException(status_code=404, detail="Audio file not found")
	return FileResponse(file_path, media_type="audio/mpeg")


@router_slideshow.get("/video-files")
async def get_video_playlist():
	"""Returns list of valid video files from configured folder."""
	folder = media_config["video_folder_path"]
	if not folder or not os.path.isdir(folder):
		return {"files": [], "message": "No valid video folder path configured yet."}

	try:
		video_files = [
			f for f in os.listdir(folder) if f.lower().endswith(VALID_VIDEO_EXTENSIONS)
		]
		return {"files": sorted(video_files)}
	except Exception as err:
		raise HTTPException(
			status_code=500, detail=f"Failed to read video folder: {str(err)}"
		)


@router_slideshow.get("/video/{filename}")
async def serve_video(filename: str):
	"""Streams individual video file from configured folder."""
	folder = media_config["video_folder_path"]
	if not folder:
		raise HTTPException(status_code=400, detail="Video folder path not set")

	safe_filename = os.path.basename(filename)
	file_path = os.path.join(folder, safe_filename)

	if not os.path.isfile(file_path):
		raise HTTPException(status_code=404, detail="Video file not found")

	guessed_type, _ = mimetypes.guess_type(file_path)
	return FileResponse(file_path, media_type=guessed_type or "video/mp4")
