# Stage 1: Build React + Vite frontend
FROM node:22-alpine AS frontend-builder
WORKDIR /app

COPY supabase-config.json ./supabase-config.json
COPY supabase-schema.sql ./supabase-schema.sql
COPY video-editor-invoicing-dashboard/package.json ./video-editor-invoicing-dashboard/package.json

WORKDIR /app/video-editor-invoicing-dashboard
RUN npm install --no-audit --no-fund

COPY video-editor-invoicing-dashboard/ ./

ARG VITE_SUPABASE_URL=""
ARG VITE_SUPABASE_ANON_KEY=""
ARG VITE_SUPABASE_PUBLISHABLE_KEY=""
ARG VITE_BACKEND_URL=""
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL
ENV VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY
ENV VITE_SUPABASE_PUBLISHABLE_KEY=$VITE_SUPABASE_PUBLISHABLE_KEY
ENV VITE_BACKEND_URL=$VITE_BACKEND_URL

RUN npm run build

# Stage 2: Build TypeScript Express backend
FROM node:22-alpine AS backend-builder
WORKDIR /app/backend

COPY backend/package*.json ./
RUN npm ci

COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build

# Stage 3: Unified production runtime (API + static React frontend)
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV TZ=Asia/Kolkata

RUN apk add --no-cache tzdata \
  && cp /usr/share/zoneinfo/Asia/Kolkata /etc/localtime \
  && echo "Asia/Kolkata" > /etc/timezone

COPY backend/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=backend-builder --chown=node:node /app/backend/dist ./dist
COPY --from=frontend-builder --chown=node:node /app/video-editor-invoicing-dashboard/dist ./public
RUN chown -R node:node /app

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/health || exit 1

CMD ["node", "dist/server.js"]
