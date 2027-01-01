#!/usr/bin/env sh
# Sets up a last-resort GCP Billing Budget alert (e.g. $250 of $300 promotional credits) + Pub/Sub topic.
#
# Important:
# - Uses `--credit-types-treatment=exclude-all-credits` so the budget tracks GROSS spend (promotional
#   credits count toward the threshold instead of appearing as $0.00!).
# - GCP Billing Budgets are alerts (lag 15-60 min). To make this an automatic hard project cutoff,
#   attach a Pub/Sub-triggered Cloud Run Function with `roles/billing.projectManager` that calls
#   `gcloud billing projects unlink <project>` when costAmount >= budgetAmount.
#
# Usage:
#   ./setup-budget-killswitch.sh <billing-account-id> <gcp-project> [budget-usd]
set -eu

if [ "$#" -lt 2 ]; then
    echo "Usage: $0 <billing-account-id> <gcp-project> [budget-usd]" >&2
    echo "Find your billing account ID with: gcloud billing accounts list" >&2
    exit 1
fi

BILLING_ACCOUNT="$1"
PROJECT="$2"
BUDGET_USD="${3:-250}"
TOPIC="lovablood-budget-alerts"
DISPLAY="Lovablood Credits Circuit Breaker (${PROJECT} ${BUDGET_USD} USD)"

gcloud services enable billingbudgets.googleapis.com pubsub.googleapis.com --project="$PROJECT" --quiet
if ! gcloud pubsub topics describe "$TOPIC" --project="$PROJECT" >/dev/null 2>&1; then
    gcloud pubsub topics create "$TOPIC" --project="$PROJECT" --quiet
fi

if gcloud billing budgets list --billing-account="$BILLING_ACCOUNT" --format="value(displayName)" | grep -Fxq "$DISPLAY"; then
    echo "Budget '$DISPLAY' already exists — skipping creation."
    exit 0
fi

gcloud billing budgets create \
    --billing-account="$BILLING_ACCOUNT" \
    --display-name="$DISPLAY" \
    --budget-amount="${BUDGET_USD}USD" \
    --credit-types-treatment=exclude-all-credits \
    --filter-projects="projects/${PROJECT}" \
    --threshold-rule=percent=0.5 \
    --threshold-rule=percent=0.8 \
    --threshold-rule=percent=1.0 \
    --notifications-rule-pubsub-topic="projects/${PROJECT}/topics/${TOPIC}"

echo "Created gross-spend $BUDGET_USD USD budget (exclude-all-credits) -> projects/$PROJECT/topics/$TOPIC."
echo "Next step for automatic cutoff: attach a Cloud Run Function subscriber to unlink billing at 100%."
