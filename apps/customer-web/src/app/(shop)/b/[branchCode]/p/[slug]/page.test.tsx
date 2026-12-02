import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { me, signedOutAnswer } from "../../../../../../test/customer-session";
import { cartKey } from "../../../../../../features/cart/local-cart";
import { aProductDetail } from "../../../../../../features/product/test/product";
import { ShopProviders } from "../../../../../../lib/public-query";
import ProductPage from "./page";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/server", () => ({ connection: () => Promise.resolve() }));
/** The visitor's pickup-choice cookie (FE #85/#101), as the Server Component reads it. */
let pickupCookie: string | undefined;
vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve({ get: (name: string) => (name === "hy_pickup" && pickupCookie ? { value: pickupCookie } : undefined) }),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  useRouter: () => ({ push, replace }),
}));

/** The page inside the Branch layout's providers (the add-to-cart island prices from the browser). */
const renderPage = (page: React.ReactNode) => render(<ShopProviders>{page}</ShopProviders>);

type ResolveBody = { lines: { ref: string; variantId: string; optionItemIds: string[]; quantity: number }[] };

/** What the server would price for the fixture: size price + extras, × quantity. */
function priceOf(line: ResolveBody["lines"][number]) {
  const product = aProductDetail();
  const size = product.variants.find((v) => v.variantId === line.variantId)?.price ?? 0;
  const extras = product.optionGroups.flatMap((g) => g.items).filter((i) => line.optionItemIds.includes(i.optionItemId));
  const unit = size + extras.reduce((sum, i) => sum + i.extraPrice, 0);
  return { ref: line.ref, valid: true, normalizedOptionItemIds: line.optionItemIds, unitPrice: unit, lineTotal: unit * line.quantity, issues: [] };
}

const branch = {
  branchId: "b-q1",
  branchCode: "Q1-LELOI",
  name: "Quận 1 · Lê Lợi",
  address: { line: "12 Lê Lợi", ward: "Bến Nghé", district: "Quận 1" },
  openNow: true,
  earliestPickupAt: null,
};

/** Answers by path: the Branch list, the product, and resolve (priced like the server, unless `failResolve` answers). */
function serve(product: () => Response, failResolve?: () => Response | null) {
  const calls: string[] = [];
  const resolved: ResolveBody[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request | string) => {
      const url = new URL(typeof input === "string" ? input : input.url);
      calls.push(url.pathname);
      const session = signedOutAnswer(url);
      if (session) return session;
      if (url.pathname.endsWith("/catalog/resolve") && typeof input !== "string") {
        const body = (await input.json()) as ResolveBody;
        resolved.push(body);
        const failure = failResolve?.();
        if (failure) return failure;
        return Response.json({ fingerprint: "f", lines: body.lines.map(priceOf) });
      }
      return url.pathname.includes("/products/") ? product() : Response.json({ items: [branch] });
    }),
  );
  return Object.assign(calls, { resolved });
}

const params = (slug = "matcha-latte-nong") => ({ params: Promise.resolve({ branchCode: "Q1-LELOI", slug }) });
const clean = (text: string | null) => text?.replace(/\s+/g, " ");

afterEach(() => {
  vi.unstubAllGlobals();
  push.mockReset();
  replace.mockReset();
  localStorage.clear();
});

describe("Product page — /b/[branchCode]/p/[slug] (D3a screen 3)", () => {
  it("shows the product with server prices per choice and the defaults that can be ordered", async () => {
    const calls = serve(() => Response.json(aProductDetail()));

    renderPage(await ProductPage(params()));

    expect(calls).toContain("/api/public/v1/branches/b-q1/products/matcha-latte-nong");
    expect(screen.getByRole("heading", { level: 1, name: "Matcha latte nóng" })).toBeInTheDocument();
    expect(screen.getByText("Ấm, thơm cỏ non, hậu ngọt nhẹ.")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Matcha latte nóng trong ly gốm" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Quay lại menu" })).toHaveAttribute("href", "/b/Q1-LELOI/menu");

    const sizes = within(screen.getByRole("group", { name: "Size" }));
    expect(sizes.getAllByRole("button").map((b) => [clean(b.textContent), b.getAttribute("aria-pressed"), b.getAttribute("aria-disabled")])).toEqual([
      ["M · 55.000 ₫", "true", null],
      ["L · 65.000 ₫ · tạm hết", "false", "true"],
    ]);
    const milk = within(screen.getByRole("group", { name: "Loại sữa" }));
    expect(milk.getByRole("button", { name: "Sữa tươi" })).toHaveAttribute("aria-pressed", "true");
    expect(milk.getByRole("button", { name: /Sữa yến mạch/ })).toHaveAttribute("aria-disabled", "true");
    // The item's total is the server's lineTotal for this choice (resolve), not worked out on the page.
    expect(await screen.findByRole("button", { name: /^Thêm vào giỏ 55\.000\s₫$/ })).toBeEnabled();
  });

  it("prices the quantity on the server and adds the item to this Branch's cart, then opens the cart", async () => {
    const calls = serve(() => Response.json(aProductDetail()));
    const user = userEvent.setup();
    renderPage(await ProductPage(params()));

    await user.click(within(screen.getByRole("group", { name: "Thêm" })).getByRole("checkbox", { name: /Thêm 1 shot matcha/ }));
    await user.click(screen.getByRole("button", { name: "Tăng số lượng" }));
    const add = await screen.findByRole("button", { name: /^Thêm vào giỏ 130\.000\s₫$/ });
    expect(calls.resolved.at(-1)?.lines).toEqual([{ ref: "detail", productId: "p-hot", variantId: "v-m", optionItemIds: ["i-fresh", "i-shot"], quantity: 2 }]);

    await user.click(add);
    // Twice the same item: one line, quantities added (Cart §6.3).
    await user.click(add);

    const saved = JSON.parse(localStorage.getItem(cartKey("b-q1")) ?? "null") as { lines: unknown[] };
    expect(saved.lines).toEqual([
      expect.objectContaining({
        productId: "p-hot",
        productSlug: "matcha-latte-nong",
        variantId: "v-m",
        optionItemIds: ["i-fresh", "i-shot"],
        quantity: 4,
        label: {
          productName: "Matcha latte nóng",
          variantName: "M",
          options: [
            { optionItemId: "i-fresh", name: "Sữa tươi" },
            { optionItemId: "i-shot", name: "Thêm 1 shot matcha" },
          ],
          imageUrl: "https://cdn.hayi.test/p/hot.webp",
        },
      }),
    ]);
    expect(JSON.stringify(saved)).not.toMatch(/price|total/i);
    expect(push).toHaveBeenCalledWith("/b/Q1-LELOI/cart");
  });

  it("says why the item has no price when pricing fails, offers a retry, and still lets it be added", async () => {
    let fail = true;
    serve(
      () => Response.json(aProductDetail()),
      () => (fail ? Response.json({ status: 429, code: "RATE_LIMITED" }, { status: 429 }) : null),
    );
    const user = userEvent.setup();
    renderPage(await ProductPage(params()));

    expect(await screen.findByRole("alert")).toHaveTextContent("Bạn thao tác hơi nhanh. Đợi một chút rồi thử lại nhé.");
    expect(screen.getByRole("button", { name: "Thêm vào giỏ" })).toBeEnabled();

    fail = false;
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByRole("button", { name: /^Thêm vào giỏ 55\.000\s₫$/ })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("cannot add until the choice is complete", async () => {
    serve(() => Response.json(aProductDetail({ variants: aProductDetail().variants.map((v) => ({ ...v, isDefault: false })) })));
    renderPage(await ProductPage(params()));

    expect(screen.getByRole("button", { name: "Thêm vào giỏ" })).toBeDisabled();
  });

  it("changes a cart line in place from Sửa món (?edit=), keeping what can still be ordered", async () => {
    localStorage.setItem(
      cartKey("b-q1"),
      JSON.stringify({
        v: 1,
        lines: [
          {
            ref: "l-1",
            productId: "p-hot",
            productSlug: "matcha-latte-nong",
            variantId: "v-m",
            optionItemIds: ["i-oat", "i-70"],
            note: null,
            quantity: 3,
            label: { productName: "Matcha latte nóng", variantName: "M", options: [], imageUrl: null },
          },
        ],
      }),
    );
    serve(() => Response.json(aProductDetail()));
    const user = userEvent.setup();
    renderPage(await ProductPage({ ...params(), searchParams: Promise.resolve({ edit: "l-1" }) }));

    // Sữa yến mạch is sold out: not picked again; the customer picks another milk.
    const milk = within(screen.getByRole("group", { name: "Loại sữa" }));
    expect(milk.getByRole("button", { name: "Sữa tươi" })).toHaveAttribute("aria-pressed", "false");
    expect(within(screen.getByRole("group", { name: "Độ ngọt" })).getByRole("button", { name: "70%" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /^Cập nhật giỏ/ })).toBeDisabled();
    await user.click(milk.getByRole("button", { name: "Sữa tươi" }));
    await user.click(await screen.findByRole("button", { name: /^Cập nhật giỏ 165\.000\s₫$/ }));

    const saved = JSON.parse(localStorage.getItem(cartKey("b-q1")) ?? "null") as { lines: unknown[] };
    expect(saved.lines).toEqual([expect.objectContaining({ ref: "l-1", optionItemIds: ["i-fresh", "i-70"], quantity: 3 })]);
    // The edit page is not kept in history.
    expect(replace).toHaveBeenCalledWith("/b/Q1-LELOI/cart");
    expect(push).not.toHaveBeenCalled();
  });

  it("keeps choices within min/max", async () => {
    serve(() => Response.json(aProductDetail()));
    const user = userEvent.setup();
    renderPage(await ProductPage(params()));

    const extra = within(screen.getByRole("group", { name: "Thêm" }));
    await user.click(extra.getByRole("checkbox", { name: /Thêm 1 shot matcha/ }));
    await user.click(extra.getByRole("checkbox", { name: /Kem muối/ }));
    const pearl = extra.getByRole("checkbox", { name: /Trân châu/ });
    expect(pearl).toHaveAttribute("aria-disabled", "true");
    await user.click(pearl);
    expect(pearl).not.toBeChecked();
    expect(extra.getByText("Đã chọn đủ 2. Bỏ một lựa chọn để chọn món khác.")).toBeInTheDocument();

    const sweet = within(screen.getByRole("group", { name: "Độ ngọt" }));
    await user.click(sweet.getByRole("button", { name: "70%" }));
    await user.click(sweet.getByRole("button", { name: "Không đường" }));
    expect(sweet.getByRole("button", { name: "70%" })).toHaveAttribute("aria-pressed", "false");
    expect(sweet.getByRole("button", { name: "Không đường" })).toHaveAttribute("aria-pressed", "true");
  });

  it("does not pick another in place of a sold-out default, and says what is missing", async () => {
    const product = aProductDetail();
    serve(() =>
      Response.json({
        ...product,
        variants: product.variants.map((v) => (v.variantId === "v-m" ? { ...v, availability: "SOLD_OUT" } : { ...v, availability: "AVAILABLE" })),
      }),
    );
    const user = userEvent.setup();
    renderPage(await ProductPage(params()));

    const sizes = screen.getByRole("group", { name: "Size" });
    expect(within(sizes).getAllByRole("button").map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "false"]);
    expect(sizes).toHaveAccessibleDescription("Bắt buộc · chọn 1 Còn thiếu: chọn size");
    await user.click(within(sizes).getByRole("button", { name: /^L · 65\.000/ }));
    expect(sizes).toHaveAccessibleDescription("Bắt buộc · chọn 1");
  });

  it("says when the product is sold out and offers no choices", async () => {
    serve(() => Response.json(aProductDetail({ availability: "SOLD_OUT" })));

    renderPage(await ProductPage(params()));

    expect(screen.getByRole("status")).toHaveTextContent("Món này đang tạm hết ở chi nhánh.");
    expect(screen.queryByRole("group", { name: "Size" })).not.toBeInTheDocument();
  });

  it("answers not found for a product not on this Branch's menu (404 CATALOG_PRODUCT_NOT_FOUND)", async () => {
    serve(() => Response.json({ status: 404, code: "CATALOG_PRODUCT_NOT_FOUND" }, { status: 404 }));

    await expect(ProductPage(params("khong-co"))).rejects.toThrow("NOT_FOUND");
  });

  it("offers a retry when the product cannot be loaded", async () => {
    serve(() => Response.json({ status: 503, code: "SERVICE_UNAVAILABLE" }, { status: 503 }));

    renderPage(await ProductPage(params()));

    expect(screen.getByRole("alert")).toHaveTextContent("Chưa tải được món.");
    expect(screen.getByRole("link", { name: "Thử lại" })).toHaveAttribute("href", "/b/Q1-LELOI/p/matcha-latte-nong");
  });
});

describe("Product page — signed in: the account's cart (FE #83, API 03 §1)", () => {
  const emptyCart = { cartId: null, branchId: "b-q1", version: 0, items: [], couponCode: null, provisionalSubtotal: 0, hasBlockingIssues: false, updatedAt: null };

  /** Public API as `serve`, plus a signed-in Customer whose `POST …/cart/items` answers with `add`. */
  function serveSignedIn(add: (body: unknown) => Response) {
    const added: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: Request | string) => {
        const request = typeof input === "string" ? new Request(input) : input;
        const url = new URL(request.url);
        if (url.pathname === "/api/customer/v1/auth/me") return Response.json(me);
        if (url.pathname === "/api/customer/v1/branches/b-q1/cart/items") {
          const body = (await request.json()) as unknown;
          added.push(body);
          return add(body);
        }
        if (url.pathname === "/api/customer/v1/branches/b-q1/cart") return Response.json(emptyCart);
        if (url.pathname.endsWith("/catalog/resolve")) {
          const body = (await request.json()) as ResolveBody;
          return Response.json({ fingerprint: "f", lines: body.lines.map(priceOf) });
        }
        return url.pathname.includes("/products/") ? Response.json(aProductDetail()) : Response.json({ items: [branch] });
      }),
    );
    return added;
  }

  it("adds the item to the account's cart, not to this device", async () => {
    const added = serveSignedIn(() => Response.json({ ...emptyCart, cartId: "cart-1", version: 1 }));
    const user = userEvent.setup();
    renderPage(await ProductPage(params()));

    await user.click(await screen.findByRole("button", { name: /^Thêm vào giỏ 55\.000\s₫$/ }));

    expect(added).toEqual([{ productId: "p-hot", variantId: "v-m", optionItemIds: ["i-fresh"], quantity: 1, note: null }]);
    expect(push).toHaveBeenCalledWith("/b/Q1-LELOI/cart");
    expect(localStorage.getItem(cartKey("b-q1"))).toBeNull();
  });

  it("says why the account's cart refused the item (422 CART_ITEM_INVALID issues) and stays on the page", async () => {
    serveSignedIn(() =>
      Response.json(
        { status: 422, code: "CART_ITEM_INVALID", issues: [{ code: "OPTION_ITEM_SOLD_OUT", severity: "BLOCKING", optionItemId: "i-fresh" }] },
        { status: 422, headers: { "Content-Type": "application/problem+json" } },
      ),
    );
    const user = userEvent.setup();
    renderPage(await ProductPage(params()));

    await user.click(await screen.findByRole("button", { name: /^Thêm vào giỏ 55\.000\s₫$/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Sữa tươi đang tạm hết.");
    expect(push).not.toHaveBeenCalled();

    // The refusal was about the choice that was sent: changing it clears the message.
    await user.click(screen.getByRole("button", { name: "Tăng số lượng" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("Product page — outside selling hours (D3a screen 3b, FE #54)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("explains it with the selling hours and locks every choice", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-20T08:00:00Z"));
    const product = aProductDetail({ availability: "OUTSIDE_SELLING_HOURS", sellingSchedule: { summary: "07:00–14:00 hằng ngày" } });
    serve(() =>
      Response.json({ ...product, variants: product.variants.map((v) => ({ ...v, availability: "OUTSIDE_SELLING_HOURS" })) }),
    );

    renderPage(await ProductPage(params()));

    const banner = screen.getByRole("status");
    expect(banner).toHaveTextContent("Không bán lúc 15:00 hôm nay");
    expect(banner).toHaveTextContent("Giờ bán: 07:00–14:00 hằng ngày.");
    const sizes = within(screen.getByRole("group", { name: "Size" }));
    expect(sizes.getAllByRole("button").map((b) => [b.getAttribute("aria-pressed"), b.getAttribute("aria-disabled")])).toEqual([
      ["false", "true"],
      ["false", "true"],
    ]);
    expect(screen.queryByText(/Còn thiếu/)).not.toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Thêm" })).getByRole("checkbox", { name: /Thêm 1 shot matcha/ })).toHaveAttribute("aria-disabled", "true");
  });
});

describe("Product page — evaluated at the pickup time (FE #101, Decision AK2)", () => {
  afterEach(() => {
    vi.useRealTimers();
    pickupCookie = undefined;
  });

  /** Records the product request's `at`; the Branch has `earliestPickupAt`. */
  function serveAt(earliestPickupAt: string | null, product = aProductDetail()) {
    const ats: (string | null)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: Request | string) => {
        const url = new URL(typeof input === "string" ? input : input.url);
        const session = signedOutAnswer(url);
        if (session) return session;
        if (url.pathname.includes("/products/")) {
          ats.push(url.searchParams.get("at"));
          return Response.json(product);
        }
        if (url.pathname.endsWith("/catalog/resolve")) return Response.json({ fingerprint: "f", lines: [] });
        return Response.json({ items: [{ ...branch, earliestPickupAt }] });
      }),
    );
    return ats;
  }

  it("asks for the product at the chosen time, else the earliest pickup, and ignores another Branch's choice", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T03:00:00Z"));

    pickupCookie = "b-q1|2026-12-02|09:30";
    let ats = serveAt("2026-12-01T08:00:00Z");
    renderPage(await ProductPage(params()));
    expect(ats).toEqual(["2026-12-02T02:30:00.000Z"]);

    pickupCookie = undefined;
    ats = serveAt("2026-12-01T08:00:00Z");
    await ProductPage(params());
    expect(ats).toEqual(["2026-12-01T08:00:00Z"]);

    pickupCookie = "b-q3|2026-12-02|09:30";
    ats = serveAt(null);
    await ProductPage(params());
    expect(ats).toEqual([null]);
  });

  it("names the chosen time in the 3b banner", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T03:00:00Z"));
    pickupCookie = "b-q1|2026-12-02|06:00";
    const product = aProductDetail({ availability: "OUTSIDE_SELLING_HOURS", sellingSchedule: { summary: "07:00–14:00 hằng ngày" } });
    serveAt(null, { ...product, variants: product.variants.map((v) => ({ ...v, availability: "OUTSIDE_SELLING_HOURS" })) });

    renderPage(await ProductPage(params()));

    expect(screen.getByRole("status")).toHaveTextContent("Không bán lúc 06:00 mai 02/12");
    expect(screen.getByRole("button", { name: "Đổi giờ lấy món" })).toHaveAttribute("aria-haspopup", "dialog");
  });
});
