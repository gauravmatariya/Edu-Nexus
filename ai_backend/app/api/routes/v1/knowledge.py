from fastapi import APIRouter, Depends, Body, HTTPException, status
from app.core.security import verify_api_key
from app.schemas.knowledge_schemas import (
    KnowledgeLearnRequest, KnowledgeMergeRequest, KnowledgeRollbackRequest,
    KnowledgeResponse, KnowledgeStatsResponse, KnowledgeHistoryResponse
)
from app.services.knowledge.engine import (
    KnowledgeLearningEngine, KnowledgeMergeEngine, RollbackEngine,
    KnowledgeHistoryEngine, KnowledgeStatisticsEngine
)

router = APIRouter()

@router.post("/learn", response_model=KnowledgeResponse, dependencies=[Depends(verify_api_key)])
async def learn_knowledge(request: KnowledgeLearnRequest = Body(...)) -> dict:
    try:
        result = await KnowledgeLearningEngine.process_learning(request)
        return result.model_dump()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/merge", response_model=KnowledgeResponse, dependencies=[Depends(verify_api_key)])
async def merge_knowledge(request: KnowledgeMergeRequest = Body(...)) -> dict:
    try:
        result = await KnowledgeMergeEngine.merge(request)
        return result.model_dump()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/rollback", response_model=KnowledgeResponse, dependencies=[Depends(verify_api_key)])
async def rollback_knowledge(request: KnowledgeRollbackRequest = Body(...)) -> dict:
    try:
        result = await RollbackEngine.rollback(request)
        return result.model_dump()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/history", response_model=KnowledgeHistoryResponse, dependencies=[Depends(verify_api_key)])
async def get_knowledge_history(record_id: str) -> dict:
    try:
        result = await KnowledgeHistoryEngine.get_history(record_id)
        return result.model_dump()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/statistics", response_model=KnowledgeStatsResponse, dependencies=[Depends(verify_api_key)])
async def get_knowledge_statistics(institute_id: str) -> dict:
    try:
        result = await KnowledgeStatisticsEngine.get_stats(institute_id)
        return result.model_dump()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
