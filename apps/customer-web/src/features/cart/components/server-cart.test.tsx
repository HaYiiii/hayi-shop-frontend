import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShopProviders } from "../../../lib/public-query";
import { me } from "../../../test/customer-session";
import type { ServerCart, ServerCartItem } from "../api/server-cart";
import { type CartLine, cartKey } from "../local-cart";
import { CartButton } from "./cart-button";
import { CartScreen } from "./cart-screen";

const item = (cartItemId: string, overrides: Partial<ServerCartItem> = {}): ServerCartItem => ({
  cartItemId,
  productId: "p-hot",
  productName: "Matcha latte nóng",
  variantId: "v-m",
  variantName: "M",
  options: [{ optionItemId: "i-fresh", optionGroupName: "Sữa", optionItemName: "Sữa tươi", extraPrice: 0 }],
  note: null,
  quantity: 2,
  unitPrice: 55000,
  lineTotal: 110000,
  issues: [],
  ...overrides,
});

const cartOf = (items: ServerCartItem[], version = 1): ServerCart => ({
  cartId: "cart-1",
  branchId: "b-q1",
  version,
  items,
  couponCode: null,
  provisionalSubtotal: items.reduce((sum, i) => sum + (i.lineTotal ?? 0), 0),
  hasBlockingIssues: items.some((i) => i.issues.length > 0),
  updatedAt: "2026-12-01T02:00:00Z",
});

const guestLine = (ref: string, productName: string): CartLine => ({
  ref,
  productId: `p-${ref}`,
  productSlug: ref,
  variantId: "v-m",
  optionItemIds: [],
  note: null,
  quantity: 1,
  label: { productName, variantName: "M", options: [], imageUrl: null },
});

const storeGuest = (branchId: string, ...lines: CartLine[]) => localStorage.setItem(cartKey(branchId), JSON.stringify({ v: 1, lines }));

interface Call {
  method: string;
  path: string;
  body: unknown;
}

/** A signed-in Customer's API: `/auth/me`, the cart, `/carts`; `answer` handles the rest (merge, changes). */
function serveSignedIn(cart: () => ServerCart, answer: (call: Call) => Response | null | Promise<Response | null> = () => null) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const url = new URL(input.url);
      const path = url.pathname.replace("/api/customer/v1", "");
      const text = await input.text();
      const call = { method: input.method, path, body: text ? (JSON.parse(text) as unknown) : null };
      calls.push(call);
      const special = await answer(call);
      if (special) return special;
      if (path === "/auth/me") return Response.json(me);
      if (input.method === "GET" && path === "/branches/b-q1/cart") return Response.json(cart());
      if (path === "/carts") return Response.json({ items: [{ cartId: "cart-1", branchId: "b-q1", itemCount: 5, updatedAt: "2026-12-01T02:00:00Z" }] });
      return Response.json({ status: 404, code: "NOT_FOUND" }, { status: 404 });
    }),
  );
  return calls;
}

const renderCart = (withButton = false) =>
  render(
    <ShopProviders>
      <CartScreen branchId="b-q1" branchCode="Q1-LELOI" branchName="Quận 1 · Lê Lợi" />
      {withButton ? <CartButton branchId="b-q1" branchCode="Q1-LELOI" /> : null}
    </ShopProviders>,
  );

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("Cart screen, signed in (API 03 §1)", () => {
  it("shows the account's cart with the server's prices and issues; never asks resolve", async () => {
    const calls = serveSignedIn(() =>
      cartOf([item("ci-1"), item("ci-2", { productName: "Oat latte", lineTotal: 60000, quantity: 1, issues: [{ code: "VARIANT_SOLD_OUT", severity: "BLOCKING" }] })]),
    );
    renderCart();

    const hot = within(await screen.findByRole("article", { name: "Matcha latte nóng" }));
    expect(hot.getByText("M · Sữa tươi")).toBeInTheDocument();
    expect(hot.getByText(/^110\.000\s₫$/)).toBeInTheDocument();
    const oat = within(screen.getByRole("article", { name: "Oat latte" }));
    expect(oat.getByText("Size M đang tạm hết. Bạn sửa món hoặc xoá món này.")).toBeInTheDocument();
    expect(oat.getByRole("link", { name: "Sửa món" })).toHaveAttribute("href", "/b/Q1-LELOI/p/p-hot?edit=ci-2");
    expect(within(screen.getByRole("region", { name: "Tạm tính" })).getByText(/^170\.000\s₫$/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tiếp tục đặt đơn" })).toBeDisabled();
    expect(calls.some((c) => c.path.includes("resolve"))).toBe(false);
  });

  it("a product sold out as a whole offers only Xoá, and the bar asks to remove it (FE #167)", async () => {
    serveSignedIn(() => cartOf([item("ci-1", { productName: "Oat latte", issues: [{ code: "PRODUCT_SOLD_OUT", severity: "BLOCKING" }] })]));
    renderCart();

    const oat = within(await screen.findByRole("article", { name: "Oat latte" }));
    expect(await oat.findByText("Món này đang tạm hết. Bạn xoá món này để tiếp tục đặt đơn.")).toBeInTheDocument();
    expect(oat.queryByRole("link", { name: "Sửa món" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tiếp tục đặt đơn" })).toBeDisabled();
    expect(screen.getByText("Xoá 1 món chưa đặt được để tiếp tục.")).toBeInTheDocument();
  });

  it("changes the quantity and removes items on the server", async () => {
    let cart = cartOf([item("ci-1"), item("ci-2", { productName: "Oat latte", quantity: 1, lineTotal: 60000 })]);
    const calls = serveSignedIn(
      () => cart,
      ({ method, path }) => {
        if (method === "PATCH" && path === "/branches/b-q1/cart/items/ci-1") {
          cart = cartOf([item("ci-1", { quantity: 3, lineTotal: 165000 }), cart.items[1] as ServerCartItem], 2);
          return Response.json({ cart, cartItemId: "ci-1", merged: false });
        }
        if (method === "DELETE" && path === "/branches/b-q1/cart/items/ci-2") {
          cart = cartOf([cart.items[0] as ServerCartItem], 3);
          return Response.json(cart);
        }
        return null;
      },
    );
    renderCart();
    const hot = within(await screen.findByRole("article", { name: "Matcha latte nóng" }));
    // Nothing blocks: on to checkout (screen 5, FE #84).
    expect(screen.getByRole("link", { name: "Tiếp tục đặt đơn" })).toHaveAttribute("href", "/b/Q1-LELOI/checkout");

    await userEvent.click(hot.getByRole("button", { name: "Thêm 1 Matcha latte nóng" }));
    expect(await hot.findByText(/^165\.000\s₫$/)).toBeInTheDocument();
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ quantity: 3 });

    await userEvent.click(screen.getByRole("button", { name: "Xoá Oat latte" }));
    await waitFor(() => expect(screen.queryByRole("article", { name: "Oat latte" })).not.toBeInTheDocument());
  });

  it("says why a change was refused, by code", async () => {
    serveSignedIn(
      () => cartOf([item("ci-1", { quantity: 99, lineTotal: 99 * 55000 })]),
      ({ method }) =>
        method === "DELETE" ? Response.json({ status: 404, code: "CART_ITEM_NOT_FOUND" }, { status: 404, headers: { "Content-Type": "application/problem+json" } }) : null,
    );
    renderCart();
    const hot = within(await screen.findByRole("article", { name: "Matcha latte nóng" }));
    expect(hot.getByRole("button", { name: "Thêm 1 Matcha latte nóng" })).toBeDisabled();

    await userEvent.click(hot.getByRole("button", { name: "Xoá Matcha latte nóng" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Món này không còn trong giỏ. Giỏ hàng đã được tải lại.");
  });

  it("reads the account's cart at the chosen pickup time (FE #85, Decision AV)", async () => {
    document.cookie = `hy_pickup=${encodeURIComponent("b-q1|2099-12-02|09:30")}; Path=/`;
    const ats: (string | null)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: Request) => {
        const url = new URL(input.url);
        if (url.pathname === "/api/customer/v1/auth/me") return Response.json(me);
        if (url.pathname === "/api/customer/v1/branches/b-q1/cart") {
          ats.push(url.searchParams.get("at"));
          return Response.json(cartOf([item("ci-1")]));
        }
        return Response.json({ status: 404, code: "NOT_FOUND" }, { status: 404 });
      }),
    );
    renderCart();
    await screen.findByRole("article", { name: "Matcha latte nóng" });
    expect(ats).toEqual(["2099-12-02T02:30:00.000Z"]);
    document.cookie = "hy_pickup=; Path=/; Max-Age=0";
  });
});

describe("Merging this device's cart after sign-in (Cart §6.8, Decision AX)", () => {
  it("merges the Branch's guest cart once, clears it, keeps other Branches' carts, and tells about lines not merged", async () => {
    storeGuest("b-q1", guestLine("l-1", "Matcha latte nóng"), guestLine("l-2", "Bánh matcha"), guestLine("l-3", "Oat latte"));
    storeGuest("b-q3", guestLine("l-9", "Houjicha"));
    let cart = cartOf([]);
    const calls = serveSignedIn(
      () => cart,
      ({ method, path }) => {
        if (method === "POST" && path === "/branches/b-q1/cart/merge") {
          cart = cartOf([item("ci-1", { quantity: 1, lineTotal: 55000 }), item("ci-3", { productName: "Oat latte", quantity: 1, lineTotal: 60000, issues: [{ code: "OPTION_ITEM_SOLD_OUT", severity: "BLOCKING" }] })]);
          return Response.json({
            cart,
            mergeResults: [
              { ref: "l-1", result: "ADDED", cartItemId: "ci-1" },
              { ref: "l-2", result: "REJECTED", issueCode: "PRODUCT_NOT_FOUND" },
              { ref: "l-3", result: "ADDED_FLAGGED", cartItemId: "ci-3", issueCode: "OPTION_ITEM_SOLD_OUT" },
            ],
          });
        }
        return null;
      },
    );
    // Two islands on the page: still one merge.
    renderCart(true);

    const notice = within(await screen.findByRole("status", { name: "Giỏ hàng trên máy này" }));
    expect(notice.getByText(/Bánh matcha/).closest("li")).toHaveTextContent("Bánh matcha: Món này không còn trong menu của chi nhánh. Món này chưa được thêm vào giỏ.");
    expect(notice.getByText(/Oat latte/).closest("li")).toHaveTextContent("Oat latte: Một lựa chọn của món đang tạm hết. Món vẫn ở trong giỏ để bạn sửa hoặc xoá.");
    expect(await screen.findByRole("article", { name: "Matcha latte nóng" })).toBeInTheDocument();

    const merges = calls.filter((c) => c.path.endsWith("/cart/merge"));
    expect(merges).toHaveLength(1);
    expect(merges[0]?.body).toEqual({
      lines: [
        { ref: "l-1", productId: "p-l-1", variantId: "v-m", optionItemIds: [], quantity: 1, note: null },
        { ref: "l-2", productId: "p-l-2", variantId: "v-m", optionItemIds: [], quantity: 1, note: null },
        { ref: "l-3", productId: "p-l-3", variantId: "v-m", optionItemIds: [], quantity: 1, note: null },
      ],
    });
    await waitFor(() => expect(localStorage.getItem(cartKey("b-q1"))).toBeNull());
    expect(localStorage.getItem(cartKey("b-q3"))).not.toBeNull();

    // The count on the menu button is the account's (GET /carts).
    expect(await screen.findByRole("link", { name: /^Giỏ hàng · 5 món/ })).toBeInTheDocument();

    await userEvent.click(notice.getByRole("button", { name: "Đã hiểu" }));
    expect(screen.queryByRole("status", { name: "Giỏ hàng trên máy này" })).not.toBeInTheDocument();
  });

  it("does not merge when the device's cart for the Branch is empty", async () => {
    const calls = serveSignedIn(() => cartOf([item("ci-1")]));
    renderCart();
    await screen.findByRole("article", { name: "Matcha latte nóng" });
    expect(calls.some((c) => c.path.endsWith("/cart/merge"))).toBe(false);
  });

  it("never lets a slow read of the cart from before the merge replace the merged cart", async () => {
    storeGuest("b-q1", guestLine("l-1", "Matcha latte nóng"));
    let cart = cartOf([]);
    const calls = serveSignedIn(
      () => cart,
      async ({ method, path }) => {
        if (method === "GET" && path === "/branches/b-q1/cart") {
          // What the cart was when the read started, answered late.
          const before = cart;
          await new Promise((done) => setTimeout(done, 80));
          return Response.json(before);
        }
        if (method === "POST" && path === "/branches/b-q1/cart/merge") {
          cart = cartOf([item("ci-1", { quantity: 1, lineTotal: 55000 })]);
          return Response.json({ cart, mergeResults: [{ ref: "l-1", result: "ADDED", cartItemId: "ci-1" }] });
        }
        return null;
      },
    );
    renderCart();

    expect(await screen.findByRole("article", { name: "Matcha latte nóng" })).toBeInTheDocument();
    await new Promise((done) => setTimeout(done, 150));
    expect(screen.getByRole("article", { name: "Matcha latte nóng" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Giỏ hàng đang trống" })).not.toBeInTheDocument();
    // The account's cart is read only after the merge.
    const order = calls.filter((c) => c.path.startsWith("/branches/b-q1/cart")).map((c) => `${c.method} ${c.path}`);
    expect(order[0]).toBe("POST /branches/b-q1/cart/merge");
  });

  it("says when the device's cart could not be sent, keeps it, and tries again", async () => {
    storeGuest("b-q1", guestLine("l-1", "Matcha latte nóng"));
    let fail = true;
    let cart = cartOf([]);
    const calls = serveSignedIn(
      () => cart,
      ({ method, path }) => {
        if (method !== "POST" || path !== "/branches/b-q1/cart/merge") return null;
        if (fail) return Response.json({ status: 503, code: "SERVICE_UNAVAILABLE" }, { status: 503, headers: { "Content-Type": "application/problem+json" } });
        cart = cartOf([item("ci-1", { quantity: 1, lineTotal: 55000 })]);
        return Response.json({ cart, mergeResults: [{ ref: "l-1", result: "ADDED", cartItemId: "ci-1" }] });
      },
    );
    renderCart();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Chưa chuyển được giỏ trên máy này vào tài khoản. Các món vẫn được giữ trên máy.");
    expect(localStorage.getItem(cartKey("b-q1"))).not.toBeNull();

    fail = false;
    await userEvent.click(within(alert).getByRole("button", { name: "Thử lại" }));

    expect(await screen.findByRole("article", { name: "Matcha latte nóng" })).toBeInTheDocument();
    await waitFor(() => expect(localStorage.getItem(cartKey("b-q1"))).toBeNull());
    expect(screen.queryByText(/Chưa chuyển được giỏ/)).not.toBeInTheDocument();
    expect(calls.filter((c) => c.path.endsWith("/cart/merge"))).toHaveLength(2);
  });
});

describe("Cart coupon (D3o 4c, Decision BT3)", () => {
  it("holds a typed code on the account's cart, then shows it with Bỏ", async () => {
    let cart = cartOf([item("ci-1")]);
    const calls = serveSignedIn(
      () => cart,
      (call) => {
        if (call.method === "PUT" && call.path === "/branches/b-q1/cart/coupon") {
          cart = { ...cart, couponCode: "HAYI10" };
          return Response.json(cart);
        }
        if (call.method === "DELETE" && call.path === "/branches/b-q1/cart/coupon") {
          cart = { ...cart, couponCode: null };
          return Response.json(cart);
        }
        return null;
      },
    );
    const user = userEvent.setup();
    renderCart();

    const card = within(await screen.findByRole("region", { name: "Mã giảm giá" }));
    await user.click(card.getByRole("button", { name: "Áp dụng" }));
    expect(card.getByText("Nhập mã trước khi bấm Áp dụng.")).toBeInTheDocument();
    expect(calls.some((c) => c.path.endsWith("/cart/coupon"))).toBe(false);

    await user.type(card.getByRole("textbox", { name: "Mã giảm giá" }), "hayi10");
    await user.click(card.getByRole("button", { name: "Áp dụng" }));
    expect(await card.findByText("HAYI10")).toBeInTheDocument();
    expect(card.getByText("đã gắn vào giỏ")).toBeInTheDocument();
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ couponCode: "hayi10" });
    expect(card.getByText("Mã được kiểm tra ở bước đặt đơn. Nếu chưa áp được, bạn vẫn đặt đơn bình thường.")).toBeInTheDocument();

    await user.click(card.getByRole("button", { name: "Bỏ mã HAYI10" }));
    expect(await card.findByRole("textbox", { name: "Mã giảm giá" })).toBeInTheDocument();
    expect(calls.some((c) => c.method === "DELETE" && c.path === "/branches/b-q1/cart/coupon")).toBe(true);
  });

  it("says a wrong format in the cart; every other check waits for checkout", async () => {
    serveSignedIn(
      () => cartOf([item("ci-1")]),
      (call) =>
        call.method === "PUT"
          ? Response.json({ status: 400, code: "VALIDATION_FAILED" }, { status: 400, headers: { "Content-Type": "application/problem+json" } })
          : null,
    );
    const user = userEvent.setup();
    renderCart();

    const card = within(await screen.findByRole("region", { name: "Mã giảm giá" }));
    await user.type(card.getByRole("textbox", { name: "Mã giảm giá" }), "a!");
    await user.click(card.getByRole("button", { name: "Áp dụng" }));
    expect(await card.findByText("Mã chỉ gồm chữ, số, dấu - hoặc _, dài 3 đến 64 ký tự.")).toBeInTheDocument();
  });

  it("is not offered to a guest: the coupon lives on the account's cart", async () => {
    storeGuest("b-q1", guestLine("hot", "Matcha latte nóng"));
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ status: 401, code: "UNAUTHENTICATED" }, { status: 401 })));
    renderCart();
    expect(await screen.findByText("Matcha latte nóng")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Mã giảm giá" })).not.toBeInTheDocument();
  });
});
