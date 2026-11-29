#!/usr/bin/env bash
# Starticks deploy. Safe to re-run: each step is idempotent.
#
#   scripts/deploy.sh                 # uses deploy.config (starticks.com, eu-west-1)
#   scripts/deploy.sh --no-domain     # skip the domain: *.cloudfront.net URLs (useful before DNS moves)
#   scripts/deploy.sh --domain other.com   /   AWS_REGION=... scripts/deploy.sh   (overrides)
#
# With a domain the flow is:
#   1. Route 53 hosted zone  →  prints 4 nameservers to paste into Namecheap (Custom DNS)
#   2. waits for you: re-run once Namecheap shows the new nameservers (can take up to 48h, usually <1h)
#   3. TLS certificate (us-east-1, required by CloudFront), validated automatically via Route 53
#   4. app: DynamoDB, Lambda API, S3 + CloudFront sites, DNS records
set -euo pipefail
cd "$(dirname "$0")/.."

ENV_REGION="${AWS_REGION:-}"
# shellcheck disable=SC1091
[[ -f deploy.config ]] && source deploy.config
AWS_REGION="${ENV_REGION:-${AWS_REGION:-}}"
DOMAIN="${STARTICKS_DOMAIN:-}"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) DOMAIN="$(tr 'A-Z' 'a-z' <<<"$2")"; shift 2 ;;
    --no-domain) DOMAIN=""; shift ;;
    *) echo "Unknown option $1"; exit 1 ;;
  esac
done

: "${AWS_REGION:?Set AWS_REGION to the project selected Region (AWS Settings > View all projects > Overview > Additional Info > Region)}"
export AWS_REGION CDK_DEFAULT_REGION="$AWS_REGION"
export CDK_DEFAULT_ACCOUNT="$(aws sts get-caller-identity --query Account --output text)"
echo "▶ Account $CDK_DEFAULT_ACCOUNT · Region $AWS_REGION ${DOMAIN:+· Domain $DOMAIN}"

CDK="pnpm --filter @starticks/infra exec cdk"
out() { aws cloudformation describe-stacks --region "$1" --stack-name "$2" --query "Stacks[0].Outputs[?OutputKey=='$3'].OutputValue" --output text 2>/dev/null || true; }

build() {
  echo "▶ Building (customer=$1, organizer=$2)"
  pnpm --filter @starticks/api build
  # Admin lives next to the organizer host (organizer.X → admin.X); empty when deploying without a domain.
  local admin="${2/organizer./admin.}"
  VITE_ORGANIZER_URL="$2" VITE_ADMIN_URL="$admin" pnpm --filter @starticks/web build
  VITE_CUSTOMER_URL="$1" VITE_ADMIN_URL="$admin" pnpm --filter @starticks/organizer build
  VITE_CUSTOMER_URL="$1" VITE_ORGANIZER_URL="$2" pnpm --filter @starticks/admin build
}

echo "▶ Installing and testing"
pnpm install --frozen-lockfile
pnpm test

# CDK bootstrap in the project Region only (nothing is bootstrapped in us-east-1).
if ! aws cloudformation describe-stacks --stack-name CDKToolkit >/dev/null 2>&1; then
  if [[ -n "${GITHUB_ACTIONS:-}" ]]; then
    echo "::error::CDKToolkit stack not found in $AWS_REGION. Create it from infra/bootstrap/cdk-bootstrap.yaml (docs/DEPLOY.md)."
    exit 1
  fi
  echo "▶ Bootstrapping CDK in $AWS_REGION"
  $CDK bootstrap "aws://$CDK_DEFAULT_ACCOUNT/$AWS_REGION"
fi

# Notes for the GitHub Actions run page (no-op locally).
summary() { if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then printf '%s\n' "$@" >> "$GITHUB_STEP_SUMMARY"; fi; }

if [[ -z "$DOMAIN" ]]; then
  build "" ""
  $CDK deploy Starticks-App --require-approval never
  WEB="$(out "$AWS_REGION" Starticks-App CustomerUrl)"; ORG="$(out "$AWS_REGION" Starticks-App OrganizerUrl)"
  build "$WEB" "$ORG"   # second pass bakes the real cross-links into each app
  $CDK deploy Starticks-App --require-approval never
  echo; echo "✅ Customer app:  $WEB"; echo "✅ Organizer app: $ORG"
  exit 0
fi

# ---- 1. Hosted zone ----
build "https://$DOMAIN" "https://organizer.$DOMAIN"
$CDK deploy Starticks-Dns -c domain="$DOMAIN" --require-approval never
ZONE_ID="$(out "$AWS_REGION" Starticks-Dns HostedZoneId)"
NS="$(out "$AWS_REGION" Starticks-Dns NameServers)"

# ---- 2. Delegation check (public resolver, so we see what the internet sees) ----
want="$(tr ',' '\n' <<<"$NS" | sed 's/\.$//' | tr 'A-Z' 'a-z' | sort)"
have="$(curl -s "https://dns.google/resolve?name=$DOMAIN&type=NS" | grep -o '"data":"[^"]*"' | cut -d'"' -f4 | sed 's/\.$//' | tr 'A-Z' 'a-z' | sort || true)"
if [[ "$want" != "$have" ]]; then
  ns_list="$(printf '%s\n' "$want" | sed 's/^/     /')"
  seen_list="$(printf '%s\n' "${have:-(nothing yet)}" | sed 's/^/     /')"
  cat <<EOF

────────────────────────────────────────────────────────────────────
 ACTION NEEDED in Namecheap (one time):
   Domain List → $DOMAIN → Manage → Nameservers → choose "Custom DNS"
   and enter these four values exactly (then click the green ✓):

$ns_list

 Before switching: copy any records from Namecheap → Advanced DNS (MX/TXT
 for email, verification records) into the Route 53 zone, or they stop working.
 Then re-run this same command. Currently the internet sees:
$seen_list
────────────────────────────────────────────────────────────────────
EOF
  summary "## ⏸ Action needed in Namecheap" "" \
    "Domain List → **$DOMAIN** → Manage → Nameservers → **Custom DNS**. Enter these four, then save with the green ✓:" "" \
    '```' "$want" '```' "" \
    "Then re-run this workflow (Actions → Deploy → Run workflow). Propagation is usually under an hour."
  echo "::notice title=Namecheap::Set Custom DNS nameservers for $DOMAIN (see the run summary), then re-run this workflow."
  exit 0
fi
echo "▶ Nameservers point at Route 53 ✓"

# ---- 3. Certificate (us-east-1 is required by CloudFront) ----
# CDK generates the template; plain CloudFormation deploys it with the template inline (it's tiny), so
# nothing (no CDK bootstrap bucket, roles or Lambda) has to exist in us-east-1.
$CDK synth Starticks-Cert -c domain="$DOMAIN" -c hostedZoneId="$ZONE_ID" -q
aws cloudformation deploy --region us-east-1 --stack-name Starticks-Cert \
  --template-file infra/cdk.out/Starticks-Cert.template.json --tags project=starticks --no-fail-on-empty-changeset
CERT_ARN="$(out us-east-1 Starticks-Cert CertificateArn)"
[[ -n "$CERT_ARN" && "$CERT_ARN" != "None" ]] || { echo "::error::Certificate stack has no CertificateArn output"; exit 1; }

# ---- 4. App ----
$CDK deploy Starticks-App -c domain="$DOMAIN" -c hostedZoneId="$ZONE_ID" -c certificateArn="$CERT_ARN" --require-approval never
echo; echo "✅ Customer app:  https://$DOMAIN"; echo "✅ Organizer app: https://organizer.$DOMAIN"; echo "✅ Admin CMS:     https://admin.$DOMAIN"
summary "## ✅ Deployed" "" "- Customer app: https://$DOMAIN" "- Organizer app: https://organizer.$DOMAIN" "- Admin CMS: https://admin.$DOMAIN"
