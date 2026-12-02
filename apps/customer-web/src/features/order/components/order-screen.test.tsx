import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CustomerProviders } from "../../../lib/customer-api";
import { me, signedOutAnswer } from "../../../test/customer-session";
import { anOrder } from "../test/order";
import { OrderScreen } from "./order-screen";

function serve(order: () => Response, signedIn = true) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const url = new URL(input.url);
      if (!signedIn) return signedOutAnswer(url) ?? Response.json({}, { status: 404 });
      if (url.pathname === "/api/customer/v1/auth/me") return Response.json(me);
      if (url.pathname === "/api/customer/v1/orders/o-1") return order();
      return Response.json({ status: 404, code: "NOT_FOUND" }, { status: 404 });
    }),
  );
}

const renderOrder = (placed = false) =>
  render(
    <CustomerProviders>
      <OrderScreen orderId="o-1" placed={placed} />
    </CustomerProviders>,
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T05:02:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Order screen, pay at store (D3h screen 7b, FE #93)", () => {
  it("shows the code, status, pickup time, amount to pay at the counter, progress and items", async () => {
    serve(() => Response.json(anOrder()));
    renderOrder(true);

    expect(await screen.findByRole("heading", { level: 1, name: "Đơn HY261202K7Q2M" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Đã đặt đơn. Tiệm sẽ xác nhận trong ít phút.");
    const pickup = within(screen.getByRole("region", { name: "Lấy lúc" }));
    expect(pickup.getByText("Chờ tiệm xác nhận")).toBeInTheDocument();
    expect(pickup.getByText("15:00 – 15:30")).toBeInTheDocument();
    expect(pickup.getByText("Hôm nay · Quận 1 · Lê Lợi")).toBeInTheDocument();
    const pay = within(screen.getByRole("region", { name: "Trả tại quầy" }));
    expect(pay.getByText(/^110\.000\s₫$/)).toBeInTheDocument();
    const steps = within(screen.getByRole("region", { name: "Tiến độ" })).getAllByRole("listitem");
    expect(steps.map((s) => s.textContent)).toEqual(["Đã đặt đơn (xong)12:01", "Tiệm đã xác nhận (đang tới)", "Đang pha", "Sẵn sàng lấy", "Đã nhận nước"]);
    expect(within(screen.getByRole("region", { name: "Món" })).getByText(/2 × Matcha latte đá/)).toHaveTextContent("2 × Matcha latte đá · M · 70%");
  });

  it("drops the 'just placed' note once the shop has confirmed", async () => {
    serve(() => Response.json(anOrder({ status: "CONFIRMED", timeline: [{ status: "PENDING", at: "2026-12-02T05:01:00Z" }, { status: "CONFIRMED", at: "2026-12-02T05:04:00Z" }] })));
    renderOrder(true);
    expect(await screen.findByText("Đã xác nhận")).toBeInTheDocument();
    expect(screen.queryByText("Đã đặt đơn. Tiệm sẽ xác nhận trong ít phút.")).not.toBeInTheDocument();
  });

  it("says when the order is not the customer's (404) and asks a guest to sign in", async () => {
    serve(() => Response.json({ status: 404, code: "ORDER_NOT_FOUND" }, { status: 404, headers: { "Content-Type": "application/problem+json" } }));
    const { unmount } = renderOrder();
    expect(await screen.findByRole("alert")).toHaveTextContent("Không tìm thấy đơn này trong tài khoản của bạn.");
    unmount();

    serve(() => Response.json({}), false);
    renderOrder();
    expect(await screen.findByRole("link", { name: "Đăng nhập" })).toHaveAttribute("href", "/login?next=%2Forders%2Fo-1");
  });
});
