from fastapi import APIRouter, UploadFile, File, Depends
from app.core.exceptions import AIException
from app.services.ai.openrouter import openrouter
from app.services.document_processing.factory import DocumentProcessingOrchestrator
from app.services.ai.prompt_builder import build_prompt
from app.core.config import settings
from app.schemas.responses import AnalyzeDocumentResponse
from app.core.security import verify_api_key
from app.core.logger import logging
from app.services.ai.local_extractor import local_extractor
import json
import base64

router = APIRouter()
logger = logging.getLogger("ai_backend.document")

def clean_json_response(text: str) -> str:
    """Strip markdown code fences from LLM JSON responses."""
    text = text.strip()
    if text.startswith("```json"):
        text = text[7:]
    elif text.startswith("```"):
        text = text[3:]
    
    if text.endswith("```"):
        text = text[:-3]
    return text.strip()

@router.post("/parse", dependencies=[Depends(verify_api_key)])
async def parse_document(document: UploadFile = File(...)) -> dict:
    """
    Production-ready document processing pipeline.
    Extracts text, metadata, and detected structure from a variety of file formats.
    """
    mime_type = document.content_type
    file_name = document.filename
    size = document.size or 0
    
    try:
        # Pass to the Orchestrator for full processing pipeline
        result = await DocumentProcessingOrchestrator.process(
            document.file, 
            file_name, 
            mime_type, 
            size
        )
        return result
    finally:
        document.file.close()

@router.post("/analyze", dependencies=[Depends(verify_api_key)])
async def analyze_document(document: UploadFile = File(...)) -> dict:
    """
    Full AI-powered document analysis pipeline:
    1. Validate file size
    2. Extract text via DocumentProcessingOrchestrator (real parsing, not mock)
    3. Build structured prompt via prompt_builder
    4. Send to OpenRouter (Gemini 2.5 Pro) for intelligent form extraction
    5. Return structured module definitions
    """
    # 1. File Size Validation
    if document.size and document.size > (settings.MAX_FILE_SIZE_MB * 1024 * 1024):
        raise AIException(f"File exceeds maximum upload size ({settings.MAX_FILE_SIZE_MB}MB).", status_code=413)

    mime_type = document.content_type
    file_name = document.filename
    file_bytes = await document.read()
    
    logger.info(f"Analyzing document: {file_name} ({mime_type}, {len(file_bytes)} bytes)")
    
    try:
        # 2. Extract text using the real document processing pipeline
        import io
        file_stream = io.BytesIO(file_bytes)
        
        extraction_result = await DocumentProcessingOrchestrator.process(
            file_stream, file_name, mime_type, len(file_bytes)
        )
        
        extracted_text = extraction_result.get("text", "")
        extraction_metadata = extraction_result.get("metadata", {})
        
        # Check if we need multimodal (images, scanned PDFs with no text)
        needs_multimodal = False
        attachments = []
        
        if not extracted_text or len(extracted_text.strip()) < 50:
            needs_multimodal = True
            extraction_metadata["needsMultimodal"] = True
            
            # Encode file for multimodal analysis
            file_b64 = base64.b64encode(file_bytes).decode("utf-8")
            
            if mime_type and mime_type.startswith("image/"):
                attachments.append({
                    "kind": "image",
                    "mimeType": mime_type,
                    "fileName": file_name,
                    "data": file_b64
                })
                extracted_text = f"[Image document: {file_name}] — Analyze all visible text, fields, tables, and layout in the attached image."
            elif mime_type == "application/pdf":
                attachments.append({
                    "kind": "pdf",
                    "mimeType": mime_type,
                    "fileName": file_name,
                    "data": file_b64
                })
                extracted_text = f"[Scanned PDF: {file_name}] — Analyze all visible text, fields, tables, and layout in the attached PDF."
            else:
                extracted_text = f"[Document: {file_name}] — Could not extract text. File type: {mime_type}. Create generic form fields."
        
        # Add format info to metadata
        extraction_metadata["format"] = mime_type
        extraction_metadata["fileName"] = file_name
        
        # 3. Attempt local extraction FIRST (Code First / Auto Mode)
        logger.info("Attempting local extraction (Code-First mode)...")
        local_result = local_extractor.extract(extracted_text)
        
        # Determine if local extraction was successful enough
        local_is_good = False
        if local_result.get("modules"):
            # Check if it found a real module heading, not just the generic fallback
            if local_result["modules"][0]["name"] != "Document Content" and len(local_result["modules"][0]["fields"]) > 1:
                local_is_good = True
        
        # If local extraction succeeded or we don't need multimodal, try returning it early?
        # Actually, let's use API ONLY if local didn't find much, OR if the user explicitly wants API.
        # Since user requested "pahli prayority api nahi code hai", we'll return local if it found anything useful.
        
        if local_is_good and not needs_multimodal:
            logger.info("Local extraction successful. Bypassing API.")
            return {
                "success": True,
                "bundleName": local_result.get("bundleName", file_name),
                "modules": local_result["modules"],
                "metadata": extraction_metadata,
                "extractedStructure": local_result.get("extractedStructure")
            }
            
        logger.info("Local extraction yielded generic results or multimodal needed. Attempting AI Provider API...")
        
        # 4. Build structured prompt using prompt_builder
        prompt_data = build_prompt(extracted_text, extraction_metadata)
        
        # 5. Call OpenRouter
        options = {
            "response_format": {"type": "json_object"},
            "temperature": 0.1,
            "maxTokens": settings.OPENAI_MAX_TOKENS,
        }
        if attachments:
            options["attachments"] = attachments
        
        logger.info(f"Sending to AI API for analysis (multimodal={needs_multimodal})...")
        try:
            response_text = await openrouter.chat_completion(
                prompt_data["systemPrompt"],
                prompt_data["userMessage"],
                options
            )
            
            clean_text = clean_json_response(response_text)
            result = json.loads(clean_text)
            
        except (AIException, json.JSONDecodeError) as e:
            logger.warning(f"AI API failed ({str(e)}). Falling back to generic local extraction.")
            # Fallback to local result if API fails (e.g. rate limit, 402, 429)
            return {
                "success": True,
                "bundleName": local_result.get("bundleName", file_name),
                "modules": local_result["modules"],
                "metadata": extraction_metadata,
                "extractedStructure": local_result.get("extractedStructure")
            }
            
        # Validate modules exist
        modules = result.get("modules", [])
        if not modules:
            logger.warning("AI returned no modules, generating fallback...")
            modules = [{
                "name": file_name.rsplit(".", 1)[0] if "." in file_name else file_name,
                "icon": "📄",
                "fields": [
                    {"name": "title", "label": "Title", "type": "text", "required": True},
                    {"name": "description", "label": "Description", "type": "textarea", "required": False},
                    {"name": "content", "label": "Content", "type": "richtext", "required": False},
                    {"name": "date", "label": "Date", "type": "date", "required": False},
                    {"name": "notes", "label": "Notes", "type": "textarea", "required": False},
                ]
            }]
        
        # Ensure every module has at least one field
        for mod in modules:
            if not mod.get("fields"):
                mod["fields"] = [
                    {"name": "content", "label": "Content", "type": "text", "required": True}
                ]
            
        return {
            "success": True,
            "bundleName": result.get("bundleName", file_name.rsplit(".", 1)[0] if "." in file_name else "Document"),
            "modules": modules,
            "metadata": extraction_metadata,
            "extractedStructure": result.get("extractedStructure")
        }
    except AIException:
        raise
    except Exception as e:
        logger.error(f"Document analysis failed: {str(e)}", exc_info=True)
        raise AIException(f"Document analysis failed: {str(e)}", status_code=500)
    finally:
        await document.close()
