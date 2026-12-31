# Playwright against staging (FE #152)

Workflow **E2E staging** (`.github/workflows/e2e-staging.yml`) runs by hand from the Actions tab (`workflow_dispatch`).
It opens the deployed staging webs in a real browser, with no mock, in one job and in this order:

1. **Customer** (`apps/customer-web/e2e/staging/order.staging.ts`):
   - a seeded Customer signs in with a password;
   - adds a seeded Product at a seeded Branch;
   - places a pay-at-store pickup Order;
   - the Order code is written to `E2E_ORDER_FILE`.
2. **Staff** (`apps/backoffice-web/e2e/staging/board.staging.ts`):
   - a seeded Branch staff member signs in;
   - finds that Order on the board ("Chờ xác nhận") and confirms it;
   - opens "Duyệt thanh toán".

The HTML report, with screenshots of any failure inside it, is uploaded as the artifact `e2e-staging-report` (kept
14 days), whether the run passes or fails.

**The artifact is public:** the repo is public, so anyone signed in to GitHub can download it. GitHub masks secrets in
logs only, not in artifacts. So the staging run keeps account values out of the report (`e2e/staging/setup.ts`):
- trace and video are off, because a trace keeps typed values, request bodies and cookies;
- account fields are filled with `fillSecret`, because the report titles a `fill()` step with its value;
- `signIn` clears those fields before checking the result, because a failure snapshot lists every field's value.

A failure screenshot after sign-in can still show the test Customer's name and phone (checkout, order screen), so use
accounts made only for this run. Keep these rules when you add a staging step. Account secrets are set only on the
steps that use them, never for `pnpm install`.

Each run places one real Order on staging. Cancel test Orders from the board if they get in the way.

## Settings

Put them on the GitHub environment **`staging`** of this repository (Settings → Environments). Never commit them:
the repo is public.

| Kind | Name | What |
|---|---|---|
| variable (or workflow input) | `STAGING_CUSTOMER_URL` | Customer web, `https://…` |
| variable (or workflow input) | `STAGING_BACKOFFICE_URL` | Backoffice, `https://…` |
| variable (or workflow input) | `STAGING_BRANCH_CODE` | Code of an `ACTIVE` seeded Branch, open with a free pickup slot when the run starts |
| variable (or workflow input) | `STAGING_PRODUCT_SLUG` | A Product sold at that Branch, with no required option choice |
| secret | `E2E_CUSTOMER_PHONE` / `E2E_CUSTOMER_PASSWORD` | Seeded Customer with a password (BE #198) |
| secret | `E2E_STAFF_LOGIN` / `E2E_STAFF_PASSWORD` | Seeded staff with a **BRANCH role only** (Manager or Staff) at that one Branch, allowed to see and confirm Orders and to see Payments; password already changed |

The first step fails with the list of missing names if any is empty.

## What does not run on staging, and why

| Suite | Why not |
|---|---|
| `customer-sign-up`, `customer-password` (recovery) | Need an OTP. On staging the code is only written to the backend log (`docs/staging.md` in the backend), which CI cannot read. A staging-only test hook would be a BE change. |
| `owner-sign-in` | Uses the bootstrap Owner and its temporary password on a fresh database; STORE roles must pass TOTP (Decision D4). It is for a local backend. |
| All other `*.spec.ts` | Mock the API (`page.route` or a local mock server). Against staging they would test the mock, not staging. They keep running in CI. |
| QR transfer and payment verification | Need a real transfer screenshot upload and a cashier decision. The staff run stops at opening the payment queue. |

## Run it locally against staging

```bash
E2E_CUSTOMER_URL=https://… E2E_BRANCH_CODE=… E2E_PRODUCT_SLUG=… E2E_CUSTOMER_PHONE=… E2E_CUSTOMER_PASSWORD=… \
  pnpm --filter @hayi/customer-web exec playwright test -c playwright.staging.config.ts
E2E_BACKOFFICE_URL=https://… E2E_STAFF_LOGIN=… E2E_STAFF_PASSWORD=… \
  pnpm --filter @hayi/backoffice-web exec playwright test -c playwright.staging.config.ts
```
