/**
 * Customer API answers for a signed-out visitor (API 01-security §5): `GET /auth/me` → 401, the refresh → 401.
 * `null` for any other path, so a test's own fetch mock can answer it.
 */
export function signedOutAnswer(url: URL): Response | null {
  if (!url.pathname.startsWith("/api/customer/")) return null;
  return Response.json({ status: 401, code: "AUTH_REQUIRED" }, { status: 401, headers: { "Content-Type": "application/problem+json" } });
}

/** A signed-in Customer for `GET /auth/me`. */
export const me = { userId: "u-1", customerId: "c-1", displayName: "Lan", phoneMasked: "+8490*****567" };
