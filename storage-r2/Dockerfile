FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && mkdir -p /data && chown node:node /data
COPY adapter.mjs placement.mjs r2.mjs server.mjs ./
ENV PORT=8080 STORAGE_DB=/data/drive.sqlite
USER node
VOLUME ["/data"]
EXPOSE 8080
CMD ["node", "server.mjs"]
