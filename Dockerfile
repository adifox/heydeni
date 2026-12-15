FROM node:24-bookworm-slim
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --include=dev

COPY tsconfig.json ./
COPY src/lib ./src/lib
COPY scripts/import-cloud.ts ./scripts/import-cloud.ts

ENV NODE_ENV=production
ENV FIREBASE_MODE=import-worker
USER node
CMD ["node", "--conditions=react-server", "--import", "tsx", "scripts/import-cloud.ts"]
