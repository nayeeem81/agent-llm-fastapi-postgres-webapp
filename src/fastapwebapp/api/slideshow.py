# api/slideshow.py
import os
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

router_slideshow = APIRouter(tags=["media"])

media_config = {
	"image_folder": "",
	"mp3_folder_path": ""
}

VALID_IMAGE_EXTENSIONS = ('.png', '.jpg', '.jpeg', '.bmp', '.gif', '.webp')
VALID_AUDIO_EXTENSIONS = ('.mp3', '.wav', '.flac', '.ogg', '.m4a')

class ConfigSchema(BaseModel):
	image_folder: str
	mp3_folder_path: str

def normalize_media_path(raw_path: str) -> str:
	"""Translates Windows host paths under D:\\StudioStorage to container STORAGE_ROOT."""
	if not raw_path:
		return ""
	cleaned = raw_path.strip().replace("\\", "/")
	# Map D:/StudioStorage/... to /app/storage/... when running inside Docker
	for host_prefix in ("D:/StudioStorage", "d:/StudioStorage"):
		if cleaned == host_prefix or cleaned.startswith(host_prefix + "/"):
			rel_part = cleaned[len(host_prefix):].lstrip("/")
			return os.path.normpath(os.path.join(str(config.STORAGE_ROOT), rel_part))
	return os.path.normpath(raw_path.strip())

@router_slideshow.post("/config")
async def update_config(payload: ConfigSchema):
	"""Updates the active local paths used by the system."""
	img_dir = normalize_media_path(payload.image_folder)
	mp3_dir = normalize_media_path(payload.mp3_folder_path)
	if img_dir and not os.path.isdir(img_dir):
		raise HTTPException(
			status_code=400,
			detail=f"Image folder path not found: {img_dir} (Make sure the folder is inside D:\\StudioStorage)"
		)
	if mp3_dir and not os.path.isdir(mp3_dir):
		raise HTTPException(
			status_code=400,
			detail=f"MP3 folder path not found: {mp3_dir} (Make sure the folder is inside D:\\StudioStorage)"
		)
	media_config["image_folder"] = img_dir
	media_config["mp3_folder_path"] = mp3_dir
	return {"status": "success", "config": media_config}

@router_slideshow.get("/config")
async def get_config():
	"""Returns the current path configurations."""
	return media_config

@router_slideshow.get("/images")
async def get_images():
	"""Returns list of valid image files from configured folder."""
	folder = media_config["image_folder"]
	if not folder or not os.path.isdir(folder):
		return {"images": [], "message": "No valid folder path configured yet."}
	try:
		images = [f for f in os.listdir(folder) if f.lower().endswith(VALID_IMAGE_EXTENSIONS)]
		return {"images": sorted(images)}
	except Exception as err:
		raise HTTPException(status_code=500, detail=f"Failed to read image folder: {str(err)}")

@router_slideshow.get("/images/{filename}")
async def serve_image(filename: str):
	"""Serves individual image file from configured folder."""
	folder = media_config["image_folder"]
	if not folder:
		raise HTTPException(status_code=400, detail="Folder path not set")

	# Security: Use basename to prevent path traversal
	safe_filename = os.path.basename(filename)
	file_path = os.path.join(folder, safe_filename)

	if not os.path.isfile(file_path):
		raise HTTPException(status_code=404, detail="Image not found")
	return FileResponse(file_path)

@router_slideshow.get("/mp3-files")
async def get_mp3_playlist():
	"""Returns list of MP3 files from configured folder."""
	folder = media_config["mp3_folder_path"]
	if not folder or not os.path.isdir(folder):
		return {"files": [], "message": "No valid MP3 folder path configured yet."}

	try:
		mp3_files = [f for f in os.listdir(folder) if f.lower().endswith(VALID_AUDIO_EXTENSIONS)]
		return {"files": sorted(mp3_files)}
	except Exception as err:
		raise HTTPException(status_code=500, detail=f"Failed to read MP3 folder: {str(err)}")

@router_slideshow.get("/mp3/{filename}")
async def serve_mp3(filename: str):
	"""Serves individual MP3 file from configured folder."""
	folder = media_config["mp3_folder_path"]
	if not folder:
		raise HTTPException(status_code=400, detail="MP3 folder path not set")

	# Security: Use basename to prevent path traversal
	safe_filename = os.path.basename(filename)
	file_path = os.path.join(folder, safe_filename)

	if not os.path.isfile(file_path):
		raise HTTPException(status_code=404, detail="Audio file not found")
	return FileResponse(file_path, media_type="audio/mpeg")
