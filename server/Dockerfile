FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400
LABEL org.opencontainers.image.source="https://github.com/MJCopper/Praxiano" \
      org.opencontainers.image.description="Personal MIDI and MusicXML library and practice sync for Praxiano"
WORKDIR /app
RUN mkdir /data && chown node:node /data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY server.mts shared.ts musicXml.mjs ./
USER node
EXPOSE 8725
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8725/api/v2/health').then(r=>process.exit(r.ok?0:1))"
ENTRYPOINT ["node","--experimental-strip-types","server.mts"]
