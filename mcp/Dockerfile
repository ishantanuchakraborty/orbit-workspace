# The remote MCP service — a small Node process in front of Orbit.
#
# Deployed as its own Coolify resource (e.g. mcp.aquilyn.in) rather than inside
# the Orbit container: it's internet-facing, holds a superuser credential, and
# restarting it should never take the app down with it.
FROM node:22-alpine

WORKDIR /app

# deps first so a code change doesn't reinstall the world
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY orbit-client.mjs tools.mjs remote.mjs ./

# don't run as root
USER node

ENV PORT=8080
EXPOSE 8080

# Coolify's health check has something to hit that doesn't need a token
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "remote.mjs"]
