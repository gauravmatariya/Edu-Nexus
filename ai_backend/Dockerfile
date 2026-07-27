# syntax=docker/dockerfile:1
# ─────────────────────────────────────────────────────────────────────────────
# EduNexus AI Backend — Production Docker Image
# Python 3.11-slim with system deps for Tesseract, OpenCV, Poppler
# ─────────────────────────────────────────────────────────────────────────────

# ── Stage 1: System dependencies + Python packages ────────────────────────────
FROM python:3.11-slim AS builder

WORKDIR /app

# Install system dependencies for Tesseract, Poppler, OpenCV
RUN apt-get update && apt-get install -y --no-install-recommends \
    tesseract-ocr \
    tesseract-ocr-eng \
    poppler-utils \
    libgl1-mesa-glx \
    libglib2.0-0 \
    libsm6 \
    libxext6 \
    libxrender-dev \
    libgomp1 \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Install Python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir -r requirements.txt

# ── Stage 2: Production image ─────────────────────────────────────────────────
FROM python:3.11-slim AS production

ARG BUILD_SHA=unknown
ARG BUILD_VERSION=1.0.0

# Install runtime system libraries
RUN apt-get update && apt-get install -y --no-install-recommends \
    tesseract-ocr \
    tesseract-ocr-eng \
    poppler-utils \
    libgl1-mesa-glx \
    libglib2.0-0 \
    libsm6 \
    libxext6 \
    libgomp1 \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Security: Non-root user
RUN groupadd -g 1001 edunexus && \
    useradd -u 1001 -g edunexus -s /bin/bash -m edunexus

WORKDIR /app

# Copy installed packages from builder
COPY --from=builder /usr/local/lib/python3.11/site-packages /usr/local/lib/python3.11/site-packages
COPY --from=builder /usr/local/bin /usr/local/bin

# Copy application source
COPY --chown=edunexus:edunexus . .

# Create required directories
RUN mkdir -p logs temp_uploads chroma_data && \
    chown -R edunexus:edunexus logs temp_uploads chroma_data

# Image labels
LABEL org.opencontainers.image.title="EduNexus AI Backend"
LABEL org.opencontainers.image.description="EduNexus document intelligence and AI processing service"
LABEL org.opencontainers.image.version="${BUILD_VERSION}"
LABEL org.opencontainers.image.revision="${BUILD_SHA}"

# Environment defaults
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ENVIRONMENT=production \
    PORT=8000

USER edunexus

EXPOSE 8000

# Health check — polls FastAPI health endpoint
HEALTHCHECK --interval=30s --timeout=15s --start-period=60s --retries=3 \
  CMD curl -sf http://localhost:8000/health || exit 1

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "2"]
