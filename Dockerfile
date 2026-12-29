# syntax=docker/dockerfile:1
#
# The ASL cricket app (NodeCG + the asl-cricket bundle) as one container.
#
#   docker build -t asl-cricket .
#   docker compose up -d          see docker-compose.yml and docs/DEPLOYMENT.md
#
# Everything the app writes lives in volumes, so the image can be replaced on every deploy
# without losing scores, passwords, uploads or backups:
#   /app/cfg      cfg/nodecg.json: the role passwords (hashes) and the session secret;
#                 cfg/acos-accounts.json: who must choose a new password, and password history
#   /app/db       NodeCG's database: teams, matches, scores, designs, API key hashes
#   /app/assets   uploaded logos, photos, fonts
#   /app/backups  automatic backups
#   /app/logs     logs/nodecg.log

# ---- 1. Dependencies
FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# Install scripts stay off (as package.json's allowScripts asks); only the SQLite driver is set up.
# It normally downloads a ready-made binary; if none fits this Node version or CPU, the build
# tools are added and it's compiled instead. This stage is thrown away, so they never ship.
RUN npm ci --omit=dev --ignore-scripts \
 && (npm rebuild better-sqlite3 \
     || (apt-get update \
         && apt-get install -y --no-install-recommends python3 make g++ \
         && npm rebuild better-sqlite3)) \
 && npm cache clean --force

# ---- 2. The app
FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json ./
COPY extension ./extension
COPY shared ./shared
COPY dashboard ./dashboard
COPY graphics ./graphics
COPY screens ./screens
COPY team ./team
COPY scripts ./scripts
COPY assets/asl-cricket/brand/Abacus-logo.png ./defaults/Abacus-logo.png
COPY docker/entrypoint.sh /usr/local/bin/asl-entrypoint

RUN chmod 755 /usr/local/bin/asl-entrypoint \
 && mkdir -p cfg db assets/asl-cricket/brand backups logs \
 && cp defaults/Abacus-logo.png assets/asl-cricket/brand/ \
 && chown -R node:node cfg db assets backups logs

# Runs as the unprivileged "node" user (uid 1000).
USER node
EXPOSE 9090
VOLUME ["/app/cfg", "/app/db", "/app/assets", "/app/backups", "/app/logs"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:9090/asl-cricket/api/v1').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"

ENTRYPOINT ["asl-entrypoint"]
# NodeCG itself, started directly (its "nodecg start" wrapper insists on git, which the app doesn't need).
CMD ["node", "node_modules/nodecg/index.js"]
