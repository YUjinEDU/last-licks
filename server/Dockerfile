# Cloud Run container for Last Licks API & WebSocket server (asia-northeast3)
# Build from repository root:
#   docker build -f server/Dockerfile -t last-licks-server .
FROM node:22-alpine

WORKDIR /app

# Copy server manifest and install production deps (including firebase-admin)
COPY server/package.json ./server/
RUN cd server && npm install --omit=dev

# Copy shared pure game rules & server source
COPY js/ ./js/
COPY server/src/ ./server/src/

ENV NODE_ENV=production
ENV PORT=8080
ENV AUTH_MODE=firebase
ENV STORAGE_MODE=firestore

EXPOSE 8080
CMD ["node", "server/src/index.js"]
