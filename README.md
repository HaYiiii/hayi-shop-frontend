# hayi-shop-frontend

Frontend monorepo HaYi Shop — pnpm workspaces + Turborepo (Decision H4).

Tài liệu chuẩn: `../../HaYi-Shop-Canonical-VI/` (đặc biệt `docs/architecture/SOURCE-STRUCTURE.md` §3).

## Yêu cầu

Node 24, pnpm 12.

## Lệnh thường dùng

```bash
pnpm install
pnpm generate:api      # sinh type từ ../hayi-shop-backend/api-spec (hoặc HAYI_API_SPEC_DIR)
pnpm build             # build tất cả app + package
pnpm typecheck
pnpm lint             # ESLint (flat config dùng chung trong packages/config/eslint)
pnpm test
pnpm dev               # customer-web :3000, backoffice-web :5173
```

## CI

Mỗi PR và mỗi push vào `main` chạy `.github/workflows/ci.yml`: cài dependency, sinh type API từ artifact `api-spec` của lần chạy CI xanh gần nhất trên `main` của backend, rồi typecheck, lint, test và build.

`main` có ruleset **"main: CI required"**: check *Typecheck, lint, test & build* (GitHub Actions) phải xanh thì mới merge được, không ai được bỏ qua. Nếu đổi tên job trong `ci.yml` thì phải sửa tên check trong ruleset (Settings → Rules → Rulesets), nếu không mọi PR sẽ chờ một check không bao giờ chạy. Nếu type sinh ra khác bản đã commit thì CI đỏ. Để sửa, sinh lại type từ đúng artifact đó rồi commit:

```bash
run=$(gh run list -R HaYiiii/hayi-shop-backend --workflow ci.yml --branch main --status success --limit 1 --json databaseId --jq '.[0].databaseId')
gh run download "$run" -R HaYiiii/hayi-shop-backend -n api-spec -D /tmp/hayi-api-spec
HAYI_API_SPEC_DIR=/tmp/hayi-api-spec pnpm generate:api
```

## Container images

Mỗi app có một `Dockerfile`, build từ thư mục gốc repo. Image chạy bằng user không phải root. Origin của backend là env lúc chạy, nên một image dùng được cho mọi môi trường (local, staging, production). `HAYI_API_ORIGIN` là bắt buộc, không có giá trị mặc định: thiếu nó thì container dừng ngay khi khởi động và báo lỗi.

| App | Image | Cổng | Env |
|---|---|---|---|
| customer-web | `ghcr.io/hayiiii/hayi-shop-customer-web` | 3000 | `HAYI_API_ORIGIN`: backend như server Next.js gọi tới (vd. `http://backend:8080`) |
| backoffice-web | `ghcr.io/hayiiii/hayi-shop-backoffice-web` | 8080 | `HAYI_API_ORIGIN`: backend như nginx gọi tới |

- **customer-web:** server standalone của Next.js. `src/proxy.ts` chuyển `/api/customer` và `/api/public` sang backend (Decision AU1), đọc `HAYI_API_ORIGIN` ở mỗi request. Server Components gọi `/api/public` thẳng tới đó. `server/forwarded-hop.cjs` (nạp bằng `--require` trong image và trong `pnpm start`) nối địa chỉ của hop trước vào `X-Forwarded-For` trước khi Next.js đọc request, đúng AU3 (FE #160).
- **backoffice-web:** nginx phục vụ SPA. `/api/*` đi tới backend trước fallback SPA, không cache, không buffer (SSE) và nối thêm `X-Forwarded-For` (AU3). Cấu hình nằm ở `apps/backoffice-web/nginx.conf.template`.

```bash
docker build -f apps/customer-web/Dockerfile -t hayi-shop-customer-web:local .
docker run --rm -p 3000:3000 -e HAYI_API_ORIGIN=http://host.docker.internal:8080 hayi-shop-customer-web:local

docker build -f apps/backoffice-web/Dockerfile -t hayi-shop-backoffice-web:local .
docker run --rm -p 8080:8080 -e HAYI_API_ORIGIN=http://host.docker.internal:8080 hayi-shop-backoffice-web:local
```

Job CI *Container images* build cả hai image ở mỗi PR rồi kiểm tra:
- màn theo dõi đơn nhận SSE qua `/api` trong container customer-web (`E2E_SERVER=docker`, cùng bài kiểm của FE #126);
- `apps/backoffice-web/scripts/image-smoke.mjs` kiểm container backoffice: cookie, `X-Forwarded-For`, fallback SPA, SSE, user không phải root.
- `apps/customer-web/scripts/image-smoke.mjs` kiểm container customer-web: method, body, cookie hai chiều, hop nối vào `X-Forwarded-For`, không phục vụ `/api/backoffice`, user không phải root.

Khi `main` xanh, job đẩy tag `:<sha>` và `:main` lên GHCR bằng `GITHUB_TOKEN`, không cần secret nào khác. Package GHCR mới tạo mặc định là private. Server staging cần quyền đọc package, hoặc chủ repo đổi package sang public (Settings của package trên GitHub).

## Cấu trúc

```text
apps/customer-web     Next.js (App Router), mobile-first
apps/backoffice-web   Vite + React, desktop/tablet; route theo file trong src/routes/ (TanStack Router)
packages/api-client   type sinh từ OpenAPI + openapi-fetch (cookie, CSRF, refresh-on-401, step-up, Idempotency-Key, Problem Details)
packages/ui           design system D2: theme Tailwind 4 (token) + component dùng chung (Button, Field, Dialog, Menu…; Radix + CVA)
packages/domain-utils format VND, giờ theo Branch
packages/config       tsconfig dùng chung
```

`realtime` (SSE client) chưa có; được thêm ở slice S6 Order Board (canonical `IMPLEMENTATION-PLAN.md` §2).

E2E Playwright của Backoffice nằm ở `apps/backoffice-web/e2e` (chạy với backend local, xem README trong đó).

Package chỉ commit mã nguồn (và `src/generated/` của `api-client`); build ra `dist/`.

Quy tắc: app chỉ import `packages/*`; không lưu token trong storage; tổng tiền luôn lấy từ server.
