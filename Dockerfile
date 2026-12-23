# The game server (server/). The game itself is a static site and is not in here.
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.json ./
COPY server ./server
COPY src ./src
RUN npm run server:build

# One file and Node. Everything it needs is bundled.
FROM node:22-slim
WORKDIR /app
COPY --from=build /app/dist-server/index.js ./index.mjs
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data NODE_NO_WARNINGS=1
EXPOSE 8080
CMD ["node", "index.mjs"]
