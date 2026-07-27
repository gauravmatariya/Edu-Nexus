"""
analytics_engine.py — AI-powered institutional analytics engine.

Provides:
  - Trend analysis with narrative generation
  - Institutional health forecasting
  - Cross-department benchmarking
  - Executive insight generation
  - AI narrative for accreditation gaps
"""

import logging
import json
from typing import List, Dict, Any, Optional
from datetime import datetime, timezone

from app.db.connection import get_db
from app.services.ai.openrouter import OpenRouterProvider
from app.core.config import settings

logger = logging.getLogger("ai_backend.intelligence.analytics")

INSIGHT_PROMPT = """You are an institutional intelligence analyst for a higher education institution.
You have access to the following institutional performance data:

Institution: {institute_id}
Period: {period}

Key Metrics:
- Institutional Health Score: {health_score}/100
- Submission Rate: {submission_rate}%
- Data Quality Score: {data_quality}/100
- Knowledge Base Records: {kb_records}
- AI Success Rate: {ai_success_rate}%

Accreditation Readiness:
- NAAC: {naac_score}/100
- NIRF: {nirf_score}/100
- NBA: {nba_score}/100

Risk Flags:
{risk_flags}

Department Performance Summary:
{dept_summary}

Generate exactly 3 strategic insights for institutional leadership. Each insight must:
1. Identify a specific actionable finding
2. Explain the business impact
3. Recommend a concrete next step

Return valid JSON in this exact format:
{{
  "insights": [
    {{
      "title": "string",
      "category": "strength|risk|opportunity|warning",
      "impact": "high|medium|low",
      "finding": "string (1-2 sentences)",
      "recommendation": "string (1-2 sentences)",
      "confidence": 0-100
    }}
  ],
  "executiveSummary": "string (2-3 sentence overall summary)"
}}"""

FORECAST_PROMPT = """You are a data scientist analyzing institutional trends for a higher education system.

Historical data (last {months} months):
{trend_data}

Current metrics:
{current_metrics}

Based on these trends, provide a 3-month forward forecast. Consider:
- Submission rate trajectory
- Knowledge base growth pattern
- Data quality trends
- Seasonal academic calendar effects

Return valid JSON:
{{
  "forecasts": [
    {{
      "metric": "string",
      "currentValue": number,
      "forecastValue": number,
      "trend": "improving|declining|stable",
      "confidence": 0-100,
      "reasoning": "string"
    }}
  ],
  "overallOutlook": "positive|cautious|concerning",
  "keyRisks": ["string"],
  "recommendations": ["string"]
}}"""


class AnalyticsEngine:
    """AI-powered analytics engine for institutional intelligence."""

    def __init__(self):
        self.provider = OpenRouterProvider()

    async def generate_executive_insights(
        self,
        institute_id: str,
        metrics: Dict[str, Any],
        accreditation: Dict[str, Any],
        risk_flags: List[Dict[str, Any]],
        dept_breakdown: List[Dict[str, Any]],
    ) -> Dict[str, Any]:
        """Generates AI-powered executive insights from institutional data."""

        risk_str = "\n".join(
            [f"- [{r.get('severity','?').upper()}] {r.get('description','')}" for r in risk_flags[:5]]
        ) or "No critical risks detected."

        dept_str = "\n".join(
            [f"- {d.get('department','?')}: {d.get('submissionRate',0)}% submission rate"
             for d in dept_breakdown[:5]]
        ) or "No department data available."

        prompt = INSIGHT_PROMPT.format(
            institute_id=institute_id,
            period=datetime.now(timezone.utc).strftime("%B %Y"),
            health_score=metrics.get("institutionalHealthScore", 0),
            submission_rate=metrics.get("submissionRate", 0),
            data_quality=metrics.get("dataQualityScore", 0),
            kb_records=metrics.get("knowledgeRecords", 0),
            ai_success_rate=metrics.get("aiSuccessRate", 0),
            naac_score=accreditation.get("naac", {}).get("overallScore", 0),
            nirf_score=accreditation.get("nirf", {}).get("overallScore", 0),
            nba_score=accreditation.get("nba", {}).get("overallScore", 0),
            risk_flags=risk_str,
            dept_summary=dept_str,
        )

        try:
            response = await self.provider.chat_completion(
                system_prompt="You are an institutional analytics AI. Return only valid JSON.",
                user_message=prompt + "\n\nReturn only valid JSON, no additional text.",
            )
            parsed = json.loads(response)
            return parsed
        except Exception as e:
            logger.error(f"Executive insights generation failed: {e}")
            return {
                "insights": [],
                "executiveSummary": "Unable to generate insights at this time. Please check the data and try again."
            }

    async def generate_forecast(
        self,
        institute_id: str,
        trend_data: List[Dict[str, Any]],
        current_metrics: Dict[str, Any],
    ) -> Dict[str, Any]:
        """Generates 3-month institutional performance forecast."""

        if not trend_data:
            return {
                "forecasts": [],
                "overallOutlook": "cautious",
                "keyRisks": ["Insufficient historical data for forecasting"],
                "recommendations": ["Build more snapshot history by allowing the system to run for 2-3 months"]
            }

        prompt = FORECAST_PROMPT.format(
            months=len(trend_data),
            trend_data=json.dumps(trend_data, default=str),
            current_metrics=json.dumps(current_metrics, default=str),
        )

        try:
            response = await self.provider.chat_completion(
                system_prompt="You are a higher education data scientist. Return only valid JSON.",
                user_message=prompt + "\n\nReturn only valid JSON.",
            )
            return json.loads(response)
        except Exception as e:
            logger.error(f"Forecast generation failed: {e}")
            return {
                "forecasts": [],
                "overallOutlook": "cautious",
                "keyRisks": ["Forecast computation encountered an error"],
                "recommendations": []
            }

    async def generate_accreditation_narrative(
        self,
        framework: str,
        readiness_data: Dict[str, Any],
    ) -> str:
        """Generates an AI narrative explaining accreditation gaps and recommendations."""

        gaps = []
        criteria = readiness_data.get("criteria", readiness_data.get("parameters", []))
        for c in criteria:
            if c.get("status") != "compliant":
                missing = []
                for ki in c.get("keyIndicators", c.get("subParameters", [])):
                    missing.extend(ki.get("missing", []))
                if missing:
                    gaps.append(f"{c['name']} ({c.get('readinessScore',0)}%): Missing evidence for {', '.join(missing[:3])}")

        if not gaps:
            return f"Your institution shows strong {framework} compliance. Maintain documentation quality and focus on continuous improvement."

        gap_str = "\n".join(gaps[:5])
        prompt = f"""As an accreditation expert, provide a concise 2-paragraph narrative about this institution's {framework} readiness:

Overall Score: {readiness_data.get('overallScore', 0)}/100

Top Gaps:
{gap_str}

Paragraph 1: Explain the current readiness level and what the gaps mean practically.
Paragraph 2: Provide 3 specific, prioritized actions to improve the score.

Keep it professional, actionable, and under 150 words."""

        try:
            return await self.provider.chat_completion(
                system_prompt="You are an accreditation expert for Indian higher education.",
                user_message=prompt,
            )
        except Exception as e:
            logger.error(f"Accreditation narrative failed: {e}")
            return f"Unable to generate narrative. Overall {framework} readiness: {readiness_data.get('overallScore', 0)}%."
