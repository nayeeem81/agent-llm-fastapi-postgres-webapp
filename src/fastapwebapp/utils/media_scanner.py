import json
import subprocess
from pathlib import Path
from typing import List, Optional, Union
from pydantic import BaseModel, Field

# Adjust import path if config.py lives under fastapwebapp/config.py or fastapwebapp/core/config.py
from fastapwebapp.config import config

try:
    from mutagen import File as MutagenFile
except ImportError:
    MutagenFile = None

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp"}
AUDIO_EXTS = {".mp3", ".wav", ".aac", ".ogg", ".flac", ".m4a"}
VIDEO_EXTS = {".mp4", ".mov", ".avi", ".mkv", ".webm", ".wmv"}


class FileItem(BaseModel):
    RootD: int
    ItemID: int
    ItemType: str
    Extension: str
    FileName: str
    AbsFilePath: str
    Duration: float
    GlobalID: int
    StoryOrder: int = 0
    StoryPlayDuration: float = 0.0
    StoryPlayCount: int = 0


class Folder(BaseModel):
    RootID: int
    FolderName: str
    StoryName: str
    Files: List[FileItem] = Field(default_factory=list)


def get_item_type(ext: str) -> Optional[str]:
    ext_lower = ext.lower()
    if ext_lower in IMAGE_EXTS:
        return "Image"
    elif ext_lower in AUDIO_EXTS:
        return "Audio"
    elif ext_lower in VIDEO_EXTS:
        return "Video"
    return None


def get_duration_via_ffprobe(file_path: Path) -> float:
    """Uses ffprobe (bundled with FFmpeg) to extract exact duration in seconds."""
    try:
        cmd = [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(file_path),
        ]
        result = subprocess.run(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            check=False,
        )
        output = result.stdout.strip()
        if output and output != "N/A":
            return round(float(output), 2)
    except Exception as e:
        print(f"ffprobe duration error for {file_path.name}: {e}")
    return 0.0


def get_media_duration(file_path: Path, item_type: str) -> float:
    if item_type == "Audio":
        if MutagenFile is not None:
            try:
                audio = MutagenFile(str(file_path))
                if audio is not None and audio.info is not None:
                    return round(float(audio.info.length), 2)
            except Exception:
                pass
        return get_duration_via_ffprobe(file_path)

    elif item_type == "Video":
        return get_duration_via_ffprobe(file_path)

    return 0.0


def process_base_directory(
    base_path: Optional[Union[str, Path]] = None,
    root_output_filename: str = "all_folders_summary.json",
) -> List[Folder]:
    # Defaults to config.STORIES_DIR (D:\StudioStorage\Stories)
    root_dir = Path(base_path).resolve() if base_path else config.STORIES_DIR.resolve()

    if not root_dir.exists() or not root_dir.is_dir():
        raise FileNotFoundError(f"Base directory does not exist: {root_dir}")

    folders_list: List[Folder] = []
    global_file_counter = 1
    folder_id_counter = 1

    subfolders = sorted([d for d in root_dir.iterdir() if d.is_dir()])

    for subfolder in subfolders:
        folder_name = subfolder.name
        current_folder = Folder(
            RootID=folder_id_counter,
            FolderName=folder_name,
            StoryName=folder_name,
            Files=[],
        )

        item_id_counter = 1
        files_in_folder = sorted([f for f in subfolder.iterdir() if f.is_file()])

        for file_path in files_in_folder:
            if file_path.name == f"{folder_name}.json":
                continue

            ext = file_path.suffix
            item_type = get_item_type(ext)
            if not item_type:
                continue

            duration = get_media_duration(file_path, item_type)

            file_item = FileItem(
                RootD=folder_id_counter,
                ItemID=item_id_counter,
                ItemType=item_type,
                Extension=ext,
                FileName=file_path.name,
                AbsFilePath=str(file_path.resolve()),
                Duration=duration,
                GlobalID=global_file_counter,
                StoryOrder=0,
                StoryPlayDuration=duration if item_type in ("Audio", "Video") else 0.0,
                StoryPlayCount=0,
            )

            current_folder.Files.append(file_item)
            item_id_counter += 1
            global_file_counter += 1

        # Save <FolderName>.json inside each subfolder
        folder_json_path = subfolder / f"{folder_name}.json"
        with open(folder_json_path, "w", encoding="utf-8") as f:
            json.dump(current_folder.model_dump(), f, indent=4, ensure_ascii=False)

        folders_list.append(current_folder)
        folder_id_counter += 1

    # Save master JSON at root directory
    master_json_path = root_dir / root_output_filename
    with open(master_json_path, "w", encoding="utf-8") as f:
        json.dump(
            [folder.model_dump() for folder in folders_list],
            f,
            indent=4,
            ensure_ascii=False,
        )

    return folders_list
