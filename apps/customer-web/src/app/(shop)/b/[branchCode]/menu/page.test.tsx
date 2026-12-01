import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { signedOutAnswer } from "../../../../../test/customer-session";
import { cartKey } from "../../../../../features/cart/local-cart";
import { aMenu } from "../../../../../features/menu/test/menu";
import { ShopProviders } from "../../../../../lib/public-query";
import MenuPage from "./page";

/** The page inside the Branch layout's providers (the cart button prices from the browser). */
const renderPage = (page: React.ReactNode) => render(<ShopProviders>{page}</ShopProviders>);

vi.mock("next/server", () => ({ connection: () => Promise.resolve() }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  useRouter: () => ({ refresh: vi.fn() }),
}));
/** The visitor's pickup-choice cookie (FE #85), as the Server Component reads it. */
let pickupCookie: string | undefined;
vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve({ get: (name: string) => (name === "hy_pickup" && pickupCookie ? { value: pickupCookie } : undefined) }),
}));

const branch = {
  branchId: "b-q1",
  branchCode: "Q1-LELOI",
  name: "Quận 1 · Lê Lợi",
  address: { line: "12 Lê Lợi", ward: "Bến Nghé", district: "Quận 1" },
  openNow: true,
  earliestPickupAt: null,
};

/** Answers by path: the Branch list, then the menu. */
function serve(menu: () => Response, branches: () => Response = () => Response.json({ items: [branch] })) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: Request | string) => {
      const url = new URL(typeof input === "string" ? input : input.url);
      calls.push(url.pathname);
      const session = signedOutAnswer(url);
      if (session) return Promise.resolve(session);
      return Promise.resolve(url.pathname.endsWith("/menu") ? menu() : branches());
    }),
  );
  return calls;
}

const params = (branchCode: string) => ({ params: Promise.resolve({ branchCode }) });

afterEach(() => {
  vi.unstubAllGlobals();
  pickupCookie = undefined;
});

describe("Menu — pickup time (FE #85, Decision AK2)", () => {
  /** Records the menu's `at`. */
  function serveAt(earliestPickupAt: string | null) {
    const ats: (string | null)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((input: Request | string) => {
        const url = new URL(typeof input === "string" ? input : input.url);
        const session = signedOutAnswer(url);
        if (session) return Promise.resolve(session);
        if (url.pathname.endsWith("/menu")) {
          ats.push(url.searchParams.get("at"));
          return Promise.resolve(Response.json(aMenu()));
        }
        return Promise.resolve(Response.json({ items: [{ ...branch, earliestPickupAt }] }));
      }),
    );
    return ats;
  }

  it("evaluates the menu at the Branch's earliest pickup when no time is chosen", async () => {
    const ats = serveAt("2026-12-01T08:00:00Z");
    renderPage(await MenuPage(params("Q1-LELOI")));
    expect(ats).toEqual(["2026-12-01T08:00:00Z"]);
    expect(screen.getByRole("button", { name: /^Lấy sớm nhất/ })).toHaveAttribute("aria-haspopup", "dialog");
  });

  it("evaluates the menu at the chosen pickup time and names it on the chip", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T03:00:00Z"));
    pickupCookie = "b-q1|2026-12-02|09:30";
    const ats = serveAt("2026-12-01T08:00:00Z");
    renderPage(await MenuPage(params("Q1-LELOI")));
    expect(ats).toEqual(["2026-12-02T02:30:00.000Z"]);
    expect(screen.getByRole("button", { name: "Lấy 09:30 · Mai 02/12" })).toBeInTheDocument();
    vi.useRealTimers();
  });

  it("forgets a chosen time that has passed: the earliest pickup again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T08:00:00Z")); // 15:00 Branch time
    pickupCookie = "b-q1|2026-12-01|09:00";
    const ats = serveAt("2026-12-01T08:30:00Z");
    renderPage(await MenuPage(params("Q1-LELOI")));
    expect(ats).toEqual(["2026-12-01T08:30:00Z"]);
    expect(screen.queryByRole("button", { name: /09:00/ })).not.toBeInTheDocument();
    vi.useRealTimers();
  });

  it("ignores a time chosen at another Branch", async () => {
    pickupCookie = "b-q3|2026-12-02|09:30";
    const ats = serveAt(null);
    renderPage(await MenuPage(params("Q1-LELOI")));
    expect(ats).toEqual([null]);
  });
});

describe("Menu — /b/[branchCode]/menu (D3a screen 2)", () => {
  it("shows the Branch's menu by Category, with a bar that jumps to each Category", async () => {
    const calls = serve(() => Response.json(aMenu()));

    renderPage(await MenuPage(params("Q1-LELOI")));

    expect(calls).toContain("/api/public/v1/branches/b-q1/menu");
    expect(screen.getByRole("heading", { level: 1, name: "Menu Quận 1 · Lê Lợi" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Lấy tại Quận 1 · Lê Lợi. Đổi chi nhánh" })).toHaveAttribute("href", "/");
    const bar = within(screen.getByRole("navigation", { name: "Danh mục" }));
    expect(bar.getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Matcha", "#c-matcha"],
      ["Bánh", "#c-banh"],
    ]);
    expect(screen.getByRole("heading", { level: 2, name: "Matcha" })).toHaveAttribute("id", "c-matcha");
    expect(screen.getByRole("heading", { level: 3, name: "Matcha latte" })).toBeInTheDocument();

    const latte = within(screen.getByRole("link", { name: /^Matcha latte đá/ }));
    expect(latte.getByText("Từ 45.000 ₫", { normalizer: (t) => t.replace(/\s+/g, " ") })).toBeInTheDocument();
    expect(latte.queryByText("Hết món")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Matcha latte đá/ })).toHaveAttribute("href", "/b/Q1-LELOI/p/matcha-latte");
  });

  it("marks products that cannot be ordered now", async () => {
    serve(() => Response.json(aMenu()));

    renderPage(await MenuPage(params("Q1-LELOI")));

    expect(within(screen.getByRole("link", { name: /^Matcha đá xay/ })).getByText("Hết món")).toBeInTheDocument();
    expect(within(screen.getByRole("link", { name: /^Bánh bông lan matcha/ })).getByText("Tạm ngưng")).toBeInTheDocument();
  });

  it("says so when the Branch has nothing on sale", async () => {
    serve(() => Response.json(aMenu({ categories: [] })));

    renderPage(await MenuPage(params("Q1-LELOI")));

    expect(screen.getByText(/Chi nhánh chưa có món nào đang bán/)).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Danh mục" })).not.toBeInTheDocument();
  });

  it("answers not found when the Branch closed meanwhile (404 BRANCH_NOT_FOUND)", async () => {
    serve(() => Response.json({ status: 404, code: "BRANCH_NOT_FOUND" }, { status: 404 }));

    await expect(MenuPage(params("Q1-LELOI"))).rejects.toThrow("NOT_FOUND");
  });

  it("offers a retry when the menu cannot be loaded", async () => {
    serve(() => Response.json({ status: 503, code: "SERVICE_UNAVAILABLE" }, { status: 503 }));

    renderPage(await MenuPage(params("Q1-LELOI")));

    expect(screen.getByRole("alert")).toHaveTextContent("Chưa tải được menu.");
    expect(screen.getByRole("link", { name: "Thử lại" })).toHaveAttribute("href", "/b/Q1-LELOI/menu");
    expect(screen.getByRole("link", { name: "Chọn chi nhánh khác" })).toHaveAttribute("href", "/");
  });

  it("retries the same menu page when the Branch list fails", async () => {
    serve(
      () => Response.json(aMenu()),
      () => Response.json({ status: 503, code: "SERVICE_UNAVAILABLE" }, { status: 503 }),
    );

    renderPage(await MenuPage(params("Q1-LELOI")));

    expect(screen.getByRole("alert")).toHaveTextContent("Chưa tải được danh sách chi nhánh.");
    expect(screen.getByRole("link", { name: "Thử lại" })).toHaveAttribute("href", "/b/Q1-LELOI/menu");
  });

  it("answers an unknown or malformed code with not found, not a server error", async () => {
    serve(() => Response.json(aMenu()));

    await expect(MenuPage(params("Q9-KHONG"))).rejects.toThrow("NOT_FOUND");
    await expect(MenuPage(params("%E0%A4%A"))).rejects.toThrow("NOT_FOUND");
  });
});

describe("Menu — outside selling hours (D3a screen 2b, FE #54)", () => {
  it("dims the product and names the time it is not sold at, in Branch time", async () => {
    const menu = aMenu();
    menu.categories[1]!.products[0] = { ...menu.categories[1]!.products[0]!, availability: "OUTSIDE_SELLING_HOURS" };
    serve(() => Response.json(menu));

    renderPage(await MenuPage(params("Q1-LELOI")));

    // evaluatedAt 2026-11-19T03:00:00Z = 10:00 in Asia/Ho_Chi_Minh.
    expect(within(screen.getByRole("link", { name: /^Bánh bông lan matcha/ })).getByText("Không bán lúc 10:00")).toBeInTheDocument();
  });
});

describe("Menu — collections and tags (D3a screen 2b, FE #53)", () => {
  it("shows each Collection above the Categories, its products in Collection order, linking to the product", async () => {
    serve(() =>
      Response.json(aMenu({ collections: [{ collectionId: "col-thu", name: "Mùa thu", productIds: ["p-ice", "p-latte"] }] })),
    );

    renderPage(await MenuPage(params("Q1-LELOI")));

    const collection = within(screen.getByRole("region", { name: "Mùa thu" }));
    expect(collection.getByText("Bộ sưu tập · 2 món")).toBeInTheDocument();
    const tiles = within(collection.getByRole("list", { name: "Món Mùa thu" })).getAllByRole("link");
    expect(tiles.map((a) => a.getAttribute("href"))).toEqual(["/b/Q1-LELOI/p/matcha-da-xay", "/b/Q1-LELOI/p/matcha-latte"]);
    expect(within(tiles[0]!).getByText("Hết món")).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Mùa thu", "Matcha", "Bánh"]);
  });

  it("shows a product's tags on its card", async () => {
    const menu = aMenu();
    menu.categories[1]!.products[0] = { ...menu.categories[1]!.products[0]!, tags: [{ slug: "it-ngot", name: "Ít ngọt" }] };
    serve(() => Response.json(menu));

    renderPage(await MenuPage(params("Q1-LELOI")));

    expect(within(screen.getByRole("link", { name: /^Bánh bông lan matcha/ })).getByText("Ít ngọt")).toBeInTheDocument();
  });
});

describe("Menu — tab bar (FE #70: Menu and Tài khoản only)", () => {
  it("links the Tài khoản tab to the account page", async () => {
    serve(() => Response.json(aMenu()));

    renderPage(await MenuPage(params("Q1-LELOI")));

    const tabs = within(screen.getByRole("navigation", { name: "Điều hướng" }));
    expect(tabs.getByRole("link", { name: "Menu" })).toHaveAttribute("aria-current", "page");
    expect(tabs.getByRole("link", { name: "Menu" })).toHaveAttribute("href", "/b/Q1-LELOI/menu");
    expect(tabs.getByRole("link", { name: "Tài khoản" })).toHaveAttribute("href", "/account");
  });
});

describe("Menu — cart button (D3a screen 2, FE #82)", () => {
  afterEach(() => localStorage.clear());

  it("shows Giỏ hàng · n món with the server's subtotal while this Branch's cart has items", async () => {
    const line = (ref: string, variantId: string, quantity: number) => ({
      ref,
      productId: "p-hot",
      productSlug: "matcha-latte-nong",
      variantId,
      optionItemIds: [],
      note: null,
      quantity,
      label: { productName: "Matcha latte nóng", variantName: "M", options: [], imageUrl: null },
    });
    localStorage.setItem(cartKey("b-q1"), JSON.stringify({ v: 1, lines: [line("l-1", "v-m", 2), line("l-2", "v-l", 1)] }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: Request) => {
        const path = new URL(input.url).pathname;
        const session = signedOutAnswer(new URL(input.url));
        if (session) return session;
        if (path.endsWith("/catalog/resolve")) {
          return Response.json({
            fingerprint: "f",
            lines: [
              { ref: "l-1", valid: true, normalizedOptionItemIds: [], unitPrice: 55000, lineTotal: 110000, issues: [] },
              { ref: "l-2", valid: true, normalizedOptionItemIds: [], unitPrice: 65000, lineTotal: 65000, issues: [] },
            ],
          });
        }
        return path.endsWith("/menu") ? Response.json(aMenu()) : Response.json({ items: [branch] });
      }),
    );

    renderPage(await MenuPage(params("Q1-LELOI")));

    const button = await screen.findByRole("link", { name: /^Giỏ hàng · 3 món 175\.000\s₫$/ });
    expect(button).toHaveAttribute("href", "/b/Q1-LELOI/cart");
  });

  it("shows no cart button for an empty cart", async () => {
    serve(() => Response.json(aMenu()));
    renderPage(await MenuPage(params("Q1-LELOI")));
    expect(screen.queryByRole("link", { name: /^Giỏ hàng/ })).not.toBeInTheDocument();
  });
});
