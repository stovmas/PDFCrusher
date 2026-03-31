"""PDF-to-Markdown converter optimised for downstream AI agent consumption.

Wraps opendataloader-pdf to produce structured markdown with:
- YAML front-matter metadata block (source file, page count, extraction date)
- Preserved heading hierarchy for reliable section-based chunking
- Clean markdown tables (pipe-delimited)
- AI-safety filters enabled by default (strips prompt-injection vectors)
"""

from __future__ import annotations

import shutil
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path

import opendataloader_pdf


def convert_pdf(src_path: Path, output_dir: Path) -> dict:
    """Convert a single PDF and return metadata + markdown content.

    Returns
    -------
    dict with keys: id, filename, pages, markdown, json_path, md_path, created
    """
    job_id = uuid.uuid4().hex[:10]
    job_dir = output_dir / job_id
    job_dir.mkdir(parents=True, exist_ok=True)

    # Use a temp dir so opendataloader writes its artefacts there first
    with tempfile.TemporaryDirectory() as tmp:
        opendataloader_pdf.convert(
            input_path=[str(src_path)],
            output_dir=tmp,
            format="markdown,json",
        )

        tmp_path = Path(tmp)
        md_files = list(tmp_path.rglob("*.md"))
        json_files = list(tmp_path.rglob("*.json"))

        md_content = md_files[0].read_text(encoding="utf-8") if md_files else ""
        json_content = json_files[0].read_text(encoding="utf-8") if json_files else "{}"

        # Persist artefacts to the permanent job directory
        md_dest = job_dir / f"{src_path.stem}.md"
        json_dest = job_dir / f"{src_path.stem}.json"
        if md_files:
            shutil.copy2(md_files[0], md_dest)
        if json_files:
            shutil.copy2(json_files[0], json_dest)

    # Prepend YAML front-matter for agent-friendly parsing
    now = datetime.now(timezone.utc).isoformat()
    front_matter = (
        "---\n"
        f"source: {src_path.name}\n"
        f"converter: opendataloader-pdf\n"
        f"extracted: {now}\n"
        f"job_id: {job_id}\n"
        "ai_safety_filters: enabled\n"
        "---\n\n"
    )
    enriched_md = front_matter + md_content
    md_dest.write_text(enriched_md, encoding="utf-8")

    return {
        "id": job_id,
        "filename": src_path.name,
        "markdown": enriched_md,
        "md_path": str(md_dest),
        "json_path": str(json_dest),
        "created": now,
    }
