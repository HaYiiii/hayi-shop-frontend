# Customer Web image (FE #151). Build from the repo root:
#   docker build -f apps/customer-web/Dockerfile -t hayi-shop-customer-web .
# Run: docker run -p 3000:3000 -e HAYI_API_ORIGIN=http://backend:8080 hayi-shop-customer-web
# HAYI_API_ORIGIN is read at run time (src/proxy.ts, Server Components), so one image serves every environment.

FROM node:24-alpine AS base
RUN corepack enable
WORKDIR /repo

# Only the workspaces customer-web needs; the lockfile part first, so `pnpm install` stays cached.
FROM base AS prune
COPY . .
RUN npx --yes turbo@2.11.7 prune @hayi/customer-web --docker

FROM base AS build
COPY --from=prune /repo/out/json/ .
RUN pnpm install --frozen-lockfile
COPY --from=prune /repo/out/full/ .
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm turbo run build --filter=@hayi/customer-web

FROM node:24-alpine AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
# The standalone server and its assets; `.next` stays writable for the data cache (Decision X1 revalidate).
COPY --from=build --chown=node:node /repo/apps/customer-web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/customer-web/.next/static ./apps/customer-web/.next/static
COPY --from=build --chown=node:node /repo/apps/customer-web/public ./apps/customer-web/public
# Appends this hop to X-Forwarded-For before Next.js reads the request (Decision AU3, FE #160).
COPY --from=build --chown=node:node /repo/apps/customer-web/server/forwarded-hop.cjs ./forwarded-hop.cjs
USER node
EXPOSE 3000
# Without HAYI_API_ORIGIN the proxy would fall back to localhost:8080, which is nothing in a container: stop instead.
CMD ["sh", "-c", ": \"${HAYI_API_ORIGIN:?HAYI_API_ORIGIN is not set: give the backend origin, e.g. -e HAYI_API_ORIGIN=http://backend:8080}\"; exec node --require ./forwarded-hop.cjs apps/customer-web/server.js"]
