#!/usr/bin/env bash
#
# Build the test app (BoreRecord Test, com.jaguarsllc.drillpro.staging) against
# staging. The Supabase URL and key must be passed in the environment; they
# override .env.local, and a production ref anywhere is refused.
#
#   VITE_SUPABASE_URL=https://<staging-ref>.supabase.co \
#   VITE_SUPABASE_PUBLISHABLE_KEY=<staging key> scripts/build-test-apk.sh
set -euo pipefail

PROD_REF=bfteveoeodbvjxjlpnwz
cd "$(dirname "$0")/.."

for v in VITE_SUPABASE_URL VITE_SUPABASE_PUBLISHABLE_KEY; do
  if [ -z "${!v:-}" ]; then echo "refused: $v is not set in the environment" >&2; exit 2; fi
  if printf '%s' "${!v}" | grep -qi "$PROD_REF"; then echo "refused: $v points at production" >&2; exit 2; fi
done

# The staging bundle must not be left for a later hand upload or prod build.
trap 'rm -rf dist' EXIT
npx vite build
if grep -rqi "$PROD_REF" dist/; then
  echo "refused: the web bundle in dist/ contains the production ref" >&2
  exit 1
fi
npx cap sync android
(cd android && ./gradlew assembleStagingRelease)

ls android/app/build/outputs/apk/staging/release/*.apk
