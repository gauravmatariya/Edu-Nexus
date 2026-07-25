from fastapi import APIRouter, Depends, Body, HTTPException, status, Query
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
from app.services.knowledge.graph_engine import rebuild_graph

router = APIRouter()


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
    """
    Multi-strategy knowledge search.
    Priority: Exact match → Alias expansion → Regex → Semantic ML similarity.
    """
    try:
        db = get_db()
        results = await KnowledgeSearchEngine.search(
            db, user_id, institute_id, query, limit
        )
        # Sanitise ObjectIds for JSON serialisation
        for r in results:
            if "_id" in r:
                r["_id"] = str(r["_id"])
        return {
            "success": True,
            "query": query,
            "results": results,
            "count": len(results),
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/graph", dependencies=[Depends(verify_api_key)])
async def get_knowledge_graph(
    user_id: str = Query(...),
    institute_id: str = Query(...),
) -> dict:
    """
    Returns the institutional knowledge graph rooted at all top-level entities.
    Useful for visualising Institution → Department → Program → Faculty relationships.
    """
    try:
        db = get_db()
        records = await db.knowledgerecords.find(
            {"userId": user_id, "instituteId": institute_id, "status": "active"}
        ).to_list(length=2000)

        graph = rebuild_graph(records)
        roots = graph.find_roots()
        tree = [graph.to_dict(r) for r in roots]

        return {
            "success": True,
            "institute_id": institute_id,
            "roots": len(roots),
            "graph": tree,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
