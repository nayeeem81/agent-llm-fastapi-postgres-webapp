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
