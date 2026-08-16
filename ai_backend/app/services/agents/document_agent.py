"""
app/services/agents/document_agent.py — Document Inspection Agent (Foundation)

Inspects document metadata, identifies relevant sections.
Works with existing PDF/Excel parsing tools.

Step 6: Foundation — metadata inspection, section identification.
No autonomous document modification (Step 7+).
"""

from __future__ import annotations

import json
import logging
from typing import Any, Dict, List, Set

from app.services.agents.base_agent import BaseAgent
from app.services.agents.agent_context import AgentMessage, AgentOutput, TaskContext, AgentEventType
from app.services.ai.provider_registry import ModelCapability

logger = logging.getLogger("ai_backend.agents.document")


class DocumentAgent(BaseAgent):
    """
    Document Inspection Agent.
    
    Analyzes document structure and metadata.
    Identifies relevant sections and fields for extraction.
    
    Step 6: Read-only inspection foundation.
    """
    
    name = "DocumentAgent"
    version = "1.0"
    task_types = ["document", "document_analysis", "document_inspection"]
    required_model_capabilities = {
        ModelCapability.GENERAL_CHAT,
        ModelCapability.DOCUMENT_ANALYSIS,
    }
    preferred_complexity = "moderate"

    async def execute(self, message: AgentMessage, ctx: TaskContext) -> AgentOutput:
        ctx.budget.consume_step()
        ctx.emit(AgentEventType.AGENT_STARTED, self.name, {"purpose": message.purpose})
        
        input_data = message.input_data
        document_info = input_data.get("document_info") or input_data.get("document")
        document_text = input_data.get("document_text") or input_data.get("text") or ""
        document_type = input_data.get("document_type", "unknown")
        
        if not document_info and not document_text:
            return AgentOutput.failure(
                self.name, ctx.task_id,
                "No document provided. Expected 'document_info', 'document_text', or 'text' in input_data."
            )
        
        # 1. Structural inspection (no model needed)
        structural = self._inspect_structure(document_info, document_text, document_type)
        
        # 2. Section identification via model (if text is present and budget allows)
        section_analysis = {}
        if ctx.budget.can_model_call() and len(document_text) > 100:
            try:
                section_analysis = await self._identify_sections(document_text, input_data, ctx)
            except Exception as e:
                logger.warning(f"[DocumentAgent] Section analysis skipped: {e}")
        
        result_data = {
            **structural,
            "section_analysis": section_analysis,
        }
        
        findings = self._build_findings(structural, section_analysis)
        warnings = self._build_warnings(structural)
        
        ctx.cache_set(f"document_inspection:{message.purpose[:40]}", result_data)
        
        return AgentOutput.success_result(
            agent=self.name,
            task_id=ctx.task_id,
            summary=(
                f"Document inspection complete: {document_type} document, "
                f"{structural.get('page_count', '?')} pages, "
                f"{structural.get('word_count', '?')} words."
            ),
            data=result_data,
            findings=findings,
            warnings=warnings,
            confidence=0.8 if document_text else 0.5,
        )

    def _inspect_structure(
        self, document_info: Any, document_text: str, document_type: str
    ) -> Dict[str, Any]:
        """Structural metadata extraction without a model call."""
        result = {
            "document_type": document_type,
            "has_text": bool(document_text),
            "text_length": len(document_text),
            "word_count": len(document_text.split()) if document_text else 0,
        }
        
        if isinstance(document_info, dict):
            result.update({
                "page_count": document_info.get("pages") or document_info.get("page_count"),
                "file_name": document_info.get("file_name") or document_info.get("name"),
                "file_size_bytes": document_info.get("size") or document_info.get("file_size"),
                "format": document_info.get("format") or document_info.get("mime_type"),
                "sheets": document_info.get("sheets"),  # For Excel
                "metadata": document_info.get("metadata", {}),
            })
        
        # Auto-detect document type from text content
        if not document_type or document_type == "unknown":
            text_lower = document_text.lower()
            if any(k in text_lower for k in ("research", "abstract", "methodology", "conclusion")):
                result["detected_type"] = "research_paper"
            elif any(k in text_lower for k in ("faculty", "department", "designation")):
                result["detected_type"] = "faculty_form"
            elif any(k in text_lower for k in ("student", "enrollment", "roll no")):
                result["detected_type"] = "student_record"
            else:
                result["detected_type"] = "general"
        
        return result

    async def _identify_sections(
        self, document_text: str, input_data: Dict, ctx: TaskContext
    ) -> Dict:
        """Use model to identify document sections and their relevance."""
        task_context = input_data.get("purpose", "general analysis")
        text_preview = document_text[:3000]
        
        system = (
            "You are a document analyst. Identify the major sections of this document and "
            "assess which sections are most relevant for the task. "
            "Return JSON with: 'sections' (list of {name, content_preview, relevant_for_task}), "
            "'key_entities' (list of important names/terms), "
            "'summary' (one sentence)."
        )
        user = (
            f"Task context: {task_context}\n\n"
            f"Document text (preview):\n{text_preview}"
        )
        
        response = await self.call_model(system, user, ctx, force_structured=True)
        
        try:
            clean = response.strip()
            if "```" in clean:
                for part in clean.split("```"):
                    if "{" in part:
                        clean = part.lstrip("json").strip()
                        break
            return json.loads(clean)
        except Exception:
            return {"summary": "Section analysis could not be parsed", "sections": []}

    def _build_findings(self, structural: Dict, sections: Dict) -> List[str]:
        findings = [
            f"Document type: {structural.get('detected_type', structural.get('document_type', 'unknown'))}",
            f"Word count: {structural.get('word_count', 0)}",
        ]
        if structural.get("page_count"):
            findings.append(f"Pages: {structural['page_count']}")
        if structural.get("file_name"):
            findings.append(f"File: {structural['file_name']}")
        if sections.get("summary"):
            findings.append(f"Content summary: {sections['summary']}")
        if sections.get("sections"):
            relevant = [s for s in sections["sections"] if s.get("relevant_for_task")]
            findings.append(f"Relevant sections: {len(relevant)} identified")
        return findings

    def _build_warnings(self, structural: Dict) -> List[str]:
        warnings = []
        if not structural.get("has_text"):
            warnings.append("No document text available — inspection is metadata-only")
        if structural.get("word_count", 0) < 50:
            warnings.append("Document is very short — may be incomplete or empty")
        return warnings
