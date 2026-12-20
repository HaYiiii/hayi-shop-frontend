#!/bin/sh
# Runs before nginx fills its templates (/docker-entrypoint.d, FE #151). Without HAYI_API_ORIGIN, `/api` would have
# no backend (or, with a localhost default, nginx itself): stop instead of starting a web that cannot work.
if [ -z "${HAYI_API_ORIGIN:-}" ]; then
  echo "HAYI_API_ORIGIN is not set: give the backend origin, e.g. -e HAYI_API_ORIGIN=http://backend:8080" >&2
  exit 1
fi
