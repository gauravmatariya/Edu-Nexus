"""
Knowledge API Routes — /api/v1/knowledge
==========================================
Phase 5: Extended with graph traversal, ontology resolution,
quality dashboard, proactive recommendations, correction capture,
and semantic feedback endpoints.

All existing endpoints are preserved and backwards-compatible.
"""

from fastapi import APIRouter, Depends, Body, HTTPException, status, Query
from pydantic import BaseModel, Field
from typing import Optional, List, Any, Dict

from app.core.security import verify_api_key
from app.db.connection import get_db
from app.schemas.knowledge_schemas import (
    KnowledgeLearnRequest,
    KnowledgeMergeRequest,
    KnowledgeRollbackRequest,
    KnowledgeResponse,
    KnowledgeStatsResponse,
    KnowledgeHistoryResponse,
)
from app.services.knowledge.engine import (
    KnowledgeLearningEngine,
    KnowledgeMergeEngine,
    RollbackEngine,
    KnowledgeHistoryEngine,
    KnowledgeStatisticsEngine,
    KnowledgeSearchEngine,
)
from app.services.knowledge.graph_engine import graph_engine
from app.services.knowledge.ontology_service import ontology_service
from app.services.knowledge.quality_monitor import quality_monitor
from app.services.knowledge.proactive_pipeline import proactive_pipeline
from app.services.knowledge.orchestrator import intelligence_orchestrator

router = APIRouter()


# ── Request Schemas ────────────────────────────────────────────────────────────

class CorrectionRequest(BaseModel):
    institute_id: str
    module_id: str
    original_field: str
    corrected_field: str
    field_type_change: Optional[str] = None
    actor_id: str = "admin"


class SemanticFeedbackRequest(BaseModel):
    institute_id: str
    original_term: str
    canonical_term: str
    approved: bool
    actor_id: str
    comment: Optional[str] = ""


class OntologyMappingRequest(BaseModel):
    institute_id: str
    variant: str
    canonical: str
    display_name: Optional[str] = None
    category: str = "custom"
    approved_by: str = "admin"


class RecommendationActionRequest(BaseModel):
    institute_id: str
    recommendation_id: str
    accepted: bool
    actor_id: str
    recommendation_type: str = "general"


# ── Legacy Endpoints (Preserved) ───────────────────────────────────────────────

@router.post(
    "/learn", response_model=KnowledgeResponse, dependencies=[Depends(verify_api_key)]
)
async def learn_knowledge(request: KnowledgeLearnRequest = Body(...)) -> dict:
    try:
        result = await KnowledgeLearningEngine.process_learning(request)
        return result.model_dump()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post(
    "/merge", response_model=KnowledgeResponse, dependencies=[Depends(verify_api_key)]
)
async def merge_knowledge(request: KnowledgeMergeRequest = Body(...)) -> dict:
    try:
        result = await KnowledgeMergeEngine.merge(request)
        return result.model_dump()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post(
    "/rollback",
    response_model=KnowledgeResponse,
    dependencies=[Depends(verify_api_key)],
)
async def rollback_knowledge(request: KnowledgeRollbackRequest = Body(...)) -> dict:
    try:
        result = await RollbackEngine.rollback(request)
        return result.model_dump()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get(
    "/history",
    response_model=KnowledgeHistoryResponse,
    dependencies=[Depends(verify_api_key)],
)
async def get_knowledge_history(record_id: str) -> dict:
    try:
        result = await KnowledgeHistoryEngine.get_history(record_id)
        return result.model_dump()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get(
    "/statistics",
    response_model=KnowledgeStatsResponse,
    dependencies=[Depends(verify_api_key)],
)
async def get_knowledge_statistics(institute_id: str) -> dict:
    try:
        result = await KnowledgeStatisticsEngine.get_stats(institute_id)
        return result.model_dump()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/search", dependencies=[Depends(verify_api_key)])
async def search_knowledge(
    user_id: str = Query(...),
    institute_id: str = Query(...),
    query: str = Query(..., min_length=1),
    limit: int = Query(20, ge=1, le=100),
) -> dict:
    """Multi-strategy knowledge search (exact → alias → fuzzy → semantic ML)."""
    try:
        db = get_db()
        results = await KnowledgeSearchEngine.search(db, user_id, institute_id, query, limit)
        for r in results:
            if "_id" in r:
                r["_id"] = str(r["_id"])
        return {"success": True, "query": query, "results": results, "count": len(results)}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ── Phase 5: Graph Traversal ───────────────────────────────────────────────────

@router.get(
    "/graph/neighbors/{entity_id:path}",
    summary="BFS traversal of the knowledge graph from an entity",
    dependencies=[Depends(verify_api_key)],
)
async def get_graph_neighbors(
    entity_id: str,
    institute_id: str = Query(...),
    depth: int = Query(2, ge=1, le=4),
    rel_types: Optional[str] = Query(None, description="Comma-separated relationship types"),
):
    db = get_db()
    try:
        rel_list = [r.strip() for r in rel_types.split(",")] if rel_types else None
        subgraph = await graph_engine.query_neighbors(
            db=db,
            institute_id=institute_id,
            entity_id=entity_id,
            depth=depth,
            rel_types=rel_list,
        )
        return {
            "success": True,
            "entity_id": entity_id,
            "depth": depth,
            "node_count": len(subgraph["nodes"]),
            "edge_count": len(subgraph["edges"]),
            **subgraph,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get(
    "/graph/path",
    summary="Shortest path between two knowledge graph entities",
    dependencies=[Depends(verify_api_key)],
)
async def find_entity_path(
    institute_id: str = Query(...),
    source_id: str = Query(...),
    target_id: str = Query(...),
    max_depth: int = Query(5, ge=1, le=8),
):
    db = get_db()
    try:
        path = await graph_engine.find_path(
            db=db,
            institute_id=institute_id,
            source_id=source_id,
            target_id=target_id,
            max_depth=max_depth,
        )
        return {
            "success": True,
            "source_id": source_id,
            "target_id": target_id,
            "path": path,
            "path_length": len(path) - 1 if path else None,
            "reachable": path is not None,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get(
    "/graph/stats",
    summary="Knowledge graph statistics for an institution",
    dependencies=[Depends(verify_api_key)],
)
async def get_graph_stats(institute_id: str = Query(...)):
    db = get_db()
    try:
        stats = await graph_engine.graph_stats(db, institute_id)
        return {"success": True, "institute_id": institute_id, **stats}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ── Phase 5: Ontology ──────────────────────────────────────────────────────────

@router.get(
    "/ontology/resolve",
    summary="Resolve a term to its canonical academic concept",
    dependencies=[Depends(verify_api_key)],
)
async def resolve_term(
    term: str = Query(..., min_length=1),
    institute_id: str = Query(...),
):
    db = get_db()
    try:
        resolved = await ontology_service.resolve(db, term, institute_id)
        return {"success": True, "input_term": term, **resolved}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post(
    "/ontology/mapping",
    summary="Administrator adds a custom synonym mapping",
    dependencies=[Depends(verify_api_key)],
)
async def add_ontology_mapping(body: OntologyMappingRequest = Body(...)):
    db = get_db()
    try:
        mapping = await ontology_service.add_mapping(
            db=db,
            institute_id=body.institute_id,
            variant=body.variant,
            canonical=body.canonical,
            display_name=body.display_name,
            category=body.category,
            approved_by=body.approved_by,
        )
        return {"success": True, "mapping": mapping}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get(
    "/ontology/mappings",
    summary="List all institution-specific ontology mappings",
    dependencies=[Depends(verify_api_key)],
)
async def list_ontology_mappings(institute_id: str = Query(...)):
    db = get_db()
    try:
        mappings = await ontology_service.list_institution_mappings(db, institute_id)
        return {"success": True, "count": len(mappings), "mappings": mappings}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get(
    "/ontology/seed",
    summary="View the built-in academic ontology seed clusters",
    dependencies=[Depends(verify_api_key)],
)
async def get_seed_ontology():
    clusters = ontology_service.get_seed_clusters()
    return {"success": True, "cluster_count": len(clusters), "clusters": clusters}


@router.post(
    "/ontology/synonyms",
    summary="Detect synonym clusters within a list of terms",
    dependencies=[Depends(verify_api_key)],
)
async def detect_synonyms(
    institute_id: str = Query(...),
    terms: List[str] = Body(..., embed=True),
):
    db = get_db()
    try:
        clusters = await ontology_service.detect_synonyms(db, terms, institute_id)
        return {"success": True, "input_count": len(terms), "clusters": clusters}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ── Phase 5: Learning & Correction Capture ────────────────────────────────────

@router.post(
    "/correction",
    summary="Record a field correction made by an administrator",
    dependencies=[Depends(verify_api_key)],
)
async def record_correction(body: CorrectionRequest = Body(...)):
    db = get_db()
    try:
        result = await intelligence_orchestrator.on_field_corrected(
            db=db,
            institute_id=body.institute_id,
            module_id=body.module_id,
            original_field=body.original_field,
            corrected_field=body.corrected_field,
            field_type_change=body.field_type_change,
            actor_id=body.actor_id,
        )
        return {"success": True, **result}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post(
    "/feedback",
    summary="Submit semantic feedback on an ontology term mapping",
    dependencies=[Depends(verify_api_key)],
)
async def submit_semantic_feedback(body: SemanticFeedbackRequest = Body(...)):
    db = get_db()
    try:
        result = await intelligence_orchestrator.on_semantic_feedback(
            db=db,
            institute_id=body.institute_id,
            original_term=body.original_term,
            canonical_term=body.canonical_term,
            approved=body.approved,
            actor_id=body.actor_id,
            comment=body.comment or "",
        )
        return {"success": True, **result}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ── Phase 5: Quality Dashboard ────────────────────────────────────────────────

@router.get(
    "/quality/dashboard",
    summary="AI quality metrics dashboard for an institution",
    dependencies=[Depends(verify_api_key)],
)
async def get_quality_dashboard(
    institute_id: str = Query(...),
    days: int = Query(30, ge=1, le=365),
):
    db = get_db()
    try:
        dashboard = await quality_monitor.get_dashboard(db, institute_id, days)
        return {"success": True, **dashboard}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get(
    "/quality/timeseries",
    summary="Time-series data for a specific quality metric",
    dependencies=[Depends(verify_api_key)],
)
async def get_quality_timeseries(
    institute_id: str = Query(...),
    metric_type: str = Query(...),
    days: int = Query(30, ge=1, le=365),
):
    db = get_db()
    try:
        series = await quality_monitor.get_time_series(db, institute_id, metric_type, days)
        return {"success": True, "metric_type": metric_type, "data": series}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get(
    "/quality/regressions",
    summary="Recent AI quality regression flags",
    dependencies=[Depends(verify_api_key)],
)
async def get_regressions(
    institute_id: str = Query(...),
    days: int = Query(7, ge=1, le=30),
):
    db = get_db()
    try:
        regressions = await quality_monitor.get_regressions(db, institute_id, days)
        return {"success": True, "count": len(regressions), "regressions": regressions}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ── Phase 5: Proactive Recommendations ────────────────────────────────────────

@router.get(
    "/proactive/{document_id:path}",
    summary="Fetch proactive recommendations for a document",
    dependencies=[Depends(verify_api_key)],
)
async def get_proactive_recommendations(
    document_id: str,
    institute_id: str = Query(...),
    status: str = Query("pending"),
    limit: int = Query(50, le=200),
):
    db = get_db()
    try:
        recs = await proactive_pipeline.get_recommendations(
            db=db,
            institute_id=institute_id,
            document_id=document_id,
            status=status,
            limit=limit,
        )
        return {
            "success": True,
            "document_id": document_id,
            "count": len(recs),
            "recommendations": recs,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post(
    "/proactive/action",
    summary="Accept or reject a proactive recommendation",
    dependencies=[Depends(verify_api_key)],
)
async def act_on_recommendation(body: RecommendationActionRequest = Body(...)):
    db = get_db()
    try:
        result = await intelligence_orchestrator.on_recommendation_acted(
            db=db,
            institute_id=body.institute_id,
            recommendation_id=body.recommendation_id,
            accepted=body.accepted,
            actor_id=body.actor_id,
            recommendation_type=body.recommendation_type,
        )
        return {"success": True, **result}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ── Phase 5: Learning Stats ────────────────────────────────────────────────────

@router.get(
    "/learning/stats",
    summary="Learning pipeline statistics for an institution",
    dependencies=[Depends(verify_api_key)],
)
async def get_learning_stats(institute_id: str = Query(...)):
    db = get_db()
    try:
        from app.services.knowledge.learning_engine import learning_engine
        stats = await learning_engine.get_learning_stats(db, institute_id)
        return {"success": True, "institute_id": institute_id, **stats}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ── Legacy: Graph endpoint (updated to use Phase 5 engine) ────────────────────

@router.get("/graph", dependencies=[Depends(verify_api_key)])
async def get_knowledge_graph(
    user_id: str = Query(...),
    institute_id: str = Query(...),
):
    """Returns the institutional knowledge graph. Phase 5: uses persistent graph engine."""
    db = get_db()
    try:
        stats = await graph_engine.graph_stats(db, institute_id)
        entities = await graph_engine.list_entities(db, institute_id, limit=500)
        return {
            "success": True,
            "institute_id": institute_id,
            "stats": stats,
            "entities": entities,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ── Step 5: Ingestion Endpoints ────────────────────────────────────────────────

from fastapi import File, UploadFile, Form
from typing import Optional


class IngestTextRequest(BaseModel):
    title:        str
    content:      str
    source_type:  str = "UPLOADED_DOCUMENT"
    institute_id: str
    department:   Optional[str] = None
    module_id:    Optional[str] = None
    form_id:      Optional[str] = None
    scope_level:  str = "institute"
    created_by:   Optional[str] = None


@router.post(
    "/ingest/text",
    tags=["Step 5 Knowledge Ingestion"],
    dependencies=[Depends(verify_api_key)],
    summary="Ingest plain text or documentation into the Knowledge Base",
)
async def ingest_text_knowledge(
    request: IngestTextRequest = Body(...),
) -> dict:
    """
    Ingest structured text (documentation, field definitions, policies) into
    the EduNexus Knowledge Base. The content is chunked, embedded in ChromaDB,
    and stored in MongoDB with full lifecycle management.

    - `source_type`: One of SYSTEM_DOCUMENTATION, FORM_DEFINITION, FIELD_DEFINITION,
      MODULE_DOCUMENTATION, POLICY, TEMPLATE, INSTITUTE_DOCUMENT, APPROVED_KNOWLEDGE,
      HISTORICAL_REFERENCE, HELP_CONTENT, UPLOADED_DOCUMENT
    - `scope_level`: global | institute | department | module | form
    - `institute_id`: Required for institute-scoped and below
    """
    from app.services.knowledge.ingestion_pipeline import ingest_document
    from app.services.knowledge.knowledge_document import (
        KnowledgeScope, KnowledgeScopeLevel, KnowledgeSourceType
    )

    try:
        source_type = KnowledgeSourceType(request.source_type)
    except ValueError:
        raise HTTPException(
            status_code=422,
            detail=f"Invalid source_type '{request.source_type}'. Valid values: "
                   f"{[e.value for e in KnowledgeSourceType]}"
        )

    try:
        scope_level = KnowledgeScopeLevel(request.scope_level)
    except ValueError:
        scope_level = KnowledgeScopeLevel.INSTITUTE

    scope = KnowledgeScope(
        level        = scope_level,
        institute_id = request.institute_id,
        department   = request.department,
        module_id    = request.module_id,
        form_id      = request.form_id,
    )

    try:
        doc, chunk_count = await ingest_document(
            text_content     = request.content,
            filename         = f"{request.title.replace(' ', '_')}.txt",
            mime_type        = "text/plain",
            source_type      = source_type,
            title            = request.title,
            scope            = scope,
            created_by       = request.created_by,
        )
        return {
            "success":       True,
            "knowledge_id":  doc.knowledge_id,
            "title":         doc.title,
            "status":        doc.status.value,
            "indexing_status": doc.indexing_status.value,
            "chunk_count":   chunk_count,
            "version":       doc.version,
            "source_authority": doc.source_authority.value,
        }
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Ingestion failed: {str(e)}")


@router.post(
    "/ingest/file",
    tags=["Step 5 Knowledge Ingestion"],
    dependencies=[Depends(verify_api_key)],
    summary="Upload a file (PDF, XLSX) into the Knowledge Base",
)
async def ingest_file_knowledge(
    file:         UploadFile = File(...),
    title:        str        = Form(...),
    institute_id: str        = Form(...),
    source_type:  str        = Form("UPLOADED_DOCUMENT"),
    scope_level:  str        = Form("institute"),
    department:   Optional[str] = Form(None),
    module_id:    Optional[str] = Form(None),
    form_id:      Optional[str] = Form(None),
    created_by:   Optional[str] = Form(None),
) -> dict:
    """
    Upload a PDF or Excel file into the Knowledge Base.

    PDF files are parsed with PyMuPDF + pdfplumber.
    Excel files are parsed with openpyxl.
    OCR is automatically applied for scanned PDFs.
    """
    from app.services.knowledge.ingestion_pipeline import ingest_document
    from app.services.knowledge.knowledge_document import (
        KnowledgeScope, KnowledgeScopeLevel, KnowledgeSourceType
    )

    # Read file
    file_bytes = await file.read()
    if len(file_bytes) == 0:
        raise HTTPException(status_code=422, detail="Uploaded file is empty.")

    try:
        source_type_enum = KnowledgeSourceType(source_type)
    except ValueError:
        raise HTTPException(status_code=422, detail=f"Invalid source_type: {source_type}")

    try:
        scope_level_enum = KnowledgeScopeLevel(scope_level)
    except ValueError:
        scope_level_enum = KnowledgeScopeLevel.INSTITUTE

    scope = KnowledgeScope(
        level        = scope_level_enum,
        institute_id = institute_id,
        department   = department,
        module_id    = module_id,
        form_id      = form_id,
    )

    try:
        doc, chunk_count = await ingest_document(
            file_bytes  = file_bytes,
            filename    = file.filename or "upload.pdf",
            mime_type   = file.content_type or "application/octet-stream",
            source_type = source_type_enum,
            title       = title,
            scope       = scope,
            created_by  = created_by,
        )
        return {
            "success":         True,
            "knowledge_id":    doc.knowledge_id,
            "title":           doc.title,
            "filename":        file.filename,
            "status":          doc.status.value,
            "indexing_status": doc.indexing_status.value,
            "chunk_count":     chunk_count,
            "version":         doc.version,
            "source_authority": doc.source_authority.value,
        }
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"File ingestion failed: {str(e)}")


@router.post(
    "/invalidate",
    tags=["Step 5 Knowledge Ingestion"],
    dependencies=[Depends(verify_api_key)],
    summary="Invalidate all knowledge documents linked to a deleted entity",
)
async def invalidate_entity_knowledge(
    entity_type:  str = Body(..., embed=False),
    entity_id:    str = Body(..., embed=False),
    institute_id: str = Body(..., embed=False),
) -> dict:
    """
    When a module, form, or document is deleted/moved to bin,
    call this endpoint to mark linked knowledge as INVALIDATED.
    INVALIDATED knowledge never appears in normal retrieval.
    """
    from app.services.knowledge.ingestion_pipeline import invalidate_knowledge_for_entity

    count = await invalidate_knowledge_for_entity(
        entity_type  = entity_type,
        entity_id    = entity_id,
        institute_id = institute_id,
    )
    return {
        "success":   True,
        "invalidated_count": count,
        "entity_type": entity_type,
        "entity_id":   entity_id,
    }
