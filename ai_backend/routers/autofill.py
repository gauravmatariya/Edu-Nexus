from fastapi import APIRouter, HTTPException, Request
from services.autofill_service import analyze_fields, learn_values

router = APIRouter()

@router.post("/analyze")
async def analyze_autofill(req: Request):
    try:
        body = await req.json()
        
        user_id = body.get("userId")
        institute_id = body.get("instituteId")
        module_id = body.get("moduleId")
        fields = body.get("fields", [])
        
        if not user_id or not institute_id or not module_id or not fields:
            raise ValueError("Missing required fields")
            
        result = await analyze_fields({
            "userId": user_id,
            "instituteId": institute_id,
            "moduleId": module_id,
            "fields": fields
        })
        
        return {
            "success": True,
            **result
        }
    except Exception as e:
        print(f"[AutoFill Route] Analysis Error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/learn")
async def learn_autofill(req: Request):
    try:
        body = await req.json()
        
        user_id = body.get("userId")
        institute_id = body.get("instituteId")
        module_id = body.get("moduleId")
        entries = body.get("entries", [])
        
        if not user_id or not institute_id or not module_id or not entries:
            raise ValueError("Missing required fields")
            
        result = await learn_values({
            "userId": user_id,
            "instituteId": institute_id,
            "moduleId": module_id,
            "entries": entries
        })
        
        return result
    except Exception as e:
        print(f"[AutoFill Route] Learn Error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))
