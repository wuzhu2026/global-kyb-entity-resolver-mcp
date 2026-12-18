FROM apify/actor-node:22 AS build
WORKDIR /usr/src/app
COPY --chown=myuser:myuser package*.json tsconfig.json ./
RUN rm -rf node_modules && npm ci --no-audit --no-fund --include=dev
COPY --chown=myuser:myuser src ./src
RUN npm run build

FROM apify/actor-node:22
WORKDIR /usr/src/app
COPY --chown=myuser:myuser package*.json ./
RUN rm -rf node_modules && npm ci --omit=dev --no-audit --no-fund
COPY --from=build --chown=myuser:myuser /usr/src/app/dist ./dist
COPY --chown=myuser:myuser .actor ./.actor
CMD ["node", "dist/src/main.js"]
