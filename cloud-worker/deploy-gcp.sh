#!/usr/bin/env bash
set -euo pipefail

# Despliegue 1-comando del Worker 24/7 en Google Cloud Run
# Requisitos: gcloud auth login && gcloud config set project <TU_PROYECTO_GCP>
# Variables requeridas: CRON_SECRET

PROJECT_ID="${GCP_PROJECT_ID:-$(gcloud config get-value project)}"
REGION="${GCP_REGION:-us-central1}"
SERVICE_NAME="opengravity-cloud-worker"
MIN_INSTANCES="${MIN_INSTANCES:-0}" # Cambiar a 1 para instancia 24/7 sin cold start

if [[ -z "${CRON_SECRET:-}" ]]; then
  echo "Error: exportá CRON_SECRET antes de ejecutar este script."
  exit 1
fi

gcloud run deploy "$SERVICE_NAME" \
  --source . \
  --project "$PROJECT_ID" \
  --region "$REGION" \
  --allow-unauthenticated \
  --min-instances "$MIN_INSTANCES" \
  --max-instances 1 \
  --memory 256Mi \
  --set-env-vars "OPENGRAVITY_WEB_URL=https://opengravity-web-kohl.vercel.app,CRON_SECRET=${CRON_SECRET},WORKER_INTERVAL_MS=300000"
