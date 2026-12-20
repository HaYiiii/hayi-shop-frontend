import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { config, proxy } from "./proxy";

const rewriteOf = (url: string) => proxy(new NextRequest(url)).headers.get("x-middleware-rewrite");

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("same-origin API proxy (Decision AU1, API 01-security §2)", () => {
  it("runs on the Customer surface and the public API only, never /api/backoffice", () => {
    expect(config.matcher).toEqual(["/api/customer/:path*", "/api/public/:path*"]);
  });

  it("passes path and query unchanged to the backend named at run time (FE #151)", () => {
    vi.stubEnv("HAYI_API_ORIGIN", "http://backend:8080");
    expect(rewriteOf("https://hayi.test/api/customer/v1/orders?page=2")).toBe("http://backend:8080/api/customer/v1/orders?page=2");
    vi.stubEnv("HAYI_API_ORIGIN", "http://other:9000");
    expect(rewriteOf("https://hayi.test/api/public/v1/branches")).toBe("http://other:9000/api/public/v1/branches");
  });

  it("defaults to the local backend", () => {
    vi.stubEnv("HAYI_API_ORIGIN", undefined);
    expect(rewriteOf("http://localhost:3000/api/customer/v1/auth/me")).toBe("http://localhost:8080/api/customer/v1/auth/me");
  });
});
