# Qwiddle: the site and its API in one small image. It has no npm dependencies.
#
#   docker build -t qwiddle .
#   docker run --rm -p 4173:4173 -v qwiddle-data:/data qwiddle
#
# Then open http://localhost:4173/hunt/. Browsers share location only over
# https or on localhost, so put a TLS proxy in front for real players.

FROM node:26-alpine AS build
WORKDIR /app
COPY package.json app.json worker.js ./
COPY lib lib
COPY public public
COPY scripts scripts
RUN node scripts/build.mjs

FROM node:26-alpine
LABEL org.opencontainers.image.title="Qwiddle" \
      org.opencontainers.image.description="Self-hostable treasure hunt website" \
      org.opencontainers.image.source="https://github.com/harsharahul/qwiddle" \
      org.opencontainers.image.licenses="AGPL-3.0-only"
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4173 DB_PATH=/data/qwiddle.db
WORKDIR /app
COPY package.json LICENSE THIRD-PARTY-NOTICES.md ./
COPY scripts/server.mjs scripts/local-db.mjs scripts/approve-admin.mjs scripts/
COPY --from=build /app/dist dist
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 4173
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD wget -qO- http://127.0.0.1:4173/hunt/api/health || exit 1
CMD ["node", "scripts/server.mjs"]
