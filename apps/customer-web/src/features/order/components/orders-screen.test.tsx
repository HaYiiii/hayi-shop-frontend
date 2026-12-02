import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CustomerProviders } from "../../../lib/customer-api";
import { me, signedOutAnswer } from "../../../test/customer-session";
import type { OrderFilter } from "../api/orders";
import type { OrderSummary } from "../order-view";
import { OrdersScreen } from "./orders-screen";

const summary = (orderId: string, overrides: Partial<OrderSummary> = {}): OrderSummary => ({
  orderId,
  orderCode: `HY2612${orderId.toUpperCase()}`,
  branchName: "Quận 1",
  status: "PENDING",
  requestedDate: "2026-12-02",
  slotStart: "15:00",
  grandTotal: 115000,
  itemCount: 2,
  paymentSettlementStatus: "UNPAID",
  ...overrides,
});

/** Pages of the history by cursor; records each request's query. */
function serve(pages: Record<string, { items: OrderSummary[]; next?: string }>, signedIn = true) {
  const queries: URLSearchParams[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const url = new URL(input.url);
      if (!signedIn) return signedOutAnswer(url) ?? Response.json({}, { status: 404 });
      if (url.pathname === "/api/customer/v1/auth/me") return Response.json(me);
      if (url.pathname === "/api/customer/v1/orders") {
        queries.push(url.searchParams);
        const page = pages[url.searchParams.get("cursor") ?? "first"] ?? { items: [] };
        return Response.json({ items: page.items, page: { nextCursor: page.next ?? null, limit: 20 } });
      }
      return Response.json({ status: 404, code: "NOT_FOUND" }, { status: 404 });
    }),
  );
  return queries;
}

const renderOrders = (filter: OrderFilter = "all") =>
  render(
    <CustomerProviders>
      <OrdersScreen filter={filter} />
    </CustomerProviders>,
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T03:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Đơn của tôi (D3h screen 9b, FE #94, API 04 §2)", () => {
  it("groups active orders above past ones, each linking to its order", async () => {
    serve({
      first: {
        items: [
          summary("a1"),
          summary("p1", { status: "COMPLETED", requestedDate: "2026-11-28", grandTotal: 65000, itemCount: 1 }),
          summary("c1", { status: "CANCELLED", requestedDate: "2026-11-27" }),
        ],
      },
    });
    renderOrders();

    const activeGroup = within(await screen.findByRole("region", { name: "Đang hoạt động" }));
    const link = activeGroup.getByRole("link", { name: /HY2612A1/ });
    expect(link).toHaveAttribute("href", "/orders/a1");
    expect(link).toHaveTextContent("Chờ xác nhận");
    expect(link).toHaveTextContent("Lấy 15:00 hôm nay · Quận 1 · 2 món");
    const pastGroup = within(screen.getByRole("region", { name: "Trước đây" }));
    expect(pastGroup.getByRole("link", { name: /HY2612P1/ })).toHaveTextContent("28/11 · Quận 1 · 1 món");
    expect(pastGroup.getByRole("link", { name: /HY2612C1/ })).toHaveTextContent("Đã huỷ");
    expect(screen.getByRole("link", { name: "Tất cả" })).toHaveAttribute("aria-current", "page");
  });

  it("loads more pages through the cursor", async () => {
    const queries = serve({ first: { items: [summary("a1")], next: "c-2" }, "c-2": { items: [summary("a2")] } });
    const user = userEvent.setup();
    renderOrders();

    await screen.findByRole("link", { name: /HY2612A1/ });
    await user.click(screen.getByRole("button", { name: "Xem thêm đơn" }));
    expect(await screen.findByRole("link", { name: /HY2612A2/ })).toBeInTheDocument();
    expect(queries.map((q) => q.get("cursor"))).toEqual([null, "c-2"]);
    expect(screen.queryByRole("button", { name: "Xem thêm đơn" })).not.toBeInTheDocument();
  });

  it("filters on the server, as one comma-separated status value", async () => {
    const queries = serve({ first: { items: [summary("a1")] } });
    renderOrders("active");
    await screen.findByRole("link", { name: /HY2612A1/ });
    expect(queries[0]?.getAll("status")).toEqual(["PENDING,CONFIRMED,PREPARING,READY,DELIVERING"]);
    expect(screen.getByRole("link", { name: "Đang hoạt động" })).toHaveAttribute("aria-current", "page");
  });

  it("shows the empty state, and asks a guest to sign in", async () => {
    serve({ first: { items: [] } });
    const { unmount } = renderOrders();
    expect(await screen.findByText("Bạn chưa có đơn nào")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Xem menu" })).toHaveAttribute("href", "/");
    unmount();

    serve({}, false);
    renderOrders("cancelled");
    expect(await screen.findByRole("link", { name: "Đăng nhập" })).toHaveAttribute("href", "/login?next=%2Forders%3Ffilter%3Dcancelled");
  });
});

describe("Đơn của tôi — the sign-in check fails", () => {
  it("says so with Thử lại instead of loading forever", async () => {
    let fail = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: Request) => {
        const url = new URL(input.url);
        if (url.pathname === "/api/customer/v1/auth/me") {
          if (fail) throw new TypeError("Failed to fetch");
          return Response.json(me);
        }
        if (url.pathname === "/api/customer/v1/orders") return Response.json({ items: [summary("a1")], page: { nextCursor: null, limit: 20 } });
        return Response.json({ status: 404, code: "NOT_FOUND" }, { status: 404 });
      }),
    );
    const user = userEvent.setup();
    renderOrders();
    expect(await screen.findByRole("alert")).toHaveTextContent("Chưa tải được đơn.");
    fail = false;
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByRole("link", { name: /HY2612A1/ })).toBeInTheDocument();
  });
});
