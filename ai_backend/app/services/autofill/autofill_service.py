from app.database.mongodb import get_db
from rapidfuzz import fuzz, process
from async_lru import alru_cache
from typing import Dict, Any, List, Optional
import time
import re

@alru_cache(maxsize=1, ttl=300)
async def get_fuzzy_mappings() -> Dict[str, Any]:
    """
    Fetch and cache standard mapping schemas from the database.
    
    Returns:
        Dict[str, Any]: A dictionary containing reverse lookups and mappings.
    """
    db = get_db()
    cursor = db.fieldmappings.find({})
    mappings = await cursor.to_list(length=None)

    reverse_lookup = {}
    standard_to_display = {}

    for m in mappings:
        std_key = m.get("standardKey")
        if not std_key: continue
        
        standard_to_display[std_key] = m.get("displayLabel", std_key)
        reverse_lookup[std_key] = std_key
        
        for orig in m.get("originalNames", []):
            reverse_lookup[orig.lower().strip()] = std_key

    return {
        "reverse_lookup": reverse_lookup,
        "standard_to_display": standard_to_display,
        "mappings": mappings
    }

async def compute_field_similarity(field_label: str, field_name: str) -> Dict[str, Any]:
    """
    Compute the semantic similarity of an input field against the standard dictionary.
    
    Args:
        field_label (str): The display label of the field.
        field_name (str): The programmatic name of the field.
        
    Returns:
        Dict[str, Any]: The best standardKey match, confidence score, and matchType.
    """
    cache = await get_fuzzy_mappings()
    reverse_lookup = cache["reverse_lookup"]

    norm_label = (field_label or "").lower().strip()
    norm_name = (field_name or "").lower().strip()

    if norm_label in reverse_lookup:
        return {"standardKey": reverse_lookup[norm_label], "confidence": 100, "matchType": "direct"}
    if norm_name in reverse_lookup:
        return {"standardKey": reverse_lookup[norm_name], "confidence": 95, "matchType": "name_match"}

    tokens = [t for t in re.split(r'[\s_\-/\\]+', norm_label) if t]
    if tokens:
        for orig, std_key in reverse_lookup.items():
            orig_tokens = [t for t in re.split(r'[\s_\-/\\]+', orig) if t]
            
            forward_match = all(any(t in ot or ot in t for ot in orig_tokens) for t in tokens)
            reverse_match = all(any(t in ot or ot in t for t in tokens) for ot in orig_tokens)
            
            if forward_match and reverse_match:
                return {"standardKey": std_key, "confidence": 90, "matchType": "token_match"}
            if forward_match or reverse_match:
                return {"standardKey": std_key, "confidence": 82, "matchType": "partial_token"}

    # Fallback rapidfuzz against all known names
    known_names = list(reverse_lookup.keys())
    if known_names:
        res_label = process.extractOne(norm_label, known_names, scorer=fuzz.WRatio)
        res_name = process.extractOne(norm_name, known_names, scorer=fuzz.WRatio)
        
        best = res_label if res_label and res_label[1] > (res_name[1] if res_name else 0) else res_name
        if best and best[1] > 80:
            return {"standardKey": reverse_lookup[best[0]], "confidence": int(best[1]), "matchType": "fuzzy_match"}

    slug = re.sub(r'[^a-z0-9]+', '_', (field_name or field_label or "unknown").lower())
    slug = re.sub(r'(^_|_$)', '', slug)[:60]
    return {"standardKey": slug, "confidence": 50, "matchType": "fallback"}


async def extract_from_knowledge_base(user_id: str, institute_id: str, standard_key: str):
    db = get_db()
    record = await db.knowledgerecords.find_one(
        {
            "userId": user_id,
            "instituteId": institute_id,
            "standardKey": standard_key,
            "status": "active",
            "value": {"$nin": ["", None, []]}
        },
        sort=[("updatedAt", -1)]
    )
    
    if record:
        return {
            "value": record["value"],
            "source": "knowledge_base",
            "confidence": 95,
            "recordId": str(record["_id"]),
            "timestamp": record.get("updatedAt")
        }
    return None

async def extract_from_assigned_modules(user_id: str, institute_id: str, field_name: str, field_label: str):
    db = get_db()
    pipeline = [
        {"$match": {"assignedTo": user_id, "instituteId": institute_id, "status": "submitted"}},
        {"$sort": {"updatedAt": -1}},
        {"$limit": 50}
    ]
    modules = await db.assignedmodules.aggregate(pipeline).to_list(length=None)
    
    for mod in modules:
        for f in mod.get("moduleFields", []):
            if (f.get("name") == field_name or f.get("label") == field_label) and f.get("value"):
                return {
                    "value": f["value"],
                    "source": "previous_form",
                    "confidence": 85,
                    "moduleId": str(mod["_id"])
                }
    return None

async def extract_from_user_profile(user_id: str, standard_key: str):
    db = get_db()
    user = await db.users.find_one({"userId": user_id})
    if not user:
        return None
        
    val = None
    if standard_key == "person_name": val = user.get("name") or user.get("username")
    elif standard_key == "person_email": val = user.get("email")
    elif standard_key == "person_department": val = user.get("department")
    elif standard_key == "person_role": val = user.get("role")
    
    if val:
        return {
            "value": val,
            "source": "user_profile",
            "confidence": 100
        }
    return None

async def search_best_value(user_id: str, institute_id: str, field: dict, mapping_info: dict):
    standard_key = mapping_info["standardKey"]
    
    # 1. Knowledge Base
    kb_res = await extract_from_knowledge_base(user_id, institute_id, standard_key)
    if kb_res: return kb_res
    
    # 2. User Profile
    profile_res = await extract_from_user_profile(user_id, standard_key)
    if profile_res: return profile_res
    
    # 3. Assigned Modules
    form_res = await extract_from_assigned_modules(user_id, institute_id, field.get("name"), field.get("label"))
    if form_res: return form_res
    
    return None

async def analyze_fields(user_id: str, institute_id: str, fields: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Analyze document fields and match them to known values in the knowledge base.
    
    Args:
        user_id (str): The ID of the user.
        institute_id (str): The ID of the institute.
        fields (List[Dict[str, Any]]): The raw extracted fields.
        
    Returns:
        Dict[str, Any]: Auto-filled fields and statistics.
    """
    results = []
    stats = {"total": len(fields), "filled": 0, "missing": 0, "conflicts": 0, "sources": {}}
    
    for f in fields:
        field_name = f.get("name", "")
        field_label = f.get("label", "")
        
        mapping = await compute_field_similarity(field_label, field_name)
        match = await search_best_value(user_id, institute_id, f, mapping)
        
        entry = {
            "fieldName": field_name,
            "originalLabel": field_label,
            "standardKey": mapping["standardKey"],
            "semanticConfidence": mapping["confidence"],
            "matchType": mapping["matchType"],
            "hasSuggestion": False,
            "suggestedValue": None,
            "source": None,
            "sourceConfidence": 0
        }
        
        if match:
            entry["hasSuggestion"] = True
            entry["suggestedValue"] = match["value"]
            entry["source"] = match["source"]
            entry["sourceConfidence"] = match["confidence"]
            stats["filled"] += 1
            stats["sources"][match["source"]] = stats["sources"].get(match["source"], 0) + 1
        else:
            stats["missing"] += 1
            
        results.append(entry)
        
    return {"fields": results, "stats": stats}

async def learn_values(user_id: str, institute_id: str, module_id: str, entries: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Ingest user-filled document data into the knowledge base.
    
    Args:
        user_id (str): The ID of the user.
        institute_id (str): The ID of the institute.
        module_id (str): The context module ID.
        entries (List[Dict[str, Any]]): Filled form data entries.
        
    Returns:
        Dict[str, Any]: The result of the learning operation.
    """
    db = get_db()
    learned = 0
    
    for e in entries:
        if not e.get("value"): continue
        
        mapping = await compute_field_similarity(e.get("label", ""), e.get("name", ""))
        standard_key = mapping["standardKey"]
        
        existing = await db.knowledgerecords.find_one({
            "userId": user_id,
            "instituteId": institute_id,
            "standardKey": standard_key,
            "status": "active"
        })
        
        if existing:
            if existing.get("value") != e["value"]:
                await db.knowledgerecords.update_one(
                    {"_id": existing["_id"]},
                    {"$set": {"value": e["value"], "version": existing.get("version", 1) + 1, "dataSource": "auto_fill", "updatedAt": time.time()}}
                )
                learned += 1
        else:
            new_record = {
                "instituteId": institute_id,
                "userId": user_id,
                "moduleId": module_id,
                "recordId": "learned_" + str(time.time()),
                "fieldName": e.get("name", ""),
                "fieldLabel": e.get("label", ""),
                "fieldType": e.get("type", "text"),
                "standardKey": standard_key,
                "value": e["value"],
                "version": 1,
                "status": "active",
                "confidence": 1.0,
                "dataSource": "auto_fill"
            }
            await db.knowledgerecords.insert_one(new_record)
            learned += 1
            
    return {"success": True, "learnedFields": learned}
