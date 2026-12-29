import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signedOutAnswer } from "../../../test/customer-session";
import { ShopProviders } from "../../../lib/public-query";
import { type CartLine, cartKey } from "../local-cart";
import { CartScreen } from "./cart-screen";

const hot: CartLine = {
  ref: "l-hot",
  productId: "p-hot",
  productSlug: "matcha-latte-nong",
  variantId: "v-m",
  optionItemIds: ["i-fresh", "i-shot"],
  note: null,
  quantity: 2,
  label: {
    productName: "Matcha latte nóng",
    variantName: "M",
    options: [
      { optionItemId: "i-fresh", name: "Sữa tươi" },
      { optionItemId: "i-shot", name: "Thêm 1 shot matcha" },
    ],
    imageUrl: null,
  },
};
const oat: CartLine = {
  ...hot,
  ref: "l-oat",
  productId: "p-oat",
  productSlug: "oat-matcha-latte",
  optionItemIds: ["i-oat"],
  quantity: 1,
  label: { productName: "Oat matcha latte", variantName: "M", options: [{ optionItemId: "i-oat", name: "Sữa yến mạch" }], imageUrl: null },
};

const store = (...lines: CartLine[]) => localStorage.setItem(cartKey("b-q1"), JSON.stringify({ v: 1, lines }));

type Body = { lines: { ref: string; quantity: number }[]; at?: string };

/** Answers resolve like the server would: 65.000 per hot latte, the oat one has a sold-out option. */
function serveResolve(oatIssues: { code: string; optionItemId?: string; optionGroupId?: string }[] = [{ code: "OPTION_ITEM_SOLD_OUT", optionItemId: "i-oat" }]) {
  const bodies: Body[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const session = signedOutAnswer(new URL(input.url));
      if (session) return session;
      const body = (await input.json()) as Body;
      bodies.push(body);
      expect(new URL(input.url).pathname).toBe("/api/public/v1/branches/b-q1/catalog/resolve");
      return Response.json({
        fingerprint: "f",
        lines: body.lines.map((l) =>
          l.ref === "l-oat"
            ? { ref: l.ref, valid: false, normalizedOptionItemIds: ["i-oat"], unitPrice: 60000, lineTotal: 60000 * l.quantity, issues: oatIssues }
            : { ref: l.ref, valid: true, normalizedOptionItemIds: [], unitPrice: 65000, lineTotal: 65000 * l.quantity, issues: [] },
        ),
      });
    }),
  );
  return bodies;
}

const renderCart = () =>
  render(
    <ShopProviders>
      <CartScreen branchId="b-q1" branchCode="Q1-LELOI" branchName="Quận 1 · Lê Lợi" />
    </ShopProviders>,
  );

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("Cart screen for a guest (D3a screen 4)", () => {
  it("shows the server's line totals and subtotal, and sends resolve the intent only", async () => {
    const bodies = serveResolve();
    store(hot);
    renderCart();

    const item = within(await screen.findByRole("article", { name: "Matcha latte nóng" }));
    expect(item.getByText("M · Sữa tươi · Thêm 1 shot matcha")).toBeInTheDocument();
    expect(await item.findByText("130.000 ₫")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Tạm tính" })).getByText("130.000 ₫")).toBeInTheDocument();
    expect(screen.getByText("Tạm tính (2 món)")).toBeInTheDocument();
    expect(bodies[0]).toEqual({ lines: [{ ref: "l-hot", productId: "p-hot", variantId: "v-m", optionItemIds: ["i-fresh", "i-shot"], quantity: 2 }] });

    // Signed out: continuing leads to sign-in, then back to this cart.
    expect(screen.getByRole("link", { name: "Tiếp tục đặt đơn" })).toHaveAttribute("href", "/login?next=%2Fb%2FQ1-LELOI%2Fcart");
  });

  it("changes the quantity, saves it on the device and prices it again on the server", async () => {
    const bodies = serveResolve();
    store(hot);
    renderCart();
    const item = within(await screen.findByRole("article", { name: "Matcha latte nóng" }));
    await item.findByText("130.000 ₫");

    await userEvent.click(item.getByRole("button", { name: "Thêm 1 Matcha latte nóng" }));

    expect(await item.findByText("195.000 ₫")).toBeInTheDocument();
    expect(bodies.at(-1)?.lines[0]?.quantity).toBe(3);
    expect(JSON.parse(localStorage.getItem(cartKey("b-q1")) ?? "")).toMatchObject({ lines: [{ ref: "l-hot", quantity: 3 }] });
  });

  it("shows a blocking issue with Sửa món / Xoá and holds back ordering until it is solved", async () => {
    serveResolve();
    store(hot, oat);
    renderCart();

    const item = within(await screen.findByRole("article", { name: "Oat matcha latte" }));
    expect(await item.findByText("Sữa yến mạch đang tạm hết. Bạn sửa món hoặc xoá món này.")).toBeInTheDocument();
    expect(item.getByRole("link", { name: "Sửa món" })).toHaveAttribute("href", "/b/Q1-LELOI/p/oat-matcha-latte?edit=l-oat");
    expect(screen.getByRole("button", { name: "Tiếp tục đặt đơn" })).toBeDisabled();
    expect(screen.getByText("Sửa hoặc xoá 1 món chưa đặt được để tiếp tục.")).toBeInTheDocument();

    await userEvent.click(item.getByRole("button", { name: "Xoá Oat matcha latte" }));

    await waitFor(() => expect(screen.queryByRole("article", { name: "Oat matcha latte" })).not.toBeInTheDocument());
    expect(await screen.findByRole("link", { name: "Tiếp tục đặt đơn" })).toBeInTheDocument();
  });

  it.each([
    ["PRODUCT_SOLD_OUT", "Món này đang tạm hết. Bạn xoá món này để tiếp tục đặt đơn."],
    ["PRODUCT_PAUSED", "Món này đang tạm ngưng bán. Bạn xoá món này để tiếp tục đặt đơn."],
    ["REQUIRED_OPTION_GROUP_UNSATISFIABLE", "Món này đang tạm hết. Bạn xoá món này để tiếp tục đặt đơn."],
  ])("a whole product that cannot be ordered (%s) offers only Xoá and blocks ordering (FE #167)", async (code, text) => {
    serveResolve([{ code, ...(code === "REQUIRED_OPTION_GROUP_UNSATISFIABLE" && { optionGroupId: "g-milk" }) }]);
    store(hot, oat);
    renderCart();
    const item = within(await screen.findByRole("article", { name: "Oat matcha latte" }));
    expect(await item.findByText(text)).toBeInTheDocument();
    expect(item.queryByRole("link", { name: "Sửa món" })).not.toBeInTheDocument();
    expect(item.getByRole("button", { name: "Xoá Oat matcha latte" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tiếp tục đặt đơn" })).toBeDisabled();
    // Only removing helps, so the bar does not ask to change it either (#178 review).
    expect(screen.getByText("Xoá 1 món chưa đặt được để tiếp tục.")).toBeInTheDocument();
  });

  it("prices the cart at the chosen pickup time, else at the Branch's earliest pickup (FE #85)", async () => {
    const bodies = serveResolve();
    store(hot);
    document.cookie = `hy_pickup=${encodeURIComponent("b-q1|2099-12-02|09:30")}; Path=/`;
    const { unmount } = render(
      <ShopProviders>
        <CartScreen branchId="b-q1" branchCode="Q1-LELOI" branchName="Quận 1 · Lê Lợi" earliestPickupAt="2099-12-01T08:00:00Z" />
      </ShopProviders>,
    );
    await screen.findByText(/^130\.000\s₫$/, { selector: "dd" });
    expect(bodies.at(-1)?.at).toBe("2099-12-02T02:30:00.000Z");
    unmount();

    document.cookie = "hy_pickup=; Path=/; Max-Age=0";
    render(
      <ShopProviders>
        <CartScreen branchId="b-q1" branchCode="Q1-LELOI" branchName="Quận 1 · Lê Lợi" earliestPickupAt="2099-12-01T08:00:00Z" />
      </ShopProviders>,
    );
    await screen.findByText(/^130\.000\s₫$/, { selector: "dd" });
    expect(bodies.at(-1)?.at).toBe("2099-12-01T08:00:00Z");
  });

  it("says the cart is empty, and pricing failures can be retried", async () => {
    renderCart();
    expect(await screen.findByRole("heading", { name: "Giỏ hàng đang trống" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Xem menu" })).toHaveAttribute("href", "/b/Q1-LELOI/menu");
  });

  it("explains a failed pricing and tries again", async () => {
    let fail = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: Request) =>
        signedOutAnswer(new URL(input.url)) ??
        (fail
          ? Response.json({ code: "RATE_LIMITED", status: 429 }, { status: 429, headers: { "Content-Type": "application/problem+json" } })
          : Response.json({ fingerprint: "f", lines: [{ ref: "l-hot", valid: true, normalizedOptionItemIds: [], unitPrice: 65000, lineTotal: 130000, issues: [] }] })),
      ),
    );
    store(hot);
    renderCart();

    expect(await screen.findByText("Bạn thao tác hơi nhanh. Đợi một chút rồi thử lại nhé.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tiếp tục đặt đơn" })).toHaveAccessibleDescription("Chưa lấy được giá.");
    expect(screen.getByRole("button", { name: "Tiếp tục đặt đơn" })).toBeDisabled();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByRole("link", { name: "Tiếp tục đặt đơn" })).toBeInTheDocument();
  });
});
