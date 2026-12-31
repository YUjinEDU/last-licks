# Cloud Run container for Last Licks API & WebSocket server (asia-northeast3)
# Build from repository root:
#   docker build -f server/Dockerfile -t last-licks-server .
FROM node:22-slim

WORKDIR /app

COPY package.json ./
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev --no-audit --no-fund

# Copy shared pure game rules & server source
COPY js/ ./js/
COPY server/src/ ./server/src/

ENV NODE_ENV=production
ENV PORT=8080
ENV AUTH_MODE=firebase
ENV STORAGE_MODE=firestore
ENV SERVE_STATIC=0

USER node
EXPOSE 8080
CMD ["node", "server/src/index.js"]
