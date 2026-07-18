# EduNexus - Enterprise AI Platform

EduNexus is an enterprise-grade AI knowledge platform designed for academic and institutional workflows. It features a decoupled, high-performance architecture utilizing a scalable React frontend, a resilient Node.js API Gateway, and a heavily optimized Python AI Backend.

## System Architecture
```
[ React Frontend ]
        │
[ Node.js API Gateway ] ── (JWT Auth & Role Isolation)
        │
[ Python AI Backend ]   ── (FastAPI, Motor, OpenRouter)
        │
[ MongoDB Cluster ]
```

## Core AI Features (Python Backend)
The AI ecosystem has been fully migrated to Python for maximum performance and isolation:

- **Intelligent Module Detection**: OCR and semantic analysis for parsing complex uploaded documents.
- **Enterprise Knowledge Learning Engine**: Dynamic tracking, merging, and versioning of form data into a structured knowledge base.
- **Smart AutoFill Engine**: Securely streams contextual user knowledge into empty forms to accelerate data entry.
- **AI Copilot & Recommendation Engine**: Non-destructive advisory tools identifying risks, missing requirements, and predictive actions for faculty and admins.

## Repository Structure
- `backend/`: Node.js API Gateway serving as the secure proxy and auth layer.
- `ai_backend/`: FastAPI Python engine handling all LLM interactions, OCR, and AI insights.
- `frontend/`: React single-page application.

## Quick Start
Please refer to individual directories for `package.json` and `requirements.txt` installations.

### Starting the Node.js Gateway
```bash
cd backend
npm install
npm start
```

### Starting the Python AI Engine
```bash
cd ai_backend
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```
