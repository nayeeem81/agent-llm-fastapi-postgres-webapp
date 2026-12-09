# MAGIC LENS (TEXT TO SPEECH: TONE & VOLUME ADJUSTMENT, AUDIO, IMAGE EDIT AND STORY MAKING)

# CENTCON LIVE!

# SPEECHES

# STORY

# EDIT IMG - Image Editing and Region-Based Color Manipulation Tool

## Overview

Magic Lens is an interactive image editing application that enables users to perform advanced region-based image modifications using polygon selections. Users can selectively adjust RGB color channels, isolate portions of an image through polygon-based resizing, maintain editing history, undo previous actions, and export processed images.

The application is designed around a non-destructive editing workflow, allowing users to create multiple versions of an image while preserving the complete edit history for future revisions and recovery.

---

# Key Features

## Image Upload and Canvas Rendering

Users can upload an image and immediately view it on the editing canvas.

### Capabilities
- Upload image files for editing.
- Display uploaded images on an interactive canvas.
- Use the canvas as the primary workspace for all editing operations.
- Continue editing across multiple image versions without re-uploading the original image.

---

## RGB Channel Adjustment

Magic Lens provides independent control over the Red, Green, and Blue color channels.

### RGB Controls
- Red (R) adjustment slider
- Green (G) adjustment slider
- Blue (B) adjustment slider

### Features
- Real-time RGB manipulation.
- Pixel-level color modification.
- Dynamic image preview while adjusting values.
- Separate control for each color channel.

### Current Value Display
Each slider displays its current value beside the control, allowing precise monitoring of applied adjustments.

### Direct Numeric Input
Users can directly enter RGB values in text fields instead of dragging sliders.

Benefits:
- Improved precision.
- Faster adjustment for specific values.
- Consistency between slider movement and manual value entry.

### Reset Channels
The **Reset Channels** button restores all RGB values to their default state.

Reset Values:
- Red = 0
- Green = 0
- Blue = 0

The image is immediately refreshed to reflect the reset configuration.

---

# Polygon-Based Selection System

Magic Lens uses polygon selections for both color editing and resize operations.

## Creating a Polygon

Users can create custom selection regions by clicking multiple points on the image.

### Workflow
1. Click multiple locations on the image.
2. Each click creates a polygon vertex.
3. Consecutive vertices are connected.
4. A polygon is formed around the selected region.

This allows highly accurate selection of irregular shapes.

---

## Selection Modes

After creating a polygon, users can choose one of two selection sources:

### Original

Uses the original uploaded image as the reference for subsequent operations.

Use Cases:
- Restart editing from the untouched source image.
- Compare edits with the original image state.
- Reapply corrections from a clean baseline.

### Latest

Uses the most recent edited version of the image as the reference.

Use Cases:
- Incremental editing.
- Progressive image enhancement.
- Building multiple modifications on previously edited regions.

---

## Visual Selection Feedback

When a polygon is selected:

- The selected area is highlighted.
- A shadow or overlay appears on the polygon.
- Users can visually verify the selection before applying operations.

This reduces editing mistakes and improves usability.

---

## Deselect Operation

The Deselect function removes:

- Polygon vertices.
- Polygon boundaries.
- Active region selections.

Users can immediately create a new selection after deselecting.

---

# Region-Based RGB Editing

Magic Lens supports color modifications that affect only selected portions of an image.

## Selective Editing Workflow

1. Create a polygon selection.
2. Choose Original or Latest mode.
3. Adjust RGB values.
4. Review the selected region.
5. Click Apply.

### Behavior

Only pixels inside the selected polygon are modified.

Pixels outside the polygon remain untouched.

This enables highly targeted color correction and enhancement.

---

## Original-Based Editing

When Original mode is selected:

- Pixel values are retrieved from the original image.
- RGB modifications are calculated from the original pixel values.
- Previous edits within that region are ignored.

Benefits:
- Non-destructive correction.
- Easy comparison with source imagery.
- Reliable restoration workflow.

---

## Latest-Based Editing

When Latest mode is selected:

- Pixel values are retrieved from the most recently edited image.
- RGB adjustments build upon previous modifications.
- Editing becomes cumulative.

Benefits:
- Supports progressive enhancement.
- Allows multiple refinement cycles.
- Enables layered adjustments.

---

# Apply Operation

Once editing parameters are configured, users click Apply.

### Apply Actions

The system:

- Processes the polygon selection.
- Applies RGB modifications.
- Generates a new image version.
- Updates the canvas display.
- Records the operation in the image history.

The updated image immediately becomes available for additional editing.

---

# Polygon-Based Resize and Mask Operation

Magic Lens supports polygon-driven image extraction and resizing.

This operation differs from RGB editing because it is intended to isolate image regions rather than modify colors.

## Resize Workflow

1. Create a polygon selection.
2. Choose Original or Latest mode.
3. Click Resize.
4. Review the generated boundary.
5. Click Apply.

---

## Boundary Generation

After selecting Resize:

- A square boundary is generated.
- The polygon region is enclosed within the boundary.
- The boundary serves as the output canvas for the resized image.

---

## Polygon Isolation

When Resize is applied:

### Preserved Content
- The selected polygon remains intact.
- Original image details inside the polygon are preserved.

### Removed Content
- Unselected image regions are clipped.
- Content outside the resize area is removed.

---

## Transparent Background Support

Within the generated boundary:

- Polygon content remains visible.
- Areas outside the polygon become transparent.

The result is effectively a cutout image containing only the selected subject or region.

Use Cases:
- Object extraction.
- Region isolation.
- Asset preparation.
- Transparent PNG generation.

---

# Version History and Undo

Magic Lens maintains a complete editing history.

Every Apply operation generates a new image version.

## Stored Information

Each history entry records:

- Image snapshot
- Width
- Height
- Polygon coordinates
- Red value
- Green value
- Blue value

---

## Snapshot System

The application keeps a complete snapshot of every editing state.

Snapshots support:

- Undo operations
- Recovery of previous edits
- Version comparison
- Historical export

---

## Undo Function

Users can revert to earlier image states through the Undo mechanism.

### Benefits

- Recover accidental changes.
- Compare different edit versions.
- Restore previous image states without losing work.

---

# Database Persistence

Each completed Apply operation creates a new database entry.

Stored information includes:

- Image data
- Polygon coordinates
- RGB values
- Canvas dimensions
- Associated image version

This persistent storage serves as the foundation for:

- Version management
- Undo functionality
- Historical image retrieval

---

# Image Download and Export

Magic Lens supports exporting both current and historical image versions.

## Download Options

Users may download:

- The latest image version.
- A previously restored version obtained through Undo.

---

## Custom File Names

Before downloading, users provide a file name.

Examples:

- Portrait_Final
- Product_Cutout
- Landscape_Version3

This helps organize generated outputs.

---

## Download Location

Downloaded files are saved inside the dedicated:

**MagicLens**

directory.

This centralizes all exported image assets in a single location.

---

# Complete User Workflow

## Color Editing Workflow

1. Upload image.
2. Create polygon selection.
3. Select Original or Latest mode.
4. Adjust RGB values.
5. Click Apply.
6. Review updated image.
7. Continue editing or download the result.

---

## Resize Workflow

1. Upload image.
2. Create polygon selection.
3. Select Original or Latest mode.
4. Click Resize.
5. Review boundary preview.
6. Click Apply.
7. Generate isolated image with transparent background.
8. Download or continue editing.

---

# Summary

Magic Lens combines polygon-based image selection, RGB channel manipulation, resize and masking operations, version history management, undo functionality, database-backed state tracking, and image export capabilities into a unified editing environment.

Its key strength is the ability to perform highly targeted edits on custom polygon regions while maintaining a complete non-destructive editing history throughout the image processing lifecycle.








# MAGIC LENS app
1) Home
2) CentCom Live!
   Enter text, voice will pay, mp3file will save, you can change each word's (volume & tone) using        slider. Update click will apply the changes. Then, you can lay original audio or modified audio.       You can seethe wav form of both of the audio. You can understand, what arethe wave changes for te      (tome advolume) chanes.
4) Paragraph
   Grid which will show each of the speeches (mp3 files) with text. You can delete (single or             multiple) by clicking checkboxes (multiple) records by checking multiple or all (at top) checking      checkbox; you can delete all records. Upon a checkbox is selected, delete button will show. 
6) Story
7) Magic Lens
   Image upload, RGB Slider, Polygon Shape RGB, Apply, Undo, Download
8) Textiles Lens
   Image upload, Add title, brief), Apply, Download, Undo
9) Slide Show
   Image Folder URL, Mp3 Folder URL, Update, Play, Pause, Stop, Full Screen, (F Key: full screen, M       Key: show folder selector modal)
10) My Bot Chatii (Not done yet)
11) About
    My contacts & technologies used

# Modern Studio Backend (`fastapwebapp`)
A full-stack **FastAPI + PostgreSQL + AI/Audio Studio** web application supporting text-to-speech, audio segmentation, image-to-text processing, and interactive chatbot workflows.

---

## Key Features
* **Speech Synthesis & Audio DSP:** Real-time text-to-speech (`gTTS`), word-level segmentation (`pydub` + FFmpeg), pitch/frequency adjustments, and timeline JSONB persistence.
* **AI & Computer Vision Workflows:** and image-processing pipelines
* **Async PostgreSQL Persistence:** Powered by `SQLModel`, `SQLAlchemy[asyncio]`, and `asyncpg` with automatic schema bootstrapping.
* **Full-Stack Web UI & REST API:** Server-rendered Jinja2 HTML templates paired with modular FastAPI endpoints and WaveSurfer.js audio controls.
* **Modern Python Tooling:** Standard `src/` layout managed via `pyproject.toml` and `uv`, with async `pytest` transaction-rollback tests and multi-container Docker Compose support.

---

## Project Structure
```text
agent-llm-fastapi-postgres-webapp/
├── pyproject.toml               # Package metadata, dependencies, and pytest config
├── uv.lock                      # Locked dependency versions
├── Dockerfile                   # Python 3.13 + FFmpeg container build
├── docker-compose.yml           # FastAPI backend + PostgreSQL 16 services
├── .env.example                 # Environment variable template
├── src/
│   └── fastapwebapp/
│       ├── main.py              # FastAPI app initialization, lifespan & static mounts
│       ├── config.py            # Environment settings & storage path configuration
│       ├── api/                 # Feature-specific API sub-routers
│       ├── data/                # Database engines & SQLModel ORM tables
│       ├── routers/             # REST API and HTML Jinja2 page routes
│       ├── utils/               # Shared helper modules (image & audio processing)
│       ├── templates/           # Jinja2 HTML templates
│       └── static/              # CSS, JavaScript, WaveSurfer, and media assets
└── tests/                       # Async pytest suite & conftest fixtures
```

---

## Quick Start & Usage
1. **Configure Environment:** Copy `.env.example` to `.env` and set your `GEMINI_API_KEY` and database credentials.
2. **Install Dependencies:** Run `uv sync` to install the editable package and lockfile dependencies.
3. **Run FastAPI Server:** Start the application locally via `uv run uvicorn fastapwebapp.main:app --reload` (Web UI at `http://127.0.0.1:8000`, Docs at `http://127.0.0`).
4. **Docker Compose:** Spin up containers using `docker compose up -d --build`.
5. **Run Tests:** Execute the test suite using `uv run pytest -v`.

---

## Docker Build

---

PS C:\VisualStudioPyProjects\agent-llm-fastapi-postgres-webapp> docker compose up --build
>> Building 167.4s (14/14) FINISHED   
✔ Image agent-llm-fastapi-postgres-webapp-web		Built                                                  
✔ Container fastapwebapp_backend					Recreated                                        
Attaching to fastapwebapp_backend, fastapwebapp_db

---

## Build & Run with Docker Compose
- Container fastapwebapp_db (Waiting)
- Container fastapwebapp_db (Healthy)
- Container fastapwebapp_backend (Running)
- fastapwebapp_backend  | INFO:     Application startup complete.
- fastapwebapp_backend  | INFO:     Uvicorn running on http://0.0.0.0:8000 (Press CTRL+C to quit)

**Your Docker Compose build succeeded with zero build errors and both containers (fastapwebapp_db and fastapwebapp_backend) are healthy and running at http://localhost:8000—with only one security cleanup item and two minor optimizations recommended.**

---

## Status Summary of Your Build Log
1) Image Build (14/14 FINISHED): Every layer built cleanly (✔ Image agent-llm-fastapi-postgres-webapp-web Built).
2) PostgreSQL (fastapwebapp_db): Reported Healthy. The lines saying database system was not properly shut down; automatic recovery in progress and redo done are normal WAL recovery messages after a forced stop (Ctrl+C) and resolved automatically (database system is ready to accept connections).
3) FastAPI Backend (fastapwebapp_backend): Connected to PostgreSQL, verified all 10 tables (sentence, words, story, chat_sessions, etc.), and started Uvicorn cleanly (Application startup complete).

---

## Recommended Fixes & Optimizations
1. Security Fix (High Priority): Rotate & Remove Printed API Key. Your container log still prints your Gemini API key in plain text. Remove the print(f"DEBUG GEMINI KEY: ...") statement from your Python code.
2. Build Speed Optimization (Optional): Order Dockerfile Layers for Caching. The log: src/ forced step [6/6] RUN pip install --no-cache-dir . to re-download and reinstall all 95 packages. This istaking  more time. You can optimize build speed by reordering your Dockerfile layers to install dependencies before copying the source code, which allows Docker to cache the installed packages and avoid reinstalling them on every build.
3. Clean Shutdown Habit When stopping Docker Compose, press Ctrl + C once and wait a few seconds for Container fastapwebapp_db Stopped (or run docker compose down) rather than pressing Ctrl + C twice, which avoids triggering PostgreSQL crash recovery on the next startup. Open http://localhost:8000 in your browser and test creating a new sentence and loading the slideshow—let me know if any endpoint or file path needs tuning!
