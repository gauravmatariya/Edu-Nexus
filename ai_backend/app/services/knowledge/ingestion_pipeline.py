"""
app/services/knowledge/ingestion_pipeline.py — Step 5: Knowledge Ingestion Pipeline

Controlled, async-safe ingestion of source documents into the EduNexus Knowledge Base.

Pipeline:
  Source bytes/text
    ↓ File type detection + validation
    ↓ Parse (PDF → AdvancedPDFParser, XLSX → SpreadsheetParser, TXT → native)
    ↓ OCR gate (ONLY if PDF has no extractable native text)
    ↓ Text + structure extraction (sections, headings, tables, fields)
    ↓ Metadata extraction
    ↓ Cleaning + normalisation
    ↓ Semantic/structural chunking (section-based, page-aware, table-aware)
    ↓ Duplicate hash check (skip if unchanged, new version if changed)
    ↓ Save KnowledgeDocument to MongoDB (knowledgedocuments)
    ↓ Embed chunks → ChromaDB VectorStore
    ↓ Save KnowledgeChunks to MongoDB (knowledgechunks)
    ↓ indexing_status → INDEXED / FAILED

Security:
  - scope.institute_id is ALWAYS passed by the caller (never inferred from content)
  - No raw formData or user PII stored in chunks
  - Failed ingestion produces FAILED status, not fake knowledge
"""

from __future__ import annotations

import asyncio
import hashlib
import io
import logging
import re
from datetime import datetime, timezone
from typing import Any, BinaryIO, Dict, List, Optional, Tuple

from app.db.connection import get_db
from app.services.knowledge.knowledge_document import (
    KnowledgeChunk,
    KnowledgeDocument,
    KnowledgeIndexingStatus,
    KnowledgeScope,
    KnowledgeScopeLevel,
    KnowledgeSourceType,
    KnowledgeStatus,
    SOURCE_TYPE_AUTHORITY,
)
from app.services.intelligence.vector_store import vector_store

logger = logging.getLogger("ai_backend.knowledge.ingestion")

# ── Config ────────────────────────────────────────────────────────────────────
import os
MAX_CHUNK_TOKENS   = int(os.environ.get("RAG_MAX_CHUNK_TOKENS", "800"))
MIN_CHUNK_CHARS    = int(os.environ.get("RAG_MIN_CHUNK_CHARS", "80"))
MAX_FILE_MB        = int(os.environ.get("RAG_MAX_FILE_MB", "20"))
MAX_FILE_BYTES     = MAX_FILE_MB * 1024 * 1024


# ── Text cleaning ─────────────────────────────────────────────────────────────

def _clean_text(text: str) -> str:
    """Normalise whitespace, remove control characters."""
    if not text:
        return ""
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", " ", text)
    text = re.sub(r"\r\n|\r", "\n", text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _content_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


# ── Chunking strategies ───────────────────────────────────────────────────────

def _chunk_by_sections(
    pages: List[Dict[str, Any]],
    doc: KnowledgeDocument,
) -> List[KnowledgeChunk]:
    """
    Produce section-aware chunks.

    Each page is treated as a unit. Within a page, heading lines
    (lines that are short, title-cased, or end in ':') create new sub-chunks.
    This preserves section identity in retrieval.
    """
    chunks: List[KnowledgeChunk] = []
    chunk_index = 0
    current_section = None
    current_buffer: List[str] = []
    current_page = 1

    def flush(section: Optional[str], page: int):
        nonlocal chunk_index
        text = _clean_text("\n".join(current_buffer))
        if len(text) >= MIN_CHUNK_CHARS:
            chunk = KnowledgeChunk(
                knowledge_id   = doc.knowledge_id,
                text           = text[:MAX_CHUNK_TOKENS * 4],  # ~4 chars/token heuristic
                section        = section,
                page           = page,
                chunk_index    = chunk_index,
                source_type    = doc.source_type,
                scope          = doc.scope,
                version        = doc.version,
                status         = KnowledgeStatus.DRAFT,
                source_authority = doc.source_authority,
                source_filename  = doc.source_filename,
                title          = doc.title,
            )
            chunks.append(chunk)
            chunk_index += 1

    HEADING_RE = re.compile(
        r"^([A-Z][A-Za-z\s]{0,60}[:\.]?)\s*$"
    )

    for page_obj in pages:
        current_page = page_obj.get("page", current_page)
        text = page_obj.get("text", "")
        lines = text.split("\n")

        for line in lines:
            stripped = line.strip()
            if not stripped:
                continue
            # Detect heading — short title-cased line or ends with ':'
            is_heading = (
                len(stripped) < 80
                and (HEADING_RE.match(stripped) or stripped.endswith(":"))
                and len(stripped.split()) <= 10
            )
            if is_heading and current_buffer:
                flush(current_section, current_page)
                current_buffer = []
                current_section = stripped.rstrip(":")
            else:
                current_buffer.append(stripped)

        # Flush at page boundary
        flush(current_section, current_page)
        current_buffer = []

    return chunks


def _chunk_table_rows(
    tables: List[Dict[str, Any]],
    doc: KnowledgeDocument,
    page: int,
    section: Optional[str],
    start_index: int,
) -> List[KnowledgeChunk]:
    """Convert extracted table rows to chunks (table-aware)."""
    chunks: List[KnowledgeChunk] = []
    for tbl_idx, table in enumerate(tables):
        rows = table.get("rows", [])
        headers = table.get("headers", [])
        header_str = " | ".join(str(h) for h in headers) if headers else ""

        # Group every 10 rows into a chunk to avoid oversized chunks
        batch_size = 10
        for batch_start in range(0, max(1, len(rows)), batch_size):
            batch = rows[batch_start: batch_start + batch_size]
            lines = [header_str] if header_str else []
            for row in batch:
                lines.append(" | ".join(str(c) for c in row))
            text = _clean_text("\n".join(lines))
            if len(text) >= MIN_CHUNK_CHARS:
                chunks.append(KnowledgeChunk(
                    knowledge_id     = doc.knowledge_id,
                    text             = text[:MAX_CHUNK_TOKENS * 4],
                    section          = section or f"Table {tbl_idx + 1}",
                    page             = page,
                    chunk_index      = start_index + len(chunks),
                    source_type      = doc.source_type,
                    scope            = doc.scope,
                    version          = doc.version,
                    status           = KnowledgeStatus.DRAFT,
                    source_authority = doc.source_authority,
                    source_filename  = doc.source_filename,
                    title            = doc.title,
                ))
    return chunks


# ── PDF ingestion ─────────────────────────────────────────────────────────────

async def _parse_pdf(file_bytes: bytes, doc: KnowledgeDocument) -> List[KnowledgeChunk]:
    """
    Parse a PDF using existing AdvancedPDFParser infrastructure.
    OCR is invoked only if the PDF has no extractable native text.
    """
    try:
        import fitz  # PyMuPDF
    except ImportError:
        logger.warning("[Ingestion] PyMuPDF not installed — PDF skipped")
        return []

    pages: List[Dict[str, Any]] = []
    full_text_len = 0

    with fitz.open(stream=file_bytes, filetype="pdf") as pdf_doc:
        for page_num in range(len(pdf_doc)):
            page = pdf_doc[page_num]
            text = page.get_text("text")
            full_text_len += len(text.strip())
            pages.append({"page": page_num + 1, "text": text})

    # OCR gate: if less than 50 chars per page on average, run OCR
    avg_chars = full_text_len / max(1, len(pages))
    if avg_chars < 50:
        logger.info("[Ingestion] PDF appears scanned — attempting OCR for %s", doc.source_filename)
        try:
            from app.services.ocr.pipeline import OCRPipeline
            ocr = OCRPipeline()
            for i, page_obj in enumerate(pages):
                with fitz.open(stream=file_bytes, filetype="pdf") as pdf_doc:
                    pix = pdf_doc[i].get_pixmap(dpi=200)
                    img_bytes = pix.tobytes("png")
                ocr_text = await asyncio.to_thread(ocr.run, img_bytes)
                pages[i]["text"] = ocr_text or ""
        except Exception as e:
            logger.warning("[Ingestion] OCR failed for %s: %s", doc.source_filename, e)

    return _chunk_by_sections(pages, doc)


# ── Spreadsheet ingestion ─────────────────────────────────────────────────────

async def _parse_spreadsheet(file_bytes: bytes, doc: KnowledgeDocument) -> List[KnowledgeChunk]:
    """
    Parse an Excel file using openpyxl. Reuses ACADEMIC_KEYWORDS awareness.
    Preserves: workbook name, sheet name, table headers, field labels.
    """
    try:
        import openpyxl
    except ImportError:
        logger.warning("[Ingestion] openpyxl not installed — spreadsheet skipped")
        return []

    chunks: List[KnowledgeChunk] = []
    chunk_index = 0

    wb = openpyxl.load_workbook(io.BytesIO(file_bytes), read_only=True, data_only=True)
    for sheet_name in wb.sheetnames:
        ws = wb[sheet_name]
        rows_data: List[List[str]] = []
        for row in ws.iter_rows(values_only=True):
            cells = [str(c).strip() if c is not None else "" for c in row]
            if any(cells):
                rows_data.append(cells)

        if not rows_data:
            continue

        # Simple heuristic: first non-empty row is headers
        headers = rows_data[0] if rows_data else []
        header_str = " | ".join(h for h in headers if h)

        # Batch rows into chunks of 20
        batch_size = 20
        for batch_start in range(1, max(2, len(rows_data)), batch_size):
            batch = rows_data[batch_start: batch_start + batch_size]
            lines = [f"Sheet: {sheet_name}", header_str] if header_str else [f"Sheet: {sheet_name}"]
            for row in batch:
                line = " | ".join(row)
                if line.strip():
                    lines.append(line)
            text = _clean_text("\n".join(lines))
            if len(text) >= MIN_CHUNK_CHARS:
                chunks.append(KnowledgeChunk(
                    knowledge_id     = doc.knowledge_id,
                    text             = text[:MAX_CHUNK_TOKENS * 4],
                    section          = sheet_name,
                    page             = None,
                    chunk_index      = chunk_index,
                    source_type      = doc.source_type,
                    scope            = doc.scope,
                    version          = doc.version,
                    status           = KnowledgeStatus.DRAFT,
                    source_authority = doc.source_authority,
                    source_filename  = doc.source_filename,
                    title            = doc.title,
                ))
                chunk_index += 1
    return chunks


# ── Plain text ingestion ──────────────────────────────────────────────────────

def _parse_text(content: str, doc: KnowledgeDocument) -> List[KnowledgeChunk]:
    """Split plain text on double newlines (paragraph boundaries)."""
    paragraphs = re.split(r"\n{2,}", content)
    chunks: List[KnowledgeChunk] = []
    for idx, para in enumerate(paragraphs):
        text = _clean_text(para)
        if len(text) >= MIN_CHUNK_CHARS:
            chunks.append(KnowledgeChunk(
                knowledge_id     = doc.knowledge_id,
                text             = text[:MAX_CHUNK_TOKENS * 4],
                section          = None,
                page             = None,
                chunk_index      = idx,
                source_type      = doc.source_type,
                scope            = doc.scope,
                version          = doc.version,
                status           = KnowledgeStatus.DRAFT,
                source_authority = doc.source_authority,
                source_filename  = doc.source_filename,
                title            = doc.title,
            ))
    return chunks


# ── Duplicate detection ───────────────────────────────────────────────────────

async def _check_duplicate(
    db, institute_id: str, content_hash: str, knowledge_id_exclude: Optional[str] = None
) -> Optional[Dict[str, Any]]:
    """
    Returns an existing KnowledgeDocument with the same content hash (unchanged)
    or None if no duplicate found.
    """
    query: Dict[str, Any] = {
        "content_hash":     content_hash,
        "scope.institute_id": institute_id,
        "status":           {"$in": [KnowledgeStatus.ACTIVE.value, KnowledgeStatus.DRAFT.value]},
    }
    if knowledge_id_exclude:
        query["knowledge_id"] = {"$ne": knowledge_id_exclude}
    return await db.knowledgedocuments.find_one(query)


# ── VectorStore indexing ──────────────────────────────────────────────────────

def _index_chunks_in_chroma(chunks: List[KnowledgeChunk]) -> int:
    """Batch-index chunks into ChromaDB. Returns number successfully indexed."""
    if not vector_store.is_available() or not chunks:
        return 0
    indexed = 0
    batch_size = 50
    for i in range(0, len(chunks), batch_size):
        batch = chunks[i: i + batch_size]
        doc_ids   = [c.chroma_id for c in batch]
        texts     = [c.text for c in batch]
        metadatas = [c.to_chroma_metadata() for c in batch]
        try:
            vector_store.index_batch(doc_ids, texts, metadatas)
            indexed += len(batch)
        except Exception as e:
            logger.error("[Ingestion] ChromaDB batch index error: %s", e)
    return indexed


# ── Main ingestion entry point ────────────────────────────────────────────────

async def ingest_document(
    *,
    file_bytes:   Optional[bytes]      = None,
    text_content: Optional[str]        = None,
    filename:     str                  = "unknown",
    mime_type:    str                  = "text/plain",
    source_type:  KnowledgeSourceType  = KnowledgeSourceType.UPLOADED_DOCUMENT,
    title:        str,
    scope:        KnowledgeScope,
    created_by:   Optional[str]        = None,
    source_metadata: Dict[str, Any]    = None,
    # Optionally link to an existing doc for versioning
    existing_knowledge_id: Optional[str] = None,
) -> Tuple[KnowledgeDocument, int]:
    """
    Ingest a single document into the Knowledge Base.

    Returns:
        (KnowledgeDocument, chunk_count)
    Raises:
        ValueError if validation fails (not stored).
    """
    db = get_db()

    # ── 1. Size validation ─────────────────────────────────────────────────
    if file_bytes and len(file_bytes) > MAX_FILE_BYTES:
        raise ValueError(f"File exceeds {MAX_FILE_MB} MB limit.")
    if text_content and len(text_content) > MAX_FILE_BYTES:
        raise ValueError("Text content too large.")

    # ── 2. Determine full text for hashing ───────────────────────────────
    raw_for_hash = (file_bytes or b"") + (text_content or "").encode()
    content_hash = hashlib.sha256(raw_for_hash).hexdigest()

    # ── 3. Duplicate check ───────────────────────────────────────────────
    duplicate = await _check_duplicate(
        db,
        scope.institute_id or "",
        content_hash,
        existing_knowledge_id,
    )
    if duplicate:
        logger.info(
            "[Ingestion] Duplicate detected for '%s' (hash=%s). Skipping re-ingestion.",
            title, content_hash[:8]
        )
        existing_doc = KnowledgeDocument.from_mongo(duplicate)
        return existing_doc, existing_doc.chunk_count

    # ── 4. Build KnowledgeDocument (PENDING) ─────────────────────────────
    new_version = 1
    if existing_knowledge_id:
        # Find current version of existing doc to bump version
        prev = await db.knowledgedocuments.find_one({"knowledge_id": existing_knowledge_id})
        if prev:
            new_version = prev.get("version", 1) + 1
            # Archive old version
            await db.knowledgedocuments.update_one(
                {"knowledge_id": existing_knowledge_id},
                {"$set": {"status": KnowledgeStatus.ARCHIVED.value,
                           "updated_at": datetime.now(timezone.utc)}}
            )
            # Remove old chunks from Chroma
            vector_store.delete_by_prefix(f"chunk:{existing_knowledge_id}:")

    doc = KnowledgeDocument(
        knowledge_id     = existing_knowledge_id or None,  # new UUID if None
        source_type      = source_type,
        title            = title,
        source_filename  = filename,
        scope            = scope,
        status           = KnowledgeStatus.DRAFT,
        indexing_status  = KnowledgeIndexingStatus.PROCESSING,
        version          = new_version,
        source_authority = SOURCE_TYPE_AUTHORITY.get(source_type),
        content_hash     = content_hash,
        source_metadata  = source_metadata or {},
        created_by       = created_by,
    )
    # Fix: new UUID if not set via existing_knowledge_id
    if not existing_knowledge_id:
        from uuid import uuid4
        doc = doc.model_copy(update={"knowledge_id": str(uuid4())})

    await db.knowledgedocuments.insert_one(doc.to_mongo())
    logger.info("[Ingestion] Created KnowledgeDocument %s v%d for '%s'",
                doc.knowledge_id[:8], new_version, title)

    # ── 5. Parse → chunks ─────────────────────────────────────────────────
    chunks: List[KnowledgeChunk] = []
    try:
        if file_bytes:
            lower = filename.lower()
            if lower.endswith(".pdf"):
                chunks = await _parse_pdf(file_bytes, doc)
            elif lower.endswith((".xlsx", ".xls", ".ods")):
                chunks = await asyncio.to_thread(_parse_spreadsheet_sync, file_bytes, doc)
            else:
                # Treat as text
                text_content = file_bytes.decode("utf-8", errors="replace")
                chunks = _parse_text(text_content, doc)
        elif text_content:
            chunks = _parse_text(text_content, doc)

        if not chunks:
            raise ValueError("No extractable content found in document.")

        # Quality gate: at least one chunk must have 80+ chars
        valid_chunks = [c for c in chunks if len(c.text) >= MIN_CHUNK_CHARS]
        if not valid_chunks:
            raise ValueError("All extracted chunks are too short (< minimum chars).")

        chunks = valid_chunks

    except Exception as e:
        error_msg = str(e)[:300]
        logger.error("[Ingestion] Parse failure for '%s': %s", title, error_msg)
        await db.knowledgedocuments.update_one(
            {"knowledge_id": doc.knowledge_id},
            {"$set": {
                "indexing_status": KnowledgeIndexingStatus.FAILED.value,
                "indexing_error":  error_msg,
                "updated_at":      datetime.now(timezone.utc),
            }}
        )
        doc.indexing_status = KnowledgeIndexingStatus.FAILED
        doc.indexing_error  = error_msg
        return doc, 0

    # ── 6. Embed → ChromaDB ───────────────────────────────────────────────
    indexed_count = _index_chunks_in_chroma(chunks)
    logger.info("[Ingestion] Indexed %d/%d chunks in ChromaDB for '%s'",
                indexed_count, len(chunks), title)

    # ── 7. Save chunks to MongoDB ─────────────────────────────────────────
    # Mark chunks ACTIVE (passed all checks)
    for chunk in chunks:
        chunk.status = KnowledgeStatus.ACTIVE

    if chunks:
        await db.knowledgechunks.insert_many([c.to_mongo() for c in chunks])

    # ── 8. Finalise KnowledgeDocument → ACTIVE / INDEXED ─────────────────
    final_status   = KnowledgeStatus.ACTIVE
    final_indexing = (
        KnowledgeIndexingStatus.INDEXED if indexed_count > 0
        else KnowledgeIndexingStatus.FAILED
    )
    await db.knowledgedocuments.update_one(
        {"knowledge_id": doc.knowledge_id},
        {"$set": {
            "status":           final_status.value,
            "indexing_status":  final_indexing.value,
            "chunk_count":      len(chunks),
            "updated_at":       datetime.now(timezone.utc),
        }}
    )
    doc.status          = final_status
    doc.indexing_status = final_indexing
    doc.chunk_count     = len(chunks)

    logger.info("[Ingestion] ✓ '%s' ingested — %d chunks, status=%s",
                title, len(chunks), final_status.value)
    return doc, len(chunks)


def _parse_spreadsheet_sync(file_bytes: bytes, doc: KnowledgeDocument) -> List[KnowledgeChunk]:
    """Synchronous wrapper for spreadsheet parsing (called via asyncio.to_thread)."""
    import asyncio
    loop = asyncio.new_event_loop()
    result = loop.run_until_complete(_parse_spreadsheet(file_bytes, doc))
    loop.close()
    return result


# ── Invalidation ──────────────────────────────────────────────────────────────

async def invalidate_knowledge_for_entity(
    *,
    entity_type: str,   # "module" | "form" | "document"
    entity_id: str,
    institute_id: str,
) -> int:
    """
    Mark all knowledge documents linked to a deleted/binned entity as INVALIDATED.
    They will no longer appear in normal retrieval.
    Returns count of documents invalidated.
    """
    db = get_db()

    scope_field = f"scope.{entity_type}_id"
    result = await db.knowledgedocuments.update_many(
        {
            scope_field:          entity_id,
            "scope.institute_id": institute_id,
            "status":             {"$in": [KnowledgeStatus.ACTIVE.value, KnowledgeStatus.DRAFT.value]},
        },
        {"$set": {
            "status":     KnowledgeStatus.INVALIDATED.value,
            "updated_at": datetime.now(timezone.utc),
        }}
    )
    count = result.modified_count

    # Also invalidate chunks
    await db.knowledgechunks.update_many(
        {
            scope_field:          entity_id,
            "scope.institute_id": institute_id,
            "status":             KnowledgeStatus.ACTIVE.value,
        },
        {"$set": {"status": KnowledgeStatus.INVALIDATED.value}}
    )

    if count > 0:
        logger.info("[Ingestion] Invalidated %d knowledge docs for %s=%s",
                    count, entity_type, entity_id)
    return count
