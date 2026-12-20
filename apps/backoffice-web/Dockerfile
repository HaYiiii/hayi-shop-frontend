# Backoffice Web image (FE #151). Build from the repo root:
#   docker build -f apps/backoffice-web/Dockerfile -t hayi-shop-backoffice-web .
# Run: docker run -p 8080:8080 -e HAYI_API_ORIGIN=http://backend:8080 hayi-shop-backoffice-web
# The SPA calls `/api` on its own origin; nginx passes it to HAYI_API_ORIGIN, read when the container starts.

FROM node:24-alpine AS base
RUN corepack enable
WORKDIR /repo

FROM base AS prune
COPY . .
RUN npx --yes turbo@2.11.7 prune @hayi/backoffice-web --docker

FROM base AS build
COPY --from=prune /repo/out/json/ .
RUN pnpm install --frozen-lockfile
COPY --from=prune /repo/out/full/ .
RUN pnpm turbo run build --filter=@hayi/backoffice-web

# Runs as the unprivileged `nginx` user on :8080; templates in /etc/nginx/templates are filled from the env at start.
# HAYI_API_ORIGIN has no default: the container stops at start without it.
FROM nginxinc/nginx-unprivileged:1.29-alpine AS run
COPY --chmod=755 apps/backoffice-web/require-api-origin.sh /docker-entrypoint.d/05-require-api-origin.sh
COPY apps/backoffice-web/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /repo/apps/backoffice-web/dist /usr/share/nginx/html
EXPOSE 8080
