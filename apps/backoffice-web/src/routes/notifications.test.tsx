import { createBackofficeClient } from "@hayi/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createMemoryHistory } from "@tanstack/react-router";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aBranch } from "../features/branch/test/render-admin";
import { createStepUpGate } from "../features/identity/api/step-up-gate";
import type { Notification } from "../features/notification/notification-view";
import { ApiProvider } from "../lib/api";
import { createAppRouter } from "../lib/router";
import type { Me } from "../lib/scope";
import { API_ORIGIN, fakeApi, json, noContent, problem } from "../test/fake-api";
import { FakeSource } from "../test/fake-source";

const cashier: Me = {
  userId: "u-cashier",
  email: null,
  displayName: "Trần Minh",
  mfaEnrolled: false,
  storeRoles: [],
  storePermissions: [],
  branches: [{ branchId: "b-q1", roles: ["CASHIER"], permissions: ["ORDER_VIEW", "PAYMENT_VIEW", "PAYMENT_VERIFY"] }],
};

const notice = (notificationId: string, overrides: Partial<Notification> = {}): Notification => ({
  notificationId,
  type: "PAYMENT_REVIEW_REMINDER",
  priorityClass: "FINANCIAL_CRITICAL",
  title: `Chuyển khoản của đơn HY261231${notificationId.toUpperCase()} chờ kiểm tra 10 phút`,
  body: "115.000 ₫ · khách báo đã chuyển lúc 14:31. Mở để xác minh.",
  deepLink: `/branches/b-q1/payments`,
  state: "UNREAD",
  createdAt: "2026-12-31T07:41:00Z",
  ...overrides,
});

/** The Notification Center over fetch, with the app frame's own endpoints. `gone` ids answer 404. */
function renderApp(path: string, store: Notification[], { gone = [] as string[], next = null as { cursor: string; items: Notification[] } | null } = {}) {
  const lists: URLSearchParams[] = [];
  const route = (pattern: RegExp, action: (n: Notification) => void) => (_: unknown, request: Request) => {
    const id = new URL(request.url).pathname.match(pattern)?.[1] ?? "";
    const found = store.find((n) => n.notificationId === id);
    if (!found || gone.includes(id)) return problem(404, "NOTIFICATION_NOT_FOUND");
    action(found);
    return json(found);
  };
  const handlers: Parameters<typeof fakeApi>[0] = {
    "GET /auth/me": () => json(cashier),
    "GET /branches": () => json({ items: [aBranch({ branchId: "b-q1", branchCode: "Q1-LELOI", name: "Quận 1 · Lê Lợi" })] }),
    "GET /notifications": (_, request) => {
      const query = new URL(request.url).searchParams;
      lists.push(query);
      if (next && query.get("cursor") === next.cursor) return json({ items: next.items, page: { nextCursor: null, limit: 20 } });
      const states = query.get("state")?.split(",") ?? ["UNREAD", "READ"];
      const items = store.filter((n) => states.includes(n.state)).slice(0, Number(query.get("limit") ?? 20));
      return json({ items, page: { nextCursor: next?.cursor ?? null, limit: 20 } });
    },
    "GET /notifications/unread-count": () => json({ count: store.filter((n) => n.state === "UNREAD").length }),
    "POST /notifications/read-all": () => {
      for (const n of store) if (n.state === "UNREAD") n.state = "READ";
      return noContent();
    },
  };
  for (const n of store) {
    handlers[`POST /notifications/${n.notificationId}/read`] = route(/notifications\/([^/]+)\/read$/, (f) => {
      if (f.state === "UNREAD") f.state = "READ";
    });
    handlers[`POST /notifications/${n.notificationId}/archive`] = route(/notifications\/([^/]+)\/archive$/, (f) => {
      f.state = "ARCHIVED";
    });
  }
  const api = fakeApi(handlers);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const client = createBackofficeClient({ baseUrl: API_ORIGIN });
  const router = createAppRouter({ queryClient, api: client, stepUpGate: createStepUpGate() }, createMemoryHistory({ initialEntries: [path] }));
  render(
    <QueryClientProvider client={queryClient}>
      <ApiProvider client={client}>
        <RouterProvider router={router} />
      </ApiProvider>
    </QueryClientProvider>,
  );
  return { api, router, lists, user: userEvent.setup() };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-31T08:43:00Z"));
  FakeSource.last = undefined;
  vi.stubGlobal("EventSource", FakeSource);
  localStorage.setItem("hayi.backoffice.lastBranchId", "b-q1");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const bell = (count?: number) => screen.findByRole("button", { name: count ? `Thông báo, ${count} chưa đọc` : "Thông báo" });

describe("Notification bell (D3m screen 48, FE #174)", () => {
  it("shows the unread count and goes up live on notification.created from the Branch stream", async () => {
    const store = [notice("a")];
    renderApp("/notifications", store);
    await bell(1);
    await waitFor(() => expect(FakeSource.last?.url).toMatch(/\/api\/backoffice\/v1\/branches\/b-q1\/events$/));
    store.unshift(notice("b", { createdAt: "2026-12-31T08:42:00Z" }));
    act(() => {
      FakeSource.last?.open();
      FakeSource.last?.emit("notification.created", "n-b", { notificationId: "b", type: "PAYMENT_REVIEW_REMINDER" });
    });
    expect(await bell(2)).toBeInTheDocument();
    // The center on screen follows too.
    expect(await screen.findByRole("link", { name: /HY261231B/ })).toBeInTheDocument();
  });

  it("opens a panel with the 5 newest; opening one marks it read and goes to its page", async () => {
    const store = ["a", "b", "c", "d", "e", "f"].map((id) => notice(id, { state: id === "a" ? "UNREAD" : "READ" }));
    const { api, router, user } = renderApp("/notifications?tab=archived", store);
    await user.click(await bell(1));
    const panel = await screen.findByRole("dialog", { name: "Thông báo" });
    const items = await within(panel).findAllByRole("link", { name: /Chuyển khoản/ });
    expect(items).toHaveLength(5);
    expect(within(panel).getByText("Chưa đọc:")).toBeInTheDocument();
    expect(within(panel).getByText("5 tin mới nhất")).toBeInTheDocument();
    await user.click(within(panel).getByRole("link", { name: /HY261231A/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/branches/b-q1/payments"));
    expect(api.calls.map((c) => c.route)).toContain("POST /notifications/a/read");
    expect(screen.queryByRole("dialog", { name: "Thông báo" })).not.toBeInTheDocument();
  });

  it("marks all read from the panel; the badge goes away", async () => {
    const { user } = renderApp("/notifications?tab=all", [notice("a"), notice("b")]);
    await user.click(await bell(2));
    const panel = await screen.findByRole("dialog", { name: "Thông báo" });
    await user.click(within(panel).getByRole("button", { name: "Đánh dấu tất cả đã đọc" }));
    await user.keyboard("{Escape}");
    expect(await bell()).toBeInTheDocument();
  });
});

describe("Thông báo center (D3m screen 49, FE #174, API 15 §1)", () => {
  it("is in the menu for every signed-in user and lists unread ones with type, time and actions", async () => {
    const { lists } = renderApp("/notifications", [
      notice("a"),
      notice("s", { type: "SOLD_OUT_DIGEST", title: "Tóm tắt hết hàng 09:00 · Quận 1 · Lê Lợi", body: "3 món đang hết.", createdAt: "2026-12-30T13:12:00Z" }),
    ]);
    const table = await screen.findByRole("table", { name: "Thông báo: Chưa đọc" });
    const [, first, second] = within(table).getAllByRole("row");
    if (!first || !second) throw new Error("expected two rows");
    expect(within(first).getByRole("cell", { name: "Nhắc duyệt" })).toBeInTheDocument();
    expect(within(first).getByText("14:41")).toBeInTheDocument();
    expect(within(second).getByRole("cell", { name: "Tóm tắt hết hàng" })).toBeInTheDocument();
    expect(within(second).getByText("Hôm qua · 20:12")).toBeInTheDocument();
    expect(lists.some((q) => q.get("state") === "UNREAD")).toBe(true);
    expect(within(screen.getByRole("navigation", { name: "Điều hướng chính" })).getByRole("link", { name: "Thông báo" })).toHaveAttribute("href", "/notifications");
    expect(await screen.findByRole("link", { name: /^Chưa đọc\s*:\s*2$/ })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Tất cả" })).not.toHaveAttribute("aria-current");
  });

  it("marks only the chosen tab current", async () => {
    renderApp("/notifications?tab=all", [notice("a")]);
    expect(await screen.findByRole("link", { name: "Tất cả" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: /^Chưa đọc/ })).not.toHaveAttribute("aria-current");
  });

  it("'Đã đọc' marks one read; it leaves the unread tab", async () => {
    const { api, user } = renderApp("/notifications", [notice("a"), notice("b")]);
    await user.click(await screen.findByRole("button", { name: /^Đã đọc: .*HY261231A/ }));
    await waitFor(() => expect(screen.queryByRole("link", { name: /HY261231A/ })).not.toBeInTheDocument());
    expect(api.calls.map((c) => c.route)).toContain("POST /notifications/a/read");
  });

  it("archives one and says so; the archived tab shows it without actions", async () => {
    const { user } = renderApp("/notifications?tab=all", [notice("a", { state: "READ" })]);
    await user.click(await screen.findByRole("button", { name: /^Lưu trữ: .*HY261231A/ }));
    expect(await screen.findByText("Đã lưu trữ thông báo")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Chưa có thông báo nào" })).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "Đã lưu trữ" }));
    const table = await screen.findByRole("table", { name: "Thông báo: Đã lưu trữ" });
    expect(within(table).getByRole("link", { name: /HY261231A/ })).toBeInTheDocument();
    expect(within(table).queryByRole("button")).not.toBeInTheDocument();
  });

  it("a notification that is gone (404) says so and reloads", async () => {
    const { lists, user } = renderApp("/notifications", [notice("a")], { gone: ["a"] });
    await user.click(await screen.findByRole("button", { name: /^Lưu trữ:/ }));
    expect(await screen.findByText("Thông báo này không còn. Danh sách đã được tải lại.")).toBeInTheDocument();
    await waitFor(() => expect(lists.filter((q) => q.get("state") === "UNREAD").length).toBeGreaterThan(1));
  });

  it("shows older ones a page at a time", async () => {
    const { user } = renderApp("/notifications?tab=all", [notice("a", { state: "READ" })], { next: { cursor: "c2", items: [notice("z", { state: "READ" })] } });
    await user.click(await screen.findByRole("button", { name: "Xem thêm" }));
    expect(await screen.findByRole("link", { name: /HY261231Z/ })).toBeInTheDocument();
  });

  it("polls while the Branch stream is down (#199 review)", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-31T08:43:00Z"));
    const { lists } = renderApp("/notifications", [notice("a")]);
    await screen.findByRole("table", { name: "Thông báo: Chưa đọc" });
    await waitFor(() => expect(FakeSource.last?.url).toMatch(/branches\/b-q1\/events$/));
    const before = lists.length;
    act(() => FakeSource.last?.fail());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    await waitFor(() => expect(lists.length).toBeGreaterThan(before));
  });

  it("an empty unread tab says all is read", async () => {
    renderApp("/notifications", [notice("a", { state: "READ" })]);
    expect(await screen.findByRole("heading", { name: "Bạn đã đọc hết thông báo" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Đánh dấu tất cả đã đọc" })).toBeDisabled();
  });
});
