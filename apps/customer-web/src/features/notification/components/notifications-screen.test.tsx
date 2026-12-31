import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CustomerProviders } from "../../../lib/customer-api";
import { me, signedOutAnswer } from "../../../test/customer-session";
import { FakeEventSource } from "../../../test/fake-event-source";
import type { NotificationTab } from "../api/notifications";
import type { Notification } from "../notification-view";
import { NotificationsScreen, internalPath } from "./notifications-screen";

describe("internalPath: a deep link opens only on this site (§14.7, #198 review)", () => {
  it("keeps a path on this site", () => {
    expect(internalPath("/orders/o-1?tab=x")).toBe("/orders/o-1?tab=x");
  });
  it("drops another site, however it is written", () => {
    expect(internalPath(null)).toBeNull();
    expect(internalPath("https://example.com/x")).toBeNull();
    expect(internalPath("//example.com/x")).toBeNull();
    expect(internalPath("/\\example.com/x")).toBeNull();
    expect(internalPath("/\t/example.com/x")).toBeNull();
  });
});

const notice = (notificationId: string, overrides: Partial<Notification> = {}): Notification => ({
  notificationId,
  type: "ORDER_READY",
  priorityClass: "ACTIVE_ORDER_CRITICAL",
  title: `Đơn HY261231${notificationId.toUpperCase()} đã sẵn sàng`,
  body: "Mời bạn đến quầy nhận đồ tại HaYi Lê Lợi.",
  deepLink: `/orders/o-${notificationId}`,
  state: "UNREAD",
  createdAt: "2026-12-31T08:41:00Z",
  ...overrides,
});

type Store = { items: Notification[]; next?: { cursor: string; items: Notification[] } };

/** The Notification Center over fetch; records POSTs and list queries. `gone` ids answer 404 NOTIFICATION_NOT_FOUND. */
function serve(store: Store, { signedIn = true, gone = [] as string[], failList = false } = {}) {
  const posts: string[] = [];
  const lists: URLSearchParams[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const url = new URL(input.url);
      const path = url.pathname.replace("/api/customer/v1", "");
      if (!signedIn) return signedOutAnswer(url) ?? Response.json({}, { status: 404 });
      if (path === "/auth/me") return Response.json(me);
      if (input.method === "POST") posts.push(path);
      if (path === "/notifications") {
        lists.push(url.searchParams);
        if (failList) return Response.json({ status: 503, code: "SERVICE_UNAVAILABLE" }, { status: 503 });
        if (url.searchParams.get("cursor") === store.next?.cursor) return Response.json({ items: store.next?.items, page: { nextCursor: null, limit: 20 } });
        const unreadOnly = url.searchParams.get("state") === "UNREAD";
        const items = store.items.filter((n) => n.state !== "ARCHIVED" && (!unreadOnly || n.state === "UNREAD"));
        return Response.json({ items, page: { nextCursor: store.next?.cursor ?? null, limit: 20 } });
      }
      if (path === "/notifications/unread-count") return Response.json({ count: store.items.filter((n) => n.state === "UNREAD").length });
      const one = path.match(/^\/notifications\/([^/]+)\/(read|archive)$/);
      if (one) {
        const [, id = "", action] = one;
        const found = store.items.find((n) => n.notificationId === id);
        if (!found || gone.includes(id)) {
          return Response.json({ status: 404, code: "NOTIFICATION_NOT_FOUND" }, { status: 404, headers: { "Content-Type": "application/problem+json" } });
        }
        if (action === "archive") found.state = "ARCHIVED";
        else if (found.state === "UNREAD") found.state = "READ";
        return Response.json(found);
      }
      if (path === "/notifications/read-all") {
        for (const n of store.items) if (n.state === "UNREAD") n.state = "READ";
        return new Response(null, { status: 204 });
      }
      return Response.json({ status: 404, code: "NOT_FOUND" }, { status: 404 });
    }),
  );
  return { posts, lists };
}

const renderCenter = (tab: NotificationTab = "unread") =>
  render(
    <CustomerProviders>
      <NotificationsScreen tab={tab} />
    </CustomerProviders>,
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-31T08:43:00Z"));
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Hộp thư thông báo (D3m screens 10b–10c, FE #173, API 15 §1)", () => {
  it("lists unread notifications, newest first, each opening its target", async () => {
    const { lists } = serve({
      items: [notice("a"), notice("b", { type: "ORDER_CONFIRMED", title: "Đơn HY261231B đã được xác nhận", body: "Tiệm đang chuẩn bị.", createdAt: "2026-12-31T08:12:00Z" })],
    });
    renderCenter();

    const list = await screen.findByRole("list", { name: "Thông báo chưa đọc" });
    const [top, second, ...rest] = within(list).getAllByRole("listitem");
    if (!top || !second) throw new Error("expected two notifications");
    expect(rest).toHaveLength(0);
    const first = within(top);
    expect(first.getByRole("link", { name: /Đơn HY261231A đã sẵn sàng/ })).toHaveAttribute("href", "/orders/o-a");
    expect(first.getByText("Chưa đọc:")).toBeInTheDocument();
    expect(first.getByText("Mời bạn đến quầy nhận đồ tại HaYi Lê Lợi.")).toBeInTheDocument();
    expect(first.getByText("2 phút trước")).toBeInTheDocument();
    expect(within(second).getByText("31 phút trước")).toBeInTheDocument();
    expect(lists[0]?.get("state")).toBe("UNREAD");
    expect(await screen.findByRole("link", { name: /^Chưa đọc\s*:\s*2$/ })).toHaveAttribute("aria-current", "page");
  });

  it("'Tất cả' asks for the default states and shows read ones without the unread mark", async () => {
    const { lists } = serve({ items: [notice("a", { state: "READ" })] });
    renderCenter("all");
    const item = within(await screen.findByRole("listitem"));
    expect(item.queryByText("Chưa đọc:")).not.toBeInTheDocument();
    expect(lists[0]?.has("state")).toBe(false);
    expect(screen.getByRole("link", { name: "Tất cả" })).toHaveAttribute("aria-current", "page");
  });

  it("opening a notification marks it read", async () => {
    const { posts } = serve({ items: [notice("a")] });
    renderCenter();
    const link = await screen.findByRole("link", { name: /Đơn HY261231A/ });
    // The page it opens checks access itself (§14.7); here only the read matters.
    link.addEventListener("click", (e) => e.preventDefault());
    await userEvent.click(link);
    await waitFor(() => expect(posts).toContain("/notifications/a/read"));
  });

  it("archives one notification and says so; it leaves the list", async () => {
    const { posts } = serve({ items: [notice("a"), notice("b")] });
    renderCenter();
    await userEvent.click(await screen.findByRole("button", { name: "Lưu trữ: Đơn HY261231A đã sẵn sàng" }));
    expect(await screen.findByText("Đã lưu trữ thông báo")).toBeInTheDocument();
    expect(screen.getByText("Tin này không hiện lại trong hộp thư.")).toBeInTheDocument();
    expect(posts).toContain("/notifications/a/archive");
    await waitFor(() => expect(screen.queryByRole("link", { name: /Đơn HY261231A/ })).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: /Đơn HY261231B/ })).toBeInTheDocument();
  });

  it("marks all read; the unread tab is then empty and offers the whole list", async () => {
    const { posts } = serve({ items: [notice("a"), notice("b")] });
    renderCenter();
    await userEvent.click(await screen.findByRole("button", { name: "Đánh dấu tất cả đã đọc" }));
    expect(posts).toContain("/notifications/read-all");
    expect(await screen.findByRole("heading", { name: "Bạn đã đọc hết thông báo" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Xem tất cả thông báo" })).toHaveAttribute("href", "/notifications?tab=all");
    expect(screen.getByRole("button", { name: "Đánh dấu tất cả đã đọc" })).toBeDisabled();
  });

  it("a notification that is gone (404) says so and reloads the list", async () => {
    const { lists } = serve({ items: [notice("a")] }, { gone: ["a"] });
    renderCenter();
    await userEvent.click(await screen.findByRole("button", { name: /^Lưu trữ:/ }));
    expect(await screen.findByText("Thông báo này không còn. Danh sách đã được tải lại.")).toBeInTheDocument();
    await waitFor(() => expect(lists.length).toBeGreaterThan(1));
  });

  it("reloads on notification.created", async () => {
    const store: Store = { items: [notice("a")] };
    serve(store);
    renderCenter();
    await screen.findByRole("link", { name: /Đơn HY261231A/ });
    store.items.unshift(notice("n", { title: "Đơn HY261231N đã được xác nhận", createdAt: "2026-12-31T08:42:50Z" }));
    act(() => {
      FakeEventSource.last?.open();
      FakeEventSource.last?.emit("notification.created", "e-1", { notificationId: "n", type: "ORDER_CONFIRMED" });
    });
    expect(await screen.findByRole("link", { name: /Đơn HY261231N/ })).toBeInTheDocument();
    expect(FakeEventSource.last?.url).toBe("/api/customer/v1/events");
  });

  it("shows older notifications a page at a time", async () => {
    serve({ items: [notice("a", { state: "READ" })], next: { cursor: "c2", items: [notice("z", { state: "READ", title: "Đơn HY261229Z đã bị huỷ" })] } });
    renderCenter("all");
    await userEvent.click(await screen.findByRole("button", { name: "Xem thông báo cũ hơn" }));
    expect(await screen.findByRole("link", { name: /Đơn HY261229Z/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Xem thông báo cũ hơn" })).not.toBeInTheDocument();
  });

  it("an empty 'Tất cả' says there is nothing yet", async () => {
    serve({ items: [] });
    renderCenter("all");
    expect(await screen.findByRole("heading", { name: "Chưa có thông báo nào" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Xem tất cả thông báo" })).not.toBeInTheDocument();
  });

  it("a failed load says so with a retry", async () => {
    serve({ items: [] }, { failList: true });
    renderCenter();
    expect(await screen.findByRole("alert")).toHaveTextContent("Không tải được thông báo. Kiểm tra kết nối rồi thử lại.");
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeInTheDocument();
  });

  it("signed out: asks to sign in and opens no stream", async () => {
    FakeEventSource.last = undefined;
    serve({ items: [] }, { signedIn: false });
    renderCenter();
    expect(await screen.findByRole("link", { name: "Đăng nhập" })).toHaveAttribute("href", "/login?next=%2Fnotifications");
    expect(FakeEventSource.last).toBeUndefined();
  });
});
