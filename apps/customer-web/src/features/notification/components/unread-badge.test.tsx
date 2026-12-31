import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CustomerProviders } from "../../../lib/customer-api";
import { me, signedOutAnswer } from "../../../test/customer-session";
import { FakeEventSource } from "../../../test/fake-event-source";
import { TabBar } from "../../shell/tab-bar";

/** Answers the badge with `counts` in turn (the last one repeats). */
function serve(counts: number[], signedIn = true) {
  let calls = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const url = new URL(input.url);
      if (!signedIn) return signedOutAnswer(url) ?? Response.json({}, { status: 404 });
      if (url.pathname === "/api/customer/v1/auth/me") return Response.json(me);
      if (url.pathname === "/api/customer/v1/notifications/unread-count") {
        const count = counts[Math.min(calls, counts.length - 1)];
        calls += 1;
        return Response.json({ count });
      }
      return Response.json({ status: 404, code: "NOT_FOUND" }, { status: 404 });
    }),
  );
}

const renderBar = (current: "orders" | "notifications" = "orders") =>
  render(
    <CustomerProviders>
      <TabBar current={current} menuHref="/" />
    </CustomerProviders>,
  );

beforeEach(() => {
  FakeEventSource.last = undefined;
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => vi.unstubAllGlobals());

describe("Thông báo tab with its badge (D3m screen 10b, FE #173)", () => {
  it("shows the unread count on the bell and says it to screen readers", async () => {
    serve([3]);
    renderBar();
    const link = await screen.findByRole("link", { name: "Thông báo, 3 chưa đọc" });
    expect(link).toHaveAttribute("href", "/notifications");
    expect(screen.getByText("3")).toHaveAttribute("aria-hidden", "true");
  });

  it("caps the badge at 9+", async () => {
    serve([12]);
    renderBar();
    expect(await screen.findByRole("link", { name: "Thông báo, 12 chưa đọc" })).toBeInTheDocument();
    expect(screen.getByText("9+")).toBeInTheDocument();
  });

  it("shows no badge at 0", async () => {
    serve([0]);
    renderBar();
    await vi.waitFor(() => expect(vi.mocked(fetch).mock.calls.length).toBeGreaterThan(1));
    expect(screen.getByRole("link", { name: "Thông báo" })).toBeInTheDocument();
  });

  it("goes up live on notification.created", async () => {
    serve([1, 2]);
    renderBar();
    await screen.findByRole("link", { name: "Thông báo, 1 chưa đọc" });
    act(() => {
      FakeEventSource.last?.open();
      FakeEventSource.last?.emit("notification.created", "e-1", { notificationId: "n-2", type: "ORDER_READY" });
    });
    expect(await screen.findByRole("link", { name: "Thông báo, 2 chưa đọc" })).toBeInTheDocument();
  });

  it("on the center itself, opens no second stream (the screen has one)", async () => {
    serve([1]);
    renderBar("notifications");
    expect(await screen.findByRole("link", { name: "Thông báo, 1 chưa đọc" })).toHaveAttribute("aria-current", "page");
    expect(FakeEventSource.last).toBeUndefined();
  });

  it("signed out: a plain tab, no count asked, no stream", async () => {
    serve([5], false);
    renderBar();
    await vi.waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled());
    expect(screen.getByRole("link", { name: "Thông báo" })).toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.some(([r]) => String((r as Request).url).includes("unread-count"))).toBe(false);
    expect(FakeEventSource.last).toBeUndefined();
  });
});
