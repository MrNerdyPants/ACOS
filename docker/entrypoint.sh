#!/bin/sh
# Container start-up for the ASL cricket app.
#  1. Puts the default brand logo in the assets volume if it isn't there (first run, empty volume).
#  2. Refuses to start the app without the role login: a server must never run with the
#     dashboard open to everyone. Create the passwords first:
#        docker compose run --rm app npm run setup
#     (Set ASL_ALLOW_NO_LOGIN=1 only for a test on your own machine.)
#  3. Runs the command: the app by default, or e.g. "npm run setup".
set -e
cd /app

LOGO=assets/asl-cricket/brand/Abacus-logo.png
if [ ! -f "$LOGO" ]; then
  mkdir -p "$(dirname "$LOGO")" && cp defaults/Abacus-logo.png "$LOGO" || true
fi

if [ "$1" = "node" ] && [ "$2" = "node_modules/nodecg/index.js" ] && [ "${ASL_ALLOW_NO_LOGIN:-0}" != "1" ]; then
  if ! node -e "const c = require('/app/cfg/nodecg.json'); process.exit(c.login && c.login.enabled ? 0 : 1)" 2>/dev/null; then
    cat >&2 <<'MSG'

  The ASL cricket app won't start without its sign-in passwords.
  Create them once (they are printed one time only), then start again:

      docker compose run --rm app npm run setup
      docker compose up -d

  See docs/DEPLOYMENT.md.

MSG
    exit 78
  fi
fi

exec "$@"
