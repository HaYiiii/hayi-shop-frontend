import { type NextRequest, NextResponse } from "next/server";

/**
 * Same-origin API (Decision AU1, API 01-security §2): the browser calls `/api/customer` and `/api/public` on this
 * origin and the Next.js server passes the request through unchanged (path, method, body, headers, `Set-Cookie`), so
 * the HttpOnly cookies and `hy_c_csrf` belong to this host. Never `/api/backoffice`.
 *
 * This is a proxy, not `rewrites()` in next.config: those are fixed at build time, and the container image must reach
 * whatever backend its environment names (FE #151). `HAYI_API_ORIGIN` is read on every request.
 *
 * X-Forwarded-For goes on as the request carries it; `server/forwarded-hop.cjs` (loaded by `next start` and the image)
 * has already appended this hop's peer (Decision AU3, FE #160), which this function cannot see.
 */
export function proxy(request: NextRequest) {
  const origin = process.env.HAYI_API_ORIGIN ?? "http://localhost:8080";
  const target = new URL(request.nextUrl.pathname + request.nextUrl.search, origin);
  return NextResponse.rewrite(target);
}

export const config = {
  matcher: ["/api/customer/:path*", "/api/public/:path*"],
};
