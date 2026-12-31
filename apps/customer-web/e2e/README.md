# Customer Web E2E (Playwright)

Runs the slice happy paths in a phone-sized browser against a **local backend** on `http://localhost:8080`.
Pages are Server Components: the Next.js server (started by Playwright) calls the API itself through
`HAYI_API_ORIGIN` (default `http://localhost:8080`).

## Backend: at least one ACTIVE Branch

`choose-branch.spec.ts` needs one `ACTIVE` Branch. The backoffice E2E creates and activates one, so on a fresh
backend (see `apps/backoffice-web/e2e/README.md` for how to start it) run, in order:

```bash
pnpm --filter @hayi/backoffice-web e2e   # creates + activates a Branch, sets its hours
pnpm --filter @hayi/customer-web e2e
```

Whether the Branch shows "Đang mở" and a pickup time depends on today's hours and pickup config; the test accepts
either state.

```bash
pnpm --filter @hayi/customer-web exec playwright install chromium   # once
```

Set `E2E_SCREENSHOTS=<dir>` to keep one screenshot per screen. Not in CI yet: CI has no backend to run against.

Against staging: `e2e/staging/*.staging.ts`, run by the manual workflow "E2E staging" (see `docs/e2e-staging.md`).

## Guest cart (FE #82, #83): mocked public API, no backend

The second test also mocks the Customer API (`page.route`): guest adds a product, signs in, the cart is merged.

`guest-cart.spec.ts` starts its own mock of the public API on `:8090`. The Next.js server must call it, so run
it alone with that origin (stop any dev server on :3000 first, it would be reused with the wrong origin):

```bash
HAYI_API_ORIGIN=http://localhost:8090 pnpm --filter @hayi/customer-web e2e guest-cart
```

Without that origin the spec is skipped.

## Sold out (FE #167): mocked public API, runs in CI

`sold-out.spec.ts` mocks the public API on `:8091`: badges on the menu, a sold-out size and option on the product
page, then the cart's issue copy when an option and then the whole product run out (Decision F).

```bash
HAYI_API_ORIGIN=http://localhost:8091 pnpm --filter @hayi/customer-web e2e sold-out
```

## Live order over SSE (FE #126): mocked Customer API, runs in CI

`order-live.spec.ts` starts its own mock of the Customer API on `:8091` (session, one order, the `/events` stream)
and the Next.js server rewrites `/api/customer` to it, so the stream crosses the same rewrite as in production. The
mock pushes `order.changed`; the screen must show the new status within 5 s (polling would take 20 s).

```bash
HAYI_API_ORIGIN=http://localhost:8091 pnpm --filter @hayi/customer-web e2e order-live
```

The mock sends the backend's stream headers (API 15 §4). Keep `Cache-Control: no-transform`: without it the Next.js
server gzips the proxied stream and the events never arrive.

CI runs it in the `E2E (mocked API)` job on a production build (`next build` + `next start`, FE #128), and in the
`Container images` job against the image (FE #151). The pass-through is `src/proxy.ts`, which reads
`HAYI_API_ORIGIN` at run time, so the build does not need the mock's origin:

```bash
pnpm --filter @hayi/customer-web build
HAYI_API_ORIGIN=http://localhost:8091 E2E_SERVER=start pnpm --filter @hayi/customer-web e2e order-live

docker build -f apps/customer-web/Dockerfile -t hayi-shop-customer-web:local .
HAYI_API_ORIGIN=http://localhost:8091 E2E_SERVER=docker pnpm --filter @hayi/customer-web e2e order-live
```

Without `E2E_SERVER` Playwright starts `next dev`. With `E2E_SERVER=docker` it runs `E2E_IMAGE` (default
`hayi-shop-customer-web:local`) and points it at the mock as `host.docker.internal`.
