# syntax=docker/dockerfile:1
# ─────────────────────────────────────────────────────────────────────────────
# EduNexus Backend — Production Docker Image
# Multi-stage build for minimal footprint
# ─────────────────────────────────────────────────────────────────────────────

# ── Stage 1: Dependency installation ─────────────────────────────────────────
FROM node:20-alpine AS deps

WORKDIR /app

# Install only production dependencies
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# ── Stage 2: Production image ─────────────────────────────────────────────────
FROM node:20-alpine AS production

ARG BUILD_SHA=unknown
ARG BUILD_VERSION=1.0.0

# Security: Run as non-root user
RUN addgroup -g 1001 -S edunexus && \
    adduser -S -u 1001 -G edunexus edunexus

WORKDIR /app

# Copy node_modules from deps stage
COPY --from=deps --chown=edunexus:edunexus /app/node_modules ./node_modules

# Copy application source
COPY --chown=edunexus:edunexus . .

# Create necessary directories with proper permissions
RUN mkdir -p uploads logs backups && \
    chown -R edunexus:edunexus uploads logs backups

# Build metadata labels
LABEL org.opencontainers.image.title="EduNexus Backend"
LABEL org.opencontainers.image.description="EduNexus academic intelligence platform — backend API"
LABEL org.opencontainers.image.version="${BUILD_VERSION}"
LABEL org.opencontainers.image.revision="${BUILD_SHA}"
LABEL org.opencontainers.image.vendor="EduNexus"

# Environment defaults (overridden at runtime)
ENV NODE_ENV=production \
    PORT=5000

# Switch to non-root user
USER edunexus

EXPOSE 5000

# Health check — polls liveness endpoint
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD node -e "require('http').get('http://localhost:5000/health', (r) => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"

CMD ["node", "server.js"]
