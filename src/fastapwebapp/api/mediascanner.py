import json
from typing import List, Optional
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from fastapwebapp.config import config
from fastapwebapp.utils.media_scanner import Folder, process_base_directory

import shutil
from pathlib import Path
from fastapi import APIRouter, File, HTTPException, UploadFile

from fastapwebapp.utils.media_scanner import (
    AUDIO_EXTS,
    IMAGE_EXTS,
    VIDEO_EXTS,
    process_base_directory,
)

ALLOWED_MEDIA_EXTS = IMAGE_EXTS | AUDIO_EXTS | VIDEO_EXTS


router_mediascanner = APIRouter(
    prefix="/mediascanner",
    tags=["Media Scanner"],
)


class ScanRequest(BaseModel):
    output_filename: str = "all_folders_summary.json"


class ScanResponse(BaseModel):
    status: str
    scanned_root: str
    total_folders: int
    total_files: int
    folders: List[Folder]


@router_mediascanner.get("/summary", response_model=ScanResponse)
def get_existing_summary(output_filename: str = "all_folders_summary.json"):
    """Loads existing all_folders_summary.json if present without re-scanning."""
    summary_path = config.STORIES_DIR / output_filename

    if not summary_path.is_file():
        return ScanResponse(
            status="empty",
            scanned_root=str(config.STORIES_DIR),
            total_folders=0,
            total_files=0,
            folders=[],
        )

    try:
        with open(summary_path, "r", encoding="utf-8") as f:
            raw_data = json.load(f)

        folders = [Folder(**item) for item in raw_data]
        total_files = sum(len(folder.Files) for folder in folders)

        return ScanResponse(
            status="success",
            scanned_root=str(config.STORIES_DIR),
            total_folders=len(folders),
            total_files=total_files,
            folders=folders,
        )
    except Exception as e:
        raise HTTPException(
            status_code=500, detail=f"Failed to read summary JSON: {str(e)}"
        )


@router_mediascanner.post("/scan", response_model=ScanResponse)
def scan_folders_endpoint(payload: Optional[ScanRequest] = None):
    try:
        out_name = payload.output_filename if payload else "all_folders_summary.json"
        folders = process_base_directory(
            base_path=config.STORIES_DIR,
            root_output_filename=out_name,
        )
        total_files = sum(len(folder.Files) for folder in folders)

        return ScanResponse(
            status="success",
            scanned_root=str(config.STORIES_DIR),
            total_folders=len(folders),
            total_files=total_files,
            folders=folders,
        )
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Scan failed: {str(e)}")

@router_mediascanner.post("/upload/{folder_name}")
def upload_media_to_story(
    folder_name: str,
    files: List[UploadFile] = File(...),
):
    """
    Streams multiple uploaded media files (from a folder or multi-select)
    directly into config.STORIES_DIR / folder_name without loading into RAM.
    """
    # 1. Sanitize destination folder name to prevent path traversal
    safe_folder = Path(folder_name.strip()).name
    if not safe_folder:
        raise HTTPException(status_code=400, detail="Invalid destination folder name.")

    dest_dir = config.STORIES_DIR / safe_folder
    dest_dir.mkdir(parents=True, exist_ok=True)

    saved_files = []
    skipped_files = []

    for upload_file in files:
        if not upload_file.filename:
            continue

        # 2. Strip any relative subfolder prefix from webkitdirectory (e.g., "MyFolder/clip.mp4" -> "clip.mp4")
        clean_name = Path(upload_file.filename).name
        ext = Path(clean_name).suffix.lower()

        # 3. Filter out non-media files (like Thumbs.db, .DS_Store, .txt)
        if ext not in ALLOWED_MEDIA_EXTS:
            skipped_files.append(clean_name)
            upload_file.file.close()
            continue

        dest_path = dest_dir / clean_name

        # 4. Stream file in chunks directly to disk (safe for large videos)
        try:
            with open(dest_path, "wb") as buffer:
                shutil.copyfileobj(upload_file.file, buffer, length=1024 * 1024)
            saved_files.append(clean_name)
        finally:
            upload_file.file.close()

    if not saved_files:
        raise HTTPException(
            status_code=400,
            detail="No supported image, audio, or video files found in selection.",
        )

    # 5. Automatically re-index JSON metadata so the story is immediately playable
    folders = process_base_directory(base_path=config.STORIES_DIR)

    return {
        "status": "success",
        "destination_folder": safe_folder,
        "saved_count": len(saved_files),
        "saved_files": saved_files,
        "skipped_files": skipped_files,
        "folders": [f.model_dump() for f in folders],
    }
