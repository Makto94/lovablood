#!/usr/bin/env sh
# Deploys ONE exported stateless Lovablood app privately behind the Blood quota-proxy on Google Cloud Run.
#
# Notes:
# - <exported-app-dir> must be an exported Lovablood app directory containing a Dockerfile
#   (examples/* folders do not include a Dockerfile until exported).
# - This script sets up NO GCS bucket: only use it for apps without persistent data (or where data
#   resetting on container stop is acceptable).
#
# Usage:
#   ./deploy-gcp.sh <gcp-project> <region> <exported-app-dir> [app-slug]
#
# Example:
#   ./deploy-gcp.sh my-lovablood-project us-central1 ./my-exported-app notes-demo
set -eu

if [ "$#" -lt 3 ]; then
    echo "Usage: $0 <gcp-project> <region> <exported-app-dir> [app-slug]" >&2
    exit 1
fi

PROJECT="$1"
REGION="$2"
APP_DIR="$3"
SLUG="${4:-demo}"

if [ ! -f "$APP_DIR/Dockerfile" ]; then
    echo "FAIL: $APP_DIR/Dockerfile not found. Pass an exported Lovablood app folder (not an unexported examples/* folder)." >&2
    exit 1
fi

PROXY_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
APP_SVC="app-${SLUG}"
PROXY_SVC="proxy-${SLUG}"
APP_SA_NAME="sa-app-${SLUG}"
PROXY_SA_NAME="sa-proxy-${SLUG}"
APP_SA="${APP_SA_NAME}@${PROJECT}.iam.gserviceaccount.com"
PROXY_SA="${PROXY_SA_NAME}@${PROJECT}.iam.gserviceaccount.com"

MAX_REQ="${MAX_REQUESTS_PER_DAY:-10000}"
MAX_EGRESS="${MAX_EGRESS_BYTES_PER_DAY:-524288000}" # 500 MiB/day
MAX_BODY="${MAX_REQ_BODY_BYTES:-1048576}"           # 1 MiB (raise to 10000000 for 10 MB uploads)
MAX_RESP="${MAX_RESPONSE_BYTES:-4194304}"           # 4 MiB per response
RATE_MIN="${RATE_LIMIT_PER_IP_PER_MIN:-120}"

echo "==> 1. Enabling required GCP APIs in $PROJECT"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com iam.googleapis.com \
    --project="$PROJECT" --quiet

echo "==> 2. Ensuring dedicated zero-privilege service accounts exist"
if ! gcloud iam service-accounts describe "$APP_SA" --project="$PROJECT" >/dev/null 2>&1; then
    gcloud iam service-accounts create "$APP_SA_NAME" --display-name="Lovablood App ($SLUG)" --project="$PROJECT" --quiet
fi
if ! gcloud iam service-accounts describe "$PROXY_SA" --project="$PROJECT" >/dev/null 2>&1; then
    gcloud iam service-accounts create "$PROXY_SA_NAME" --display-name="Lovablood Quota Proxy ($SLUG)" --project="$PROJECT" --quiet
fi

echo "==> 3. Deploying PRIVATE Lovablood app ($APP_SVC) with hard Cloud Run caps"
# --no-allow-unauthenticated: Google's edge rejects direct public hits with 403 (0 cold starts, 0 CPU cost).
APP_URL=$(gcloud run deploy "$APP_SVC" \
    --source="$APP_DIR" \
    --project="$PROJECT" \
    --region="$REGION" \
    --no-allow-unauthenticated \
    --service-account="$APP_SA" \
    --min-instances=0 \
    --max-instances=1 \
    --cpu=1 \
    --memory=256Mi \
    --no-cpu-boost \
    --timeout=15 \
    --concurrency=20 \
    --cpu-throttling \
    --port=8080 \
    --labels="made-with=lovablood,role=private-app" \
    --format="value(status.url)" \
    --quiet)

echo "  Private app URL: $APP_URL"

echo "==> 4. Setting AUTHORITATIVE IAM policy on $APP_SVC (ONLY $PROXY_SA may invoke)"
# Authoritative set-iam-policy strips any stale allUsers / allAuthenticatedUsers / dev invoker bindings.
POLICY_FILE=$(mktemp)
trap 'rm -f "$POLICY_FILE"' EXIT
cat > "$POLICY_FILE" << EOF
{
  "bindings": [
    {
      "role": "roles/run.invoker",
      "members": [
        "serviceAccount:${PROXY_SA}"
      ]
    }
  ]
}
EOF
gcloud run services set-iam-policy "$APP_SVC" "$POLICY_FILE" \
    --project="$PROJECT" \
    --region="$REGION" \
    --quiet >/dev/null

echo "==> 5. Deploying Blood quota-proxy ($PROXY_SVC) in front of $APP_SVC"
PROXY_URL=$(gcloud run deploy "$PROXY_SVC" \
    --source="$PROXY_DIR" \
    --project="$PROJECT" \
    --region="$REGION" \
    --allow-unauthenticated \
    --service-account="$PROXY_SA" \
    --min-instances=0 \
    --max-instances=1 \
    --cpu=1 \
    --memory=512Mi \
    --no-cpu-boost \
    --timeout=30 \
    --concurrency=16 \
    --cpu-throttling \
    --port=8080 \
    --set-env-vars="UPSTREAM_URL=${APP_URL},UPSTREAM_AUDIENCE=${APP_URL},PROXY_AUTH_MODE=gcp-oidc,UPSTREAM_TIMEOUT_S=15,MAX_REQUESTS_PER_DAY=${MAX_REQ},MAX_EGRESS_BYTES_PER_DAY=${MAX_EGRESS},MAX_REQ_BODY_BYTES=${MAX_BODY},MAX_RESPONSE_BYTES=${MAX_RESP},RATE_LIMIT_PER_IP_PER_MIN=${RATE_MIN}" \
    --labels="made-with=lovablood,role=quota-proxy" \
    --format="value(status.url)" \
    --quiet)

echo ""
echo "==> 6. Verifying zero-bypass enforcement live"
DIRECT_CODE=$(curl -sS -o /dev/null -w "%{http_code}" "$APP_URL")
PROXY_CODE=$(curl -sS -o /dev/null -w "%{http_code}" "$PROXY_URL")
echo "  Direct hit to private app ($APP_URL): HTTP $DIRECT_CODE (expected 403)"
echo "  Public hit via quota-proxy ($PROXY_URL): HTTP $PROXY_CODE (expected 200)"
if [ "$DIRECT_CODE" != "403" ]; then
    echo "FAIL: Direct access to private app did not return 403!" >&2
    exit 1
fi
if [ "$PROXY_CODE" != "200" ]; then
    echo "FAIL: Proxied access did not return 200!" >&2
    exit 1
fi
echo ""
echo "Done! Public URL: $PROXY_URL"
echo "Per-run limits (reset when Cloud Run scales to zero): ${MAX_REQ} req, ${MAX_EGRESS} egress bytes, ${RATE_MIN} req/min/IP."
echo "Note: no GCS bucket was created (stateless apps only)."
