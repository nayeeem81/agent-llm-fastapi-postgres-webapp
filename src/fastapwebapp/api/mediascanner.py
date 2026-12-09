import json
from typing import List, Optional
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from fastapwebapp.config import config
from fastapwebapp.utils.media_scanner import Folder, process_base_directory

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
