FROM apify/actor-node:22 AS build
WORKDIR /usr/src/app
COPY --chown=myuser:myuser package*.json tsconfig.json ./
RUN npm ci --no-audit --no-fund --include=dev
COPY --chown=myuser:myuser src ./src
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM apify/actor-node:22
WORKDIR /usr/src/app
COPY --from=build --chown=myuser:myuser /usr/src/app/node_modules ./node_modules
COPY --from=build --chown=myuser:myuser /usr/src/app/dist ./dist
COPY --chown=myuser:myuser package.json ./
COPY --chown=myuser:myuser .actor ./.actor
CMD ["node", "dist/src/main.js"]
