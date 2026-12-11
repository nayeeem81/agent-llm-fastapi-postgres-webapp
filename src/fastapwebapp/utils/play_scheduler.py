import json
from pathlib import Path
from typing import List, Optional, Union
from pydantic import BaseModel, Field

from fastapwebapp.config import config
from fastapwebapp.utils.media_scanner import FileItem, Folder


class VisualClip(BaseModel):
	clip_id: str
	item_id: int
	media_type: str  # "Image" or "Video"
	file_name: str
	start_time: float
	end_time: float
	duration: float
	mute_native_audio: bool = True
	transition: str = "fade"
	footer_label: str = ""
	left_sidebar_label: str = ""
	right_sidebar_label: str = ""


class AudioClip(BaseModel):
	clip_id: str
	item_id: int
	media_type: str = "Audio"
	file_name: str
	start_time: float
	end_time: float
	duration: float
	volume: float = 1.0
	transcript: Optional[str] = None


class PlaySchedule(BaseModel):
	schema_version: str = "1.0"
	story_name: str
	folder_name: str
	total_duration: float
	play_once: bool = True
	visual_track: List[VisualClip] = Field(default_factory=list)
	audio_track: List[AudioClip] = Field(default_factory=list)


def _sort_key(item: FileItem):
	if item.StoryOrder > 0:
		return (0, item.StoryOrder, item.ItemID)
	return (1, item.ItemID, item.FileName.lower())


def build_play_schedule(
	folder: Folder,
	base_path: Optional[Union[str, Path]] = None,
	default_image_sec: float = 5.0,
	min_image_sec: float = 2.0,
) -> PlaySchedule:
	"""
	Compiles scanned Image, Video, and Audio items into a multi-track
	PlaySchedule, divides remaining audio duration evenly across flexible images,
	and writes <FolderName>_schedule.json inside the story folder.
	"""
	root_dir = Path(base_path).resolve() if base_path else config.STORIES_DIR.resolve()
	subfolder = root_dir / folder.FolderName

	# 1. Build Audio Track (Master Clock)
	audio_items = sorted([f for f in folder.Files if f.ItemType == "Audio"], key=_sort_key)
	audio_track: List[AudioClip] = []
	audio_cursor = 0.0

	for idx, item in enumerate(audio_items, start=1):
		dur = item.StoryPlayDuration if item.StoryPlayDuration > 0 else item.Duration
		if dur <= 0:
			continue
		start_t = round(audio_cursor, 3)
		end_t = round(audio_cursor + dur, 3)
		audio_track.append(
			AudioClip(
				clip_id=f"a_{idx:03d}",
				item_id=item.ItemID,
				file_name=item.FileName,
				start_time=start_t,
				end_time=end_t,
				duration=round(dur, 3),
				transcript=item.Transcript,
			)
		)
		audio_cursor = end_t

	total_audio_duration = round(audio_cursor, 3)

	# 2. Calculate Visual Track Durations (Distribute Extra Audio Duration Across Images)
	visual_items = sorted(
		[f for f in folder.Files if f.ItemType in ("Image", "Video")],
		key=_sort_key,
	)

	fixed_visual_duration = 0.0
	flexible_images: List[FileItem] = []

	for item in visual_items:
		if item.ItemType == "Video":
			vid_dur = item.StoryPlayDuration if item.StoryPlayDuration > 0 else item.Duration
			fixed_visual_duration += max(0.0, vid_dur)
		elif item.ItemType == "Image":
			if item.StoryPlayDuration > 0:
				fixed_visual_duration += item.StoryPlayDuration
			else:
				flexible_images.append(item)

	if flexible_images and total_audio_duration > fixed_visual_duration:
		extra_duration = total_audio_duration - fixed_visual_duration
		per_flex_image_dur = max(min_image_sec, extra_duration / len(flexible_images))
	else:
		per_flex_image_dur = default_image_sec

	visual_track: List[VisualClip] = []
	visual_cursor = 0.0

	for idx, item in enumerate(visual_items, start=1):
		if item.ItemType == "Video":
			dur = item.StoryPlayDuration if item.StoryPlayDuration > 0 else item.Duration
			dur = max(0.5, dur)
		else:
			dur = item.StoryPlayDuration if item.StoryPlayDuration > 0 else per_flex_image_dur

		start_t = round(visual_cursor, 3)
		end_t = round(visual_cursor + dur, 3)

		visual_track.append(
			VisualClip(
				clip_id=f"v_{idx:03d}",
				item_id=item.ItemID,
				media_type=item.ItemType,
				file_name=item.FileName,
				start_time=start_t,
				end_time=end_t,
				duration=round(dur, 3),
				mute_native_audio=(len(audio_track) > 0),
				transition="cut" if item.ItemType == "Video" else "fade",
				footer_label=item.FooterLabel,
				left_sidebar_label=item.LeftSideBarLabel,
				right_sidebar_label=item.RightSideBarLabel,
			)
		)
		visual_cursor = end_t

	master_duration = round(max(total_audio_duration, visual_cursor), 3)

	schedule = PlaySchedule(
		story_name=folder.StoryName,
		folder_name=folder.FolderName,
		total_duration=master_duration,
		play_once=True,
		visual_track=visual_track,
		audio_track=audio_track,
	)

	if subfolder.is_dir():
		schedule_path = subfolder / f"{folder.FolderName}_schedule.json"
		with open(schedule_path, "w", encoding="utf-8") as f:
			json.dump(schedule.model_dump(), f, indent=4, ensure_ascii=False)

	return schedule
