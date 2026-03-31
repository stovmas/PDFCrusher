"""PDFCrusher – FastAPI backend for marketing-media PDF → Markdown conversion."""

from __future__ import annotations

import shutil
from pathlib import Path

from fastapi import FastAPI, File, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.converter import convert_pdf

UPLOAD_DIR = Path("uploads")
OUTPUT_DIR = Path("output")
UPLOAD_DIR.mkdir(exist_ok=True)
OUTPUT_DIR.mkdir(exist_ok=True)

app = FastAPI(title="PDFCrusher", version="1.0.0")

# Serve the frontend SPA
STATIC_DIR = Path(__file__).parent / "static"
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/", response_class=HTMLResponse)
async def index():
    return (STATIC_DIR / "index.html").read_text(encoding="utf-8")


@app.post("/api/convert")
async def api_convert(file: UploadFile = File(...)):
    """Accept a PDF upload, convert it, and return the enriched markdown."""
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        return JSONResponse({"error": "Only PDF files are accepted."}, status_code=400)

    dest = UPLOAD_DIR / file.filename
    with open(dest, "wb") as f:
        shutil.copyfileobj(file.file, f)

    try:
        result = convert_pdf(dest, OUTPUT_DIR)
    except Exception as exc:
        return JSONResponse({"error": str(exc)}, status_code=500)

    return {
        "id": result["id"],
        "filename": result["filename"],
        "markdown": result["markdown"],
        "created": result["created"],
    }


@app.get("/api/download/{job_id}/{fmt}")
async def download(job_id: str, fmt: str):
    """Download converted artefact by job ID (md or json)."""
    job_dir = OUTPUT_DIR / job_id
    if not job_dir.is_dir():
        return JSONResponse({"error": "Job not found."}, status_code=404)

    ext = "md" if fmt == "markdown" else "json"
    files = list(job_dir.glob(f"*.{ext}"))
    if not files:
        return JSONResponse({"error": f"No {ext} file for this job."}, status_code=404)

    return FileResponse(files[0], filename=files[0].name, media_type="application/octet-stream")
