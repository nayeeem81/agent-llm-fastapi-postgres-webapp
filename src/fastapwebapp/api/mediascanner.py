import json
import shutil
from pathlib import Path
from typing import List, Optional
from fastapi import APIRouter, File, HTTPException, UploadFile
from pydantic import BaseModel

from fastapwebapp.config import config
from fastapwebapp.utils.media_scanner import (
    AUDIO_EXTS,
    IMAGE_EXTS,
    VIDEO_EXTS,
    Folder,
    process_base_directory,
    process_single_folder,
)

ALLOWED_MEDIA_EXTS = IMAGE_EXTS | AUDIO_EXTS | VIDEO_EXTS | {".json"}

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


class SingleFolderScanResponse(BaseModel):
    status: str
    folder_json_path: str
    total_files: int
    folder: Folder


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


@router_mediascanner.post("/scan/{folder_name}", response_model=SingleFolderScanResponse)
def scan_single_folder_endpoint(folder_name: str):
    """Scans only the specified story folder and updates <folder_name>.json & <folder_name>_schedule.json."""
    try:
        folder = process_single_folder(
            folder_name=folder_name,
            base_path=config.STORIES_DIR,
        )
        json_file = config.STORIES_DIR / folder.FolderName / f"{folder.FolderName}.json"

        return SingleFolderScanResponse(
            status="success",
            folder_json_path=str(json_file.resolve()),
            total_files=len(folder.Files),
            folder=folder,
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

        clean_name = Path(upload_file.filename).name
        ext = Path(clean_name).suffix.lower()

        if ext not in ALLOWED_MEDIA_EXTS:
            skipped_files.append(clean_name)
            upload_file.file.close()
            continue

        dest_path = dest_dir / clean_name

        try:
            with open(dest_path, "wb") as buffer:
                shutil.copyfileobj(upload_file.file, buffer, length=1024 * 1024)
            saved_files.append(clean_name)
        finally:
            upload_file.file.close()

    if not saved_files:
        raise HTTPException(
            status_code=400,
            detail="No supported image, audio, video, or metadata JSON files found in selection.",
        )

    # Index only the uploaded story folder so uploads stay fast
    updated_folder = process_single_folder(
        folder_name=safe_folder,
        base_path=config.STORIES_DIR,
    )

    return {
        "status": "success",
        "destination_folder": safe_folder,
        "saved_count": len(saved_files),
        "saved_files": saved_files,
        "skipped_files": skipped_files,
        "folder": updated_folder.model_dump(),
    }
