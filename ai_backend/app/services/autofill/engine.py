import time
import re
from typing import List, Dict, Any, Optional
from motor.motor_asyncio import AsyncIOMotorDatabase
from rapidfuzz import fuzz, process

from app.database.mongodb import get_db
from app.core.logger import logger
from app.schemas.autofill_schemas import (
    AutoFillRequest, AutoFillResponse, AutoFillModule, AutoFillForm,
    AutoFillSection, AutoFillField, AutoFillConflict
)

class SemanticMatchingEngine:
    @staticmethod
    def _normalize(text: str) -> str:
        if not text: return ""
        text = str(text).lower()
        return re.sub(r'[^a-z0-9]', '', text)

    @classmethod
    def match(cls, query: str, choices: List[str], threshold: int = 80) -> Optional[str]:
        if not query or not choices:
            return None
        
        norm_query = cls._normalize(query)
        norm_choices = {cls._normalize(c): c for c in choices}
        
        # Exact Normalized Match
        if norm_query in norm_choices:
            return norm_choices[norm_query]
            
        # RapidFuzz Semantic Match
        res = process.extractOne(query, choices, scorer=fuzz.WRatio)
        if res and res[1] >= threshold:
            return res[0]
            
        return None

class FieldMappingEngine:
    @staticmethod
    async def get_standard_key(db: AsyncIOMotorDatabase, field_name: str, field_label: str) -> str:
        cursor = db.fieldmappings.find({})
        mappings = await cursor.to_list(length=None)
        
        search_terms = [field_name, field_label]
        for term in search_terms:
            if not term: continue
            
            # Exact mapping match
            for m in mappings:
                if m.get("standardKey") == term:
                    return term
                if SemanticMatchingEngine._normalize(term) in [SemanticMatchingEngine._normalize(n) for n in m.get("originalNames", [])]:
                    return m.get("standardKey")
                    
            # Semantic mapping match
            choices = []
            key_map = {}
            for m in mappings:
                choices.append(m.get("standardKey"))
                key_map[m.get("standardKey")] = m.get("standardKey")
                for orig in m.get("originalNames", []):
                    choices.append(orig)
                    key_map[orig] = m.get("standardKey")
                    
            match = SemanticMatchingEngine.match(term, choices, threshold=85)
            if match:
                return key_map[match]
                
        # Fallback slug
        return SemanticMatchingEngine._normalize(field_name or field_label or "unknown")

class KnowledgeRetrievalEngine:
    @staticmethod
    async def fetch_candidates(db: AsyncIOMotorDatabase, req: AutoFillRequest, standard_key: str, field_name: str) -> List[Dict[str, Any]]:
        candidates = []
        
        # 1. Knowledge Base
        kb_records = await db.knowledgerecords.find({
            "userId": req.user_id,
            "instituteId": req.institute_id,
            "standardKey": standard_key,
            "status": "active"
        }).sort("updatedAt", -1).to_list(length=10)
        
        for r in kb_records:
            if r.get("value"):
                candidates.append({
                    "value": r["value"],
                    "source": "knowledge_base",
                    "timestamp": r.get("updatedAt", 0),
                    "confidence": 95 if r.get("fieldName") == field_name else 90
                })
                
        # 2. Assigned Modules (Completed Forms)
        forms = await db.assignedmodules.find({
            "userId": req.user_id,
            "instituteId": req.institute_id,
            "status": "submitted"
        }).sort("submittedAt", -1).to_list(length=10)
        
        for f in forms:
            form_data = f.get("formData", {})
            if field_name in form_data and form_data[field_name]:
                candidates.append({
                    "value": form_data[field_name],
                    "source": "completed_form",
                    "timestamp": f.get("submittedAt", 0),
                    "confidence": 85
                })
                
        # 3. Activity Records
        activities = await db.activityrecords.find({
            "userUUID": req.user_id,
            "instituteId": req.institute_id
        }).sort("updatedAt", -1).to_list(length=10)
        
        for a in activities:
            fields = a.get("formFields", {})
            if field_name in fields and fields[field_name]:
                candidates.append({
                    "value": fields[field_name],
                    "source": "previous_module",
                    "timestamp": a.get("updatedAt", 0),
                    "confidence": 80
                })
                
        return candidates

class SourceRankingEngine:
    @staticmethod
    def rank(candidates: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        # Sort by confidence descending, then by timestamp descending (most recent)
        return sorted(candidates, key=lambda x: (x.get("confidence", 0), x.get("timestamp", 0)), reverse=True)

class ConflictDetectionEngine:
    @staticmethod
    def detect(candidates: List[Dict[str, Any]]) -> Optional[AutoFillConflict]:
        if not candidates:
            return None
            
        high_conf_candidates = [c for c in candidates if c.get("confidence", 0) >= 80]
        unique_values = {}
        for c in high_conf_candidates:
            val = str(c.get("value", "")).strip().lower()
            if val not in unique_values:
                unique_values[val] = c
                
        if len(unique_values) > 1:
            vals = list(unique_values.values())
            primary = vals[0]
            secondary = vals[1]
            return AutoFillConflict(
                old_value=secondary["value"],
                new_value=primary["value"],
                source=primary["source"],
                confidence=primary["confidence"],
                recommendation="Review required due to conflicting high-confidence sources.",
                reason=f"Found '{secondary['value']}' in {secondary['source']} and '{primary['value']}' in {primary['source']}."
            )
        return None

class SmartAutoFillEngine:
    @classmethod
    async def process(cls, req: AutoFillRequest) -> AutoFillResponse:
        start_time = time.time()
        db = get_db()
        
        module = AutoFillModule(name=req.module_id)
        form = AutoFillForm(name="default_form")
        section = AutoFillSection(name="default_section")
        
        stats = {"total": len(req.fields), "filled": 0, "missing": 0, "conflicts": 0}
        
        for field_def in req.fields:
            name = field_def.get("name", "")
            label = field_def.get("label", name)
            
            std_key = await FieldMappingEngine.get_standard_key(db, name, label)
            candidates = await KnowledgeRetrievalEngine.fetch_candidates(db, req, std_key, name)
            
            ranked = SourceRankingEngine.rank(candidates)
            conflict = ConflictDetectionEngine.detect(ranked)
            
            field = AutoFillField(name=name)
            
            if ranked:
                best = ranked[0]
                field.suggested_value = best["value"]
                field.confidence = best["confidence"]
                field.data_source = best["source"]
                stats["filled"] += 1
            else:
                field.warnings.append("No historical data found for this field.")
                stats["missing"] += 1
                
            if conflict:
                field.conflict = conflict
                stats["conflicts"] += 1
                
            section.fields.append(field)
            
        form.sections.append(section)
        module.forms.append(form)
        
        processing_time = int((time.time() - start_time) * 1000)
        
        return AutoFillResponse(
            success=True,
            module=module,
            stats=stats,
            warnings=[],
            processing_time_ms=processing_time
        )
