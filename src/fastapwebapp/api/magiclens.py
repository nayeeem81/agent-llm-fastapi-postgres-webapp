# api/magiclens.py

# 1. Standard Library Imports
from pathlib import Path
import re
from io import BytesIO

# 2. Third-Party Imports
import numpy as np
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import JSONResponse
from PIL import Image
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from starlette.concurrency import run_in_threadpool
from sqlmodel.ext.asyncio.session import AsyncSession

# 3. Local Application Imports
from fastapwebapp.config import config
from fastapwebapp.data.database import get_db
from fastapwebapp.data.model import MagicLensOperation
from fastapwebapp.utils.image_processing import load_rgb_tensor, tensor_payload

# Initialize a dedicated router for tensor operations
router_magiclens = APIRouter(tags=["Image Tensor/Numpy Engine"])

# Resolve the absolute path to the project root static folder
# Path(__file__).resolve()   -> .../WebFastapiGttsProject/api/magiclens.py
# .parent.parent            -> .../WebFastapiGttsProject (Project Root)
BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_IMAGE = BASE_DIR / "static" / "sample.png"


class PolygonPoint(BaseModel):
    x: float
    y: float


class ApplyTensorRequest(BaseModel):
    width: int
    height: int
    pixels: list[list[list[int]]]
    alpha: list[list[int]] | None = None
    offsets: list[int] = Field(default_factory=lambda: [0, 0, 0])
    polygon: list[PolygonPoint] | None = None
    resize: bool = False
    image_name: str = "uploaded-image.png"


@router_magiclens.get("/tensor")
async def tensor():
    """Generates and returns JSON-friendly pixel matrices for canvas interfaces."""
    try:
        payload = tensor_payload(load_rgb_tensor(DEFAULT_IMAGE))
        return JSONResponse(content=payload)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Tensor payload mapping failure: {str(exc)}"
        )


@router_magiclens.post("/tensor/apply")
async def apply_tensor(
    request: ApplyTensorRequest,
    db: AsyncSession = Depends(get_db),
):
    """Apply color changes or polygon resize, and store the resulting operation."""
    pixels = np.asarray(request.pixels, dtype=np.uint8)
    if pixels.shape != (request.height, request.width, 3):
        raise HTTPException(status_code=400, detail="Tensor dimensions do not match its pixel data")

    try:
        offsets = np.asarray(request.offsets, dtype=np.int16)
        if offsets.shape != (3,):
            raise ValueError("Exactly three RGB offsets are required")
        if request.alpha is None:
            alpha = np.full((request.height, request.width), 255, dtype=np.uint8)
        else:
            alpha = np.asarray(request.alpha, dtype=np.uint8)
            if alpha.shape != (request.height, request.width):
                raise ValueError("Alpha dimensions do not match the image")

        raw_image_name = request.image_name.strip()
        image_name = Path(raw_image_name.replace("\\", "/")).name
        if not raw_image_name or not image_name or image_name == "Generated sample:":
            image_name = "uploaded-image.png"

        if request.polygon:
            if len(request.polygon) < 3:
                raise ValueError("A polygon with at least three points is required")
            polygon_points = np.asarray([[point.x, point.y] for point in request.polygon], dtype=np.float64)
            if not np.isfinite(polygon_points).all():
                raise ValueError("Polygon coordinates must be finite")
            polygon_text = " ".join(f"{point.x:g},{point.y:g}" for point in request.polygon) + " "
            if request.resize:
                left = max(0, int(np.floor(polygon_points[:, 0].min())))
                top = max(0, int(np.floor(polygon_points[:, 1].min())))
                right = min(request.width, int(np.ceil(polygon_points[:, 0].max())) + 1)
                bottom = min(request.height, int(np.ceil(polygon_points[:, 1].max())) + 1)
                if right <= left or bottom <= top:
                    raise ValueError("The polygon is outside the image bounds")
                x_grid, y_grid = np.meshgrid(np.arange(left, right), np.arange(top, bottom))
            else:
                left, top, right, bottom = 0, 0, request.width, request.height
                x_grid, y_grid = np.meshgrid(np.arange(request.width), np.arange(request.height))

            inside = np.zeros(x_grid.shape, dtype=bool)
            for index, current in enumerate(polygon_points):
                previous = polygon_points[index - 1]
                crosses = (current[1] > y_grid) != (previous[1] > y_grid)
                if current[1] != previous[1]:
                    intersection_x = (previous[0] - current[0]) * (y_grid - current[1]) / (previous[1] - current[1]) + current[0]
                    inside ^= crosses & (x_grid < intersection_x)

            result_pixels = pixels[top:bottom, left:right].copy()
            result_alpha = alpha[top:bottom, left:right].copy()
            result_pixels[inside] = np.clip(result_pixels[inside].astype(np.int16) + offsets, 0, 255).astype(np.uint8)
            if request.resize:
                result_alpha[~inside] = 0
            width, height = right - left, bottom - top
        else:
            if request.resize:
                raise ValueError("Select a polygon before applying a resize")
            result_pixels = np.clip(pixels.astype(np.int16) + offsets, 0, 255).astype(np.uint8)
            result_alpha = alpha
            width, height = request.width, request.height
            polygon_text = ""

        image_bytes = await run_in_threadpool(_encode_png, result_pixels, result_alpha)
        last_sequence = await db.execute(select(func.max(MagicLensOperation.sequence)))
        sequence = (last_sequence.scalar() or 0) + 1
        operation = MagicLensOperation(
            r=int(offsets[0]),
            g=int(offsets[1]),
            b=int(offsets[2]),
            sequence=sequence,
            image_name=image_name,
            width=width,
            height=height,
            polygon=polygon_text,
            image=image_bytes,
        )
        db.add(operation)
        await db.commit()
        await db.refresh(operation)

        result = tensor_payload(result_pixels)
        result["alpha"] = result_alpha.tolist()
        result["sequence"] = sequence
        result["operation_id"] = operation.id
        return JSONResponse(content=result)
    except ValueError as exc:
        await db.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        await db.rollback()
        raise HTTPException(status_code=500, detail=str(exc)) from exc



@router_magiclens.post("/tensor/save")
async def save_tensor_image(image: UploadFile = File(...), filename: str = Form(...)):
    """Save the rendered PNG to the configured MagicLens storage folder."""
    safe_name = Path(filename.replace("\\", "/")).name
    safe_name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", safe_name).strip(" .")
    if not safe_name:
        raise HTTPException(status_code=400, detail="Enter a valid image filename")
    if not safe_name.lower().endswith(".png"):
        safe_name = f"{safe_name}.png"

    output_dir = config.STORAGE_ROOT / "MagicLens"
    try:
        output_dir.mkdir(parents=True, exist_ok=True)
        image_bytes = await image.read()
        await run_in_threadpool(_save_png, image_bytes, output_dir / safe_name)
    except (OSError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Could not save image: {exc}") from exc
    finally:
        await image.close()

    return {"status": "success", "filename": safe_name, "path": str(output_dir / safe_name)}


def _save_png(image_bytes: bytes, destination: Path) -> None:
    with Image.open(BytesIO(image_bytes)) as uploaded_image:
        uploaded_image.convert("RGBA").save(destination, format="PNG")


def _encode_png(pixels: np.ndarray, alpha: np.ndarray) -> bytes:
    encoded = BytesIO()
    Image.fromarray(np.dstack((pixels, alpha))).save(encoded, format="PNG")
    return encoded.getvalue()
