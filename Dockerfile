# Cloud Run container for Last Licks API & WebSocket server (asia-northeast3)
FROM node:22-slim

WORKDIR /app

COPY server/package.json ./server/
RUN cd server && npm install --omit=dev --no-audit --no-fund

COPY js/ ./js/
COPY server/src/ ./server/src/

ENV NODE_ENV=production
ENV PORT=8080
ENV AUTH_MODE=firebase
ENV STORAGE_MODE=firestore
ENV SERVE_STATIC=0

EXPOSE 8080
CMD ["node", "server/src/index.js"]
