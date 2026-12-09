# utilities/image_processing.py
from pathlib import Path
import io
import base64
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import numpy as np
from textwrap import wrap


def get_system_font(size: int = 40):
	"""Return a system font with fallback to default."""
	font_paths = [
		"/Windows/Fonts/arial.ttf",  # Windows
		"/System/Library/Fonts/Arial.ttf",  # macOS
		"/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",  # Linux
	]
	for font_path in font_paths:
		try:
			return ImageFont.truetype(font_path, size)
		except (OSError, IOError):
			continue
	return ImageFont.load_default()


def wrap_text_by_pixel_width(
	draw: ImageDraw.ImageDraw,
	text: str,
	font: ImageFont.FreeTypeFont,
	max_width: int
) -> list[tuple[list[str], bool, bool]]:
	"""
	Wrap text into tuples of (words, is_last_line_of_para, add_para_gap_after).
	Every newline (\\n) starts a new paragraph and triggers a full line-height gap.
	"""
	paragraphs = [p.strip() for p in text.splitlines() if p.strip()]
	all_lines = []

	for para_idx, paragraph in enumerate(paragraphs):
		words = paragraph.split()
		if not words:
			continue

		is_last_paragraph = (para_idx == len(paragraphs) - 1)
		current_line = []
		current_width = 0.0
		space_width = draw.textlength(" ", font=font)

		for word in words:
			word_width = draw.textlength(word, font=font)
			projected_width = word_width if not current_line else current_width + space_width + word_width

			if projected_width <= max_width or not current_line:
				current_line.append(word)
				current_width = projected_width
			else:
				all_lines.append((current_line, False, False))
				current_line = [word]
				current_width = word_width

		if current_line:
			all_lines.append((current_line, True, not is_last_paragraph))

	return all_lines


def draw_justified_line(
	draw: ImageDraw.ImageDraw,
	words: list[str],
	x_start: int,
	y: int,
	max_width: int,
	font: ImageFont.FreeTypeFont,
	fill: tuple,
	is_last_line: bool = False
):
	"""Draw a single line of words justified across max_width (or left-aligned if last line)."""
	if len(words) <= 1 or is_last_line:
		draw.text((x_start, y), " ".join(words), fill=fill, font=font)
		return

	word_widths = [draw.textlength(w, font=font) for w in words]
	total_words_width = sum(word_widths)
	extra_space_per_gap = (max_width - total_words_width) / (len(words) - 1)

	current_x = float(x_start)
	for idx, word in enumerate(words):
		draw.text((current_x, y), word, fill=fill, font=font)
		current_x += word_widths[idx] + extra_space_per_gap


def composite_text_on_image(
	image_array: np.ndarray,
	title: str,
	short_brief: str,
	title_color=(245, 196, 81),
	brief_color=(255, 255, 255),
	bg_color=(20, 20, 20, 0),
	title_line_spacing_ratio: float = 0.25,  # Tighter gap between title lines
	brief_line_spacing_ratio: float = 0.55   # Larger gap between brief lines
) -> np.ndarray:
	"""
	Composite justified title (with tighter line gap) and justified short brief
	onto an image. Newlines (\\n) create paragraph gaps equal to one line height.
	"""
	result = image_array.copy()
	img = Image.fromarray(result, mode="RGB")
	draw = ImageDraw.Draw(img, "RGBA")

	height, width = result.shape[:2]

	# Calculate safe margins
	margin_x = max(20, width // 20)
	margin_y = max(20, height // 20)

	# Determine font sizes based on image dimensions
	title_font_size = max(24, int(height / 12))
	brief_font_size = max(16, int(height / 18))

	# Proportional line gaps (tighter for title, airier for brief)
	title_line_gap = max(8, int(title_font_size * title_line_spacing_ratio))
	brief_line_gap = max(14, int(brief_font_size * brief_line_spacing_ratio))

	title_font = get_system_font(title_font_size)
	brief_font = get_system_font(brief_font_size)

	usable_width = width - (2 * margin_x)
	y_position = margin_y

	# 1. Draw Title (Justified with tighter line gap)
	if title:
		title_lines = wrap_text_by_pixel_width(draw, title, title_font, usable_width)
		title_sample_bbox = draw.textbbox((0, 0), "Hg", font=title_font)
		title_line_height = title_sample_bbox[3] - title_sample_bbox[1]

		for words, is_last_line, add_para_gap in title_lines:
			line_text = " ".join(words)
			if len(words) > 1 and not is_last_line:
				box_width = usable_width
			else:
				bbox = draw.textbbox((0, 0), line_text, font=title_font)
				box_width = bbox[2] - bbox[0]

			padding = 8
			bg_box = [
				margin_x - padding,
				y_position - padding,
				margin_x + box_width + padding,
				y_position + title_line_height + padding,
			]
			draw.rectangle(bg_box, fill=bg_color)

			draw_justified_line(
				draw=draw,
				words=words,
				x_start=margin_x,
				y=y_position,
				max_width=usable_width,
				font=title_font,
				fill=title_color,
				is_last_line=is_last_line
			)

			y_position += title_line_height + title_line_gap
			if add_para_gap:
				y_position += title_line_height

		y_position += int(title_font_size * 0.45)

	# 2. Draw Short Brief (Justified + 1 line-height gap per paragraph break)
	if short_brief:
		brief_lines = wrap_text_by_pixel_width(draw, short_brief, brief_font, usable_width)

		sample_bbox = draw.textbbox((0, 0), "Hg", font=brief_font)
		consistent_line_height = sample_bbox[3] - sample_bbox[1]

		para_breaks = sum(1 for _, _, add_para_gap in brief_lines if add_para_gap)
		total_brief_height = (
			len(brief_lines) * (consistent_line_height + brief_line_gap)
			- brief_line_gap
			+ (para_breaks * consistent_line_height)
		)

		padding = 8
		bg_box = [
			margin_x - padding,
			y_position - padding,
			margin_x + usable_width + padding,
			y_position + total_brief_height + padding,
		]
		draw.rectangle(bg_box, fill=bg_color)

		for words, is_last_line, add_para_gap in brief_lines:
			draw_justified_line(
				draw=draw,
				words=words,
				x_start=margin_x,
				y=y_position,
				max_width=usable_width,
				font=brief_font,
				fill=brief_color,
				is_last_line=is_last_line
			)
			y_position += consistent_line_height + brief_line_gap
			if add_para_gap:
				y_position += consistent_line_height

	return np.asarray(img, dtype=np.uint8)


def parse_hex_color(value: str, default: tuple[int, int, int]) -> tuple[int, int, int]:
	"""Convert a #RRGGBB color to an RGB tuple, falling back on invalid input."""
	if not isinstance(value, str) or len(value) != 7 or value[0] != "#":
		return default
	try:
		return tuple(int(value[index:index + 2], 16) for index in (1, 3, 5))
	except ValueError:
		return default


def get_image_data_url(image_array: np.ndarray) -> str:
	"""
	Converts a standard image array/tensor into a base64 encoded data URI.
	Replaces torch.clamp and byte operations with pure NumPy operations.
	"""
	clamped = np.clip(image_array, 0, 1)
	scaled = (clamped * 255).astype(np.uint8)
	
	# If the layout is channels-first (3, H, W), transpose it to channels-last (H, W, 3)
	if scaled.ndim == 3 and scaled.shape[0] == 3:
		scaled = np.transpose(scaled, (1, 2, 0))

	output = io.BytesIO()
	Image.fromarray(scaled, mode="RGB").save(output, format="PNG")
	encoded = base64.b64encode(output.getvalue()).decode("ascii")
	return f"data:image/png;base64,{encoded}"


def load_rgb_tensor(path: Path) -> np.ndarray:
	"""Load an image as an H x W x 3 uint8 RGB matrix."""
	path = Path(path)
	if not path.exists():
		raise FileNotFoundError("Image file not found")
	with Image.open(path) as image:
		return np.asarray(image.convert("RGB"), dtype=np.uint8).copy()


def tensor_payload(tensor: np.ndarray) -> dict:
	"""Convert the matrix into JSON-friendly data for the canvas layer."""
	height, width, channels = tensor.shape
	if channels != 3:
		raise ValueError("Expected an RGB matrix with three channels")
	return {
		"width": width,
		"height": height,
		"channels": ["r", "g", "b"],
		"pixels": tensor.tolist(),
	}
