import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Me } from "../../../lib/scope";
import { json, problem } from "../../../test/fake-api";
import { owner, renderAdmin } from "../../branch/test/render-admin";
import { aCouponCode, aPromotion, codePage, promotionResponse } from "../test/promotions";

const marketer: Me = { ...owner, storePermissions: [...owner.storePermissions, "PROMOTION_VIEW", "PROMOTION_MANAGE"] };
const viewer: Me = { ...owner, storePermissions: ["PROMOTION_VIEW"] };

const codes = [
  aCouponCode(),
  aCouponCode({ codeId: "cc-2", code: "HAYI10", redeemedCount: 7 }),
  aCouponCode({ codeId: "cc-3", code: "BANMOI", redeemedCount: 0, createdAt: "2026-12-18T07:30:00Z" }),
];

function taken(index: number) {
  return new Response(
    JSON.stringify({
      type: "about:blank",
      title: "COUPON_CODE_TAKEN",
      status: 409,
      code: "COUPON_CODE_TAKEN",
      errors: [{ field: `codes[${index}]`, code: "TAKEN" }],
    }),
    { status: 409, headers: { "Content-Type": "application/problem+json" } },
  );
}

type Handlers = Parameters<typeof renderAdmin>[1];

function open(path: string, handlers: Handlers = {}, me: Me = marketer) {
  const queries: URLSearchParams[] = [];
  const list = handlers["GET /promotions/pr-1/coupon-codes"] ?? (() => codePage(codes));
  const app = renderAdmin(
    path,
    {
      "GET /promotions/pr-1": () => promotionResponse(aPromotion()),
      ...handlers,
      "GET /promotions/pr-1/coupon-codes": (body, request) => {
        queries.push(new URL(request.url).searchParams);
        return list(body, request);
      },
    },
    me,
  );
  return { ...app, queries };
}

describe("Coupon codes (D3o screen 63)", () => {
  it("lists the codes of a coupon Promotion, reached from its tab", async () => {
    const { user } = open("/promotions/pr-1");
    const tab = await screen.findByRole("link", { name: /Mã coupon/ });
    await waitFor(() => expect(tab).toHaveTextContent("Mã coupon: 3"));
    expect(screen.getByRole("link", { name: "Tổng quan" })).toHaveAttribute("aria-current", "page");
    await user.click(tab);

    const table = await screen.findByRole("table", { name: "Mã coupon của khuyến mãi, cũ nhất trước" });
    const [, first, , third] = within(table).getAllByRole("row");
    expect(first).toHaveTextContent("FIRST10");
    expect(first).toHaveTextContent("15/12/2026 09:12");
    expect(first).toHaveTextContent("121");
    expect(first).toHaveTextContent("Dùng được");
    expect(third).toHaveTextContent("18/12/2026 14:30");
    expect(screen.getByRole("link", { name: /Mã coupon/ })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Tổng quan" })).not.toHaveAttribute("aria-current");
    expect(screen.getByText("1–3 trong 3 mã")).toBeInTheDocument();
  });

  it("has no codes tab for an automatic Promotion", async () => {
    open("/promotions/pr-1/coupons", { "GET /promotions/pr-1": () => promotionResponse(aPromotion({ activationType: "AUTOMATIC" })) });
    expect(await screen.findByText(/Khuyến mãi này tự áp nên không có mã coupon/)).toBeInTheDocument();
    const tabs = screen.getByRole("navigation", { name: "Phần của khuyến mãi" });
    expect(within(tabs).queryByRole("link", { name: /Mã coupon/ })).not.toBeInTheDocument();
    expect(within(tabs).getByRole("link", { name: "Lượt dùng" })).toBeInTheDocument();
  });

  it("filters by status and pages, through the query and the URL", async () => {
    const { user, queries, router } = open("/promotions/pr-1/coupons", {
      "GET /promotions/pr-1/coupon-codes": (_, request) => {
        const page = Number(new URL(request.url).searchParams.get("page"));
        return codePage(page === 1 ? [aCouponCode({ codeId: "cc-21", code: "LAST21" })] : codes, { number: page, totalItems: 21, totalPages: 2 });
      },
    });
    await screen.findByText("1–3 trong 21 mã");
    await user.click(screen.getByRole("button", { name: "Trang sau" }));
    expect(await screen.findByText("LAST21")).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ page: 1 });

    await user.selectOptions(screen.getByLabelText("Trạng thái"), "Đã tắt");
    expect(screen.getByRole("option", { name: "Đang dùng được" })).toBeInTheDocument();
    await waitFor(() => expect(queries.at(-1)?.get("status")).toBe("DISABLED"));
    expect(queries.at(-1)?.get("page")).toBe("0");
    expect(router.state.location.search).toEqual({ status: "DISABLED" });
  });

  it("searches by the start of the code through `q` and the URL, back on the first page", async () => {
    const { user, queries, router } = open("/promotions/pr-1/coupons?page=1&status=ACTIVE", {
      "GET /promotions/pr-1/coupon-codes": (_, request) => {
        const q = new URL(request.url).searchParams.get("q") ?? "";
        const shown = codes.filter((c) => c.code.startsWith(q.toUpperCase()));
        return codePage(shown, { totalItems: shown.length, totalPages: shown.length ? 1 : 0 });
      },
    });
    const search = await screen.findByRole("searchbox", { name: "Tìm mã" });
    await user.type(search, " hay");

    await waitFor(() => expect(queries.at(-1)?.get("q")).toBe("hay"));
    expect(queries.at(-1)?.get("status")).toBe("ACTIVE");
    expect(queries.at(-1)?.get("page")).toBe("0");
    expect(router.state.location.search).toEqual({ status: "ACTIVE", q: "hay" });
    expect(await screen.findByText("1–1 trong 1 mã")).toBeInTheDocument();
    expect(screen.getByRole("table")).toHaveTextContent("HAYI10");
  });

  it("keeps the search of the URL and offers to clear it when nothing matches", async () => {
    const { user, router } = open("/promotions/pr-1/coupons?q=zzz", {
      "GET /promotions/pr-1/coupon-codes": (_, request) =>
        new URL(request.url).searchParams.get("q") ? codePage([]) : codePage(codes),
    });
    expect(await screen.findByRole("searchbox", { name: "Tìm mã" })).toHaveValue("zzz");
    expect(await screen.findByText("Không có mã nào bắt đầu bằng “zzz”.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Xoá tìm kiếm" }));
    expect(await screen.findByRole("table")).toHaveTextContent("FIRST10");
    expect(screen.getByRole("searchbox", { name: "Tìm mã" })).toHaveValue("");
    expect(router.state.location.search).toEqual({});
  });

  it("names the status in the no-match text when one is set, and clearing keeps it", async () => {
    const { user, router } = open("/promotions/pr-1/coupons?status=DISABLED&q=HAY", {
      "GET /promotions/pr-1/coupon-codes": (_, request) =>
        new URL(request.url).searchParams.get("q") ? codePage([]) : codePage([{ ...codes[2]!, status: "DISABLED" }]),
    });
    expect(await screen.findByText("Không có mã nào bắt đầu bằng “HAY” ở trạng thái “Đã tắt”.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Xoá tìm kiếm" }));
    expect(await screen.findByRole("table")).toHaveTextContent("BANMOI");
    expect(router.state.location.search).toEqual({ status: "DISABLED" });
  });

  it("adds typed codes in upper case, and shows the created count", async () => {
    const bodies: unknown[] = [];
    const keys: (string | null)[] = [];
    const { user } = open("/promotions/pr-1/coupons", {
      "POST /promotions/pr-1/coupon-codes": (body, request) => {
        bodies.push(body);
        keys.push(request.headers.get("Idempotency-Key"));
        return json({ items: [aCouponCode({ codeId: "cc-9", code: "BANMOI2", redeemedCount: 0 })] }, 201);
      },
    });
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: "Thêm mã…" }));
    const dialog = await screen.findByRole("dialog", { name: "Thêm mã coupon" });
    await user.type(within(dialog).getByLabelText("Mã, mỗi dòng một mã"), " banmoi2 {Enter}");
    await user.click(within(dialog).getByRole("button", { name: "Thêm mã" }));

    expect(await screen.findByText("Đã thêm 1 mã. Mã mới nằm ở cuối danh sách.")).toBeInTheDocument();
    expect(bodies).toEqual([{ codes: ["BANMOI2"] }]);
    expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("checks typed codes before sending them", async () => {
    let sent = 0;
    const { user } = open("/promotions/pr-1/coupons", {
      "POST /promotions/pr-1/coupon-codes": () => (sent++, json({ items: [] }, 201)),
    });
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: "Thêm mã…" }));
    const dialog = await screen.findByRole("dialog", { name: "Thêm mã coupon" });
    const field = within(dialog).getByLabelText("Mã, mỗi dòng một mã");
    await user.type(field, "HAYI20{Enter}hayi20");
    await user.click(within(dialog).getByRole("button", { name: "Thêm mã" }));

    expect(field).toHaveAccessibleDescription("Mã HAYI20 nhập hai lần. Bỏ bớt một dòng.");
    expect(field).toHaveFocus();
    expect(sent).toBe(0);
  });

  it("shows `409 COUPON_CODE_TAKEN` on the code that was rejected, then sends again with a new key", async () => {
    const keys: (string | null)[] = [];
    const { user } = open("/promotions/pr-1/coupons", {
      "POST /promotions/pr-1/coupon-codes": (body, request) => {
        keys.push(request.headers.get("Idempotency-Key"));
        return keys.length === 1 ? taken(1) : json({ items: [aCouponCode({ codeId: "cc-9", code: "BANMOI2" })] }, 201);
      },
    });
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: "Thêm mã…" }));
    const dialog = await screen.findByRole("dialog", { name: "Thêm mã coupon" });
    const field = within(dialog).getByLabelText("Mã, mỗi dòng một mã");
    await user.type(field, "BANMOI2{Enter}HAYI10");
    await user.click(within(dialog).getByRole("button", { name: "Thêm mã" }));

    await waitFor(() =>
      expect(field).toHaveAccessibleDescription("Mã HAYI10 đã có (ở khuyến mãi này hoặc khuyến mãi khác). Bỏ mã đó rồi lưu lại."),
    );
    expect(field).toHaveFocus();

    await user.clear(field);
    await user.type(field, "BANMOI2");
    await user.click(within(dialog).getByRole("button", { name: "Thêm mã" }));
    expect(await screen.findByText("Đã thêm 1 mã. Mã mới nằm ở cuối danh sách.")).toBeInTheDocument();
    expect(keys[1]).not.toBe(keys[0]);
  });

  it("says to send again after `409 CONCURRENT_MODIFICATION`", async () => {
    const { user } = open("/promotions/pr-1/coupons", {
      "POST /promotions/pr-1/coupon-codes": () => problem(409, "CONCURRENT_MODIFICATION"),
    });
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: "Sinh hàng loạt…" }));
    const dialog = await screen.findByRole("dialog", { name: "Sinh mã hàng loạt" });
    await user.click(within(dialog).getByRole("button", { name: "Sinh 100 mã" }));
    expect(await within(dialog).findByText("Có người khác đang thêm mã cùng lúc. Bấm lưu lại lần nữa.")).toBeInTheDocument();
  });

  it("says to send again when a code was taken by a request at the same time", async () => {
    const { user } = open("/promotions/pr-1/coupons", {
      "POST /promotions/pr-1/coupon-codes": () =>
        new Response(
          JSON.stringify({ type: "about:blank", title: "", status: 409, code: "COUPON_CODE_TAKEN", errors: [{ field: "codes", code: "TAKEN" }] }),
          { status: 409, headers: { "Content-Type": "application/problem+json" } },
        ),
    });
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: "Thêm mã…" }));
    const dialog = await screen.findByRole("dialog", { name: "Thêm mã coupon" });
    const field = within(dialog).getByLabelText("Mã, mỗi dòng một mã");
    await user.type(field, "BANMOI2");
    await user.click(within(dialog).getByRole("button", { name: "Thêm mã" }));
    expect(await within(dialog).findByText("Có mã vừa được thêm ở nơi khác cùng lúc. Bấm lưu lại lần nữa.")).toBeInTheDocument();
    expect(field).toHaveAccessibleDescription("Tối đa 500 mã mỗi lần. Mã trùng với mã đã có sẽ bị báo lại.");
  });

  it("generates a batch and shows how many were created", async () => {
    const bodies: unknown[] = [];
    const { user } = open("/promotions/pr-1/coupons", {
      "POST /promotions/pr-1/coupon-codes": (body) => {
        bodies.push(body);
        const items = Array.from({ length: 500 }, (_, i) => aCouponCode({ codeId: `g-${i}`, code: `HY${i}` }));
        return json({ items }, 201);
      },
    });
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: "Sinh hàng loạt…" }));
    const dialog = await screen.findByRole("dialog", { name: "Sinh mã hàng loạt" });
    const count = within(dialog).getByLabelText("Số lượng");
    await user.clear(count);
    await user.type(count, "50000");
    await user.type(within(dialog).getByLabelText("Tiền tố (tuỳ chọn)"), "hy");
    expect(within(dialog).getByText("HY7K2M9QXA")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Sinh mã" }));
    expect(count).toHaveAccessibleDescription("Nhập số từ 1 đến 5.000.");
    expect(count).toHaveFocus();
    expect(bodies).toEqual([]);

    await user.clear(count);
    await user.type(count, "500");
    expect(count).toHaveAccessibleDescription("Tối đa 5.000.");
    await user.click(within(dialog).getByRole("button", { name: "Sinh 500 mã" }));
    expect(await screen.findByText("Đã sinh 500 mã dạng HY + 8 ký tự. Mã mới nằm ở cuối danh sách.")).toBeInTheDocument();
    expect(bodies).toEqual([{ generate: { count: 500, prefix: "HY", length: 8 } }]);
  });

  it("disables a code after a confirmation", async () => {
    let disabled = false;
    const { user } = open("/promotions/pr-1/coupons", {
      "GET /promotions/pr-1/coupon-codes": () =>
        codePage(disabled ? [codes[0]!, codes[1]!, { ...codes[2]!, status: "DISABLED" }] : codes),
      "POST /promotions/pr-1/coupon-codes/cc-3/disable": () => {
        disabled = true;
        return json({ ...codes[2]!, status: "DISABLED" });
      },
    });
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: "Tắt mã BANMOI" }));
    const dialog = await screen.findByRole("dialog", { name: "Tắt mã BANMOI?" });
    await user.click(within(dialog).getByRole("button", { name: "Tắt mã" }));

    expect(await screen.findByText("Đã tắt mã BANMOI. Khách nhập mã này sẽ thấy “Mã không hợp lệ”.")).toBeInTheDocument();
    const row = (await within(screen.getByRole("table")).findByText("Đã tắt")).closest("tr")!;
    expect(row).toHaveTextContent("BANMOI");
    expect(within(row).queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows no actions to a viewer", async () => {
    open("/promotions/pr-1/coupons", {}, viewer);
    await screen.findByRole("table");
    expect(screen.queryByRole("button", { name: "Thêm mã…" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Tắt mã/ })).not.toBeInTheDocument();
  });

  it("shows no actions on an archived Promotion", async () => {
    open("/promotions/pr-1/coupons", { "GET /promotions/pr-1": () => promotionResponse(aPromotion({ status: "ARCHIVED" })) });
    await screen.findByRole("table");
    expect(screen.queryByRole("button", { name: "Sinh hàng loạt…" })).not.toBeInTheDocument();
  });
});
