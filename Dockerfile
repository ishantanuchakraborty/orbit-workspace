# Orbit — single-container deploy: PocketBase serves the API AND the built
# frontend (pb_public has SPA index fallback). Runs on Coolify.
#
# ⚠ pb_data MUST be a persistent volume (mount /app/pb_data) — a redeploy
#   without it destroys the database and uploads.

# ---- frontend build ---------------------------------------------------------
FROM node:22-alpine AS frontend
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# ---- runtime ----------------------------------------------------------------
FROM alpine:3.20
ARG PB_VERSION=0.39.6

RUN apk add --no-cache ca-certificates unzip wget \
  && wget -q "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_amd64.zip" -O /tmp/pb.zip \
  && unzip /tmp/pb.zip -d /app \
  && rm /tmp/pb.zip \
  && apk del unzip wget

COPY pb_migrations /app/pb_migrations
COPY pb_hooks /app/pb_hooks
COPY --from=frontend /build/dist /app/pb_public

WORKDIR /app
EXPOSE 8080

# migrations in pb_migrations/ apply automatically on boot
CMD ["/app/pocketbase", "serve", "--http=0.0.0.0:8080"]
