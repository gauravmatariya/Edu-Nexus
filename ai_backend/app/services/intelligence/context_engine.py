"""
InstitutionalContextEngine — Upgraded Phase 6
===============================================
Assembles rich, multi-dimensional institutional context for all AI reasoning.

Improvements over Phase 5:
  • Real accreditation readiness computed from DB (modules, records, documents)
  • current_view and document_category added for workspace-aware AI
  • Module completion computed from actual formData field population
  • Department-level context (recent submissions, pending count)
  • Per-module validation issue aggregation from AssignedModule history
"""

from typing import Dict, Any, Optional, List
from datetime import datetime, timezone

from app.db.connection import get_db
from app.schemas.intelligence_schemas import (
    InstitutionalContext,
    ModuleContext,
    AccreditationContext,
)

# ── NAAC Criteria → Module Category Mapping ──────────────────────────────────
# Maps NAAC 7-criteria to semantic module categories in the platform.
NAAC_CRITERIA_MAPPING: Dict[str, List[str]] = {
    "C1_Curricular_Aspects": [
        "curriculum", "syllabus", "course", "program", "academic_program",
    ],
    "C2_Teaching_Learning": [
        "teaching", "learning", "pedagogy", "mentoring", "student_feedback",
        "faculty_development", "fdp",
    ],
    "C3_Research_Innovation": [
        "research_grant", "publication", "patent", "consultancy",
        "conference", "innovation", "incubation",
    ],
    "C4_Infrastructure": [
        "infrastructure", "laboratory", "library", "facility", "equipment",
        "ict", "hostel",
    ],
    "C5_Student_Support": [
        "placement", "scholarship", "progression", "student_achievement",
        "extracurricular", "sports", "alumni",
    ],
    "C6_Governance": [
        "governance", "finance", "audit", "accreditation", "iqac",
        "policy", "administration",
    ],
    "C7_Institutional_Values": [
        "environment", "nss", "ncc", "community", "gender", "outreach",
        "social", "best_practice",
    ],
}

NIRF_CRITERIA_MAPPING: Dict[str, List[str]] = {
    "Teaching_Learning_Resources": ["faculty", "student_teacher", "phd", "teaching"],
    "Research_Professional_Practice": ["research_grant", "publication", "patent", "citation"],
    "Graduation_Outcomes": ["placement", "progression", "higher_studies", "entrepreneur"],
    "Outreach_Inclusivity": ["scholarship", "differently_abled", "rural", "women"],
    "Perception": ["reputation", "ranking", "employer_perception"],
}


class InstitutionalContextEngine:
    """Assembles multi-dimensional institutional context for AI reasoning."""

    @classmethod
    async def build_context(
        cls,
        user_id: str,
        institute_id: str,
        role: str,
        department: Optional[str] = None,
        module_id: Optional[str] = None,
        form_id: Optional[str] = None,
        section_id: Optional[str] = None,
        current_view: Optional[str] = None,
        document_category: Optional[str] = None,
    ) -> InstitutionalContext:

        db = get_db()

        # 1. Fetch Module Context if active
        workspace_state = None
        if module_id:
            workspace_state = await cls.get_module_context(
                db, user_id, institute_id, module_id, form_id, section_id
            )

        # 2. Fetch real Accreditation Context from DB
        accreditation_state = await cls.get_accreditation_context(db, institute_id)

        # 3. Fetch Recent History (last 5 user actions)
        recent_history: List[Dict[str, Any]] = []
        try:
            cursor = db.knowledgeaudits.find(
                {"userId": user_id, "instituteId": institute_id}
            ).sort("timestamp", -1).limit(5)
            async for doc in cursor:
                doc["_id"] = str(doc["_id"])
                if "recordId" in doc:
                    doc["recordId"] = str(doc["recordId"])
                recent_history.append(doc)
        except Exception:
            pass

        # 4. Department stats (submission count last 30 days)
        dept_stats: Dict[str, Any] = {}
        if department:
            try:
                from datetime import timedelta
                cutoff = datetime.now(timezone.utc) - timedelta(days=30)
                count = await db.assignedmodules.count_documents({
                    "instituteId": institute_id,
                    "department": department,
                    "createdAt": {"$gte": cutoff},
                })
                pending = await db.assignedmodules.count_documents({
                    "instituteId": institute_id,
                    "department": department,
                    "status": "in_progress",
                })
                dept_stats = {"submissions_30d": count, "pending": pending}
            except Exception:
                pass

        return InstitutionalContext(
            user_id=user_id,
            institute_id=institute_id,
            role=role,
            department=department,
            current_view=current_view,
            document_category=document_category,
            workspace_state=workspace_state,
            accreditation_state=accreditation_state,
            recent_history=recent_history,
            department_stats=dept_stats,
        )

    @classmethod
    async def get_module_context(
        cls,
        db,
        user_id: str,
        institute_id: str,
        module_id: str,
        form_id: Optional[str] = None,
        section_id: Optional[str] = None,
    ) -> ModuleContext:
        """Fetches module schema, completion %, submission history, validation issues."""
        assigned = await db.assignedmodules.find_one(
            {"userId": user_id, "instituteId": institute_id, "moduleId": module_id}
        )

        status = "unknown"
        completion_pct = 0.0
        validation_issues: List[str] = []

        if assigned:
            status = assigned.get("status", "in_progress")
            form_data = assigned.get("formData", {})
            if isinstance(form_data, dict):
                total_fields = len(form_data)
                filled_fields = sum(
                    1 for v in form_data.values()
                    if v is not None and str(v).strip() != ""
                )
                if total_fields > 0:
                    completion_pct = round(filled_fields / total_fields * 100, 1)

            # Collect validation issues from history
            # NOTE: validation_issues is typed List[Dict[str, Any]] — wrap strings in dicts
            history = assigned.get("history", [])
            for entry in history[-5:]:
                if entry.get("action") == "validation_failed":
                    issue = entry.get("reason", "")
                    if issue:
                        validation_issues.append({"message": issue})

        return ModuleContext(
            module_id=module_id,
            form_id=form_id,
            section_id=section_id,
            status=status,
            completion_percentage=completion_pct,
            validation_issues=validation_issues,
        )

    @classmethod
    async def get_accreditation_context(
        cls, db, institute_id: str
    ) -> AccreditationContext:
        """
        Computes real accreditation readiness from institutional data.

        Methodology:
          For each NAAC criterion, count modules whose category matches the
          criterion's keyword list. Readiness = weighted average across criteria.
        """
        try:
            # Fetch all modules for this institution
            cursor = db.modules.find(
                {"instituteId": institute_id, "status": {"$in": ["approved", "active"]}},
                {"category": 1, "subCategory": 1, "_id": 0}
            ).limit(500)
            modules = await cursor.to_list(length=500)

            # Count knowledge records as additional evidence
            record_count = await db.knowledgerecords.count_documents(
                {"instituteId": institute_id, "status": "active"}
            )

            # Compute NAAC criterion coverage
            criteria_scores: Dict[str, float] = {}
            module_categories = [
                (m.get("category", "") + " " + m.get("subCategory", "")).lower()
                for m in modules
            ]
            total_modules = max(len(modules), 1)

            for criterion, keywords in NAAC_CRITERIA_MAPPING.items():
                matched = sum(
                    1 for cat in module_categories
                    if any(kw in cat for kw in keywords)
                )
                # Score is % of criterion evidence relative to expected ~10 modules/criterion
                score = min(100.0, (matched / max(total_modules * 0.15, 1)) * 100)
                criteria_scores[criterion] = round(score, 1)

            naac_score = round(sum(criteria_scores.values()) / max(len(criteria_scores), 1), 1)

            # Simple NIRF proxy
            nirf_score = round(min(100.0, naac_score * 0.9 + (record_count / 50)), 1)

            # Identify weakest criteria
            missing_criteria = [
                c for c, s in criteria_scores.items() if s < 30.0
            ]

            return AccreditationContext(
                active_cycle="2026-2027",
                target_framework="NAAC",
                readiness_score=naac_score,
                nirf_score=nirf_score,
                criteria_scores=criteria_scores,
                missing_criteria=missing_criteria,
                total_evidence_records=record_count,
            )

        except Exception:
            # Graceful degradation
            return AccreditationContext(
                active_cycle="2026-2027",
                target_framework="NAAC",
                readiness_score=0.0,
            )
