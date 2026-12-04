# Cloud Runで動かすAPIのコンテナ
FROM node:22-slim AS build
WORKDIR /app
COPY package.json ./
RUN npm install --no-audit --no-fund
COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
RUN npx tsc -p tsconfig.json

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY --from=build /app/dist ./dist
COPY config ./config
# サンプルデータ。本番ではBigQueryから読むように差し替える
COPY data/sample ./data/sample
USER node
CMD ["node", "dist/src/server.js"]
