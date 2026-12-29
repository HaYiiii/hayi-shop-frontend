import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { linkRenewal } from "./payment-review";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T05:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("linkRenewal (evidence links, Decision BH8)", () => {
  const link = (inMs: number) => ({ url: "https://storage.test/e.png", expiresAt: new Date(Date.now() + inMs).toISOString() });

  it("renews 30 s before a shown link runs out, never sooner than every second", () => {
    expect(linkRenewal({ data: link(300_000), status: "success" })).toBe(270_000);
    expect(linkRenewal({ data: link(10_000), status: "success" })).toBe(1_000);
  });

  it("after a failed renewal waits 30 s, not every second while the old link has run out (#168 review)", () => {
    expect(linkRenewal({ data: link(-60_000), status: "error" })).toBe(30_000);
  });

  it("asks nothing before the first link", () => {
    expect(linkRenewal({ status: "pending" })).toBe(false);
  });
});
