#!/usr/bin/env bash
# install-browser.sh <what playwright install gets, the browser last>: the browser, and the system's packages it needs.
# The packages come from Azure's copy of Ubuntu's, usually in half a minute. On 2026-12-31 it was so slow
# that ten minutes were not enough: after LIMIT seconds the rest comes from Ubuntu's own servers.
set -euo pipefail
LIMIT=${LIMIT:-180}
MIRRORS=${MIRRORS:-/etc/apt/apt-mirrors.txt}
browser=${*: -1}

# As root from here on: so the time limit stops apt too, and it does not keep its lock.
packages() {
  sudo env "PATH=$PATH" timeout --kill-after=10 "$1" npx playwright install-deps "$browser"
}

if ! packages "$LIMIT"; then
  echo "::warning::The packages did not arrive in $LIMIT s, now from Ubuntu's own servers"
  if grep -qs '^http.*//archive\.ubuntu\.com' "$MIRRORS"; then sudo sed -i '/azure/d' "$MIRRORS"; fi
  # Finishes what the time limit may have cut in half; without this apt refuses to go on.
  sudo dpkg --configure -a
  # What has arrived so far is kept, and not downloaded again.
  packages $((LIMIT * 2))
fi
npx playwright install "$@"
