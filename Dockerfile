FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
# The base image is rebuilt less often than Alpine publishes fixes, so take the patched packages at build time.
RUN apk upgrade --no-cache
# The app needs Node only. Remove package managers and their unused dependencies.
RUN rm -rf /usr/local/lib/node_modules /opt/yarn-* /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
LABEL org.opencontainers.image.source="https://github.com/afk-sapien/awaker" \
      org.opencontainers.image.licenses="MIT"
WORKDIR /app
COPY --chown=node:node package.json ./
COPY --chown=node:node dist ./dist
COPY --chown=node:node server ./server
COPY --chown=node:node LICENSE ./LICENSE
COPY --chown=node:node scripts/healthcheck.js scripts/http-request.js ./scripts/
RUN mkdir /app/data && chown node:node /app/data
USER node
ENV AWAKER_HOST=0.0.0.0 PORT=4173
EXPOSE 4173
VOLUME /app/data
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["node", "scripts/healthcheck.js"]
CMD ["node", "server/start.js"]
