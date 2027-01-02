import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Me } from "../../../lib/scope";
import { json, noContent, problem } from "../../../test/fake-api";
import { owner, renderAdmin } from "../../branch/test/render-admin";
import { aPromotion, promotionResponse } from "../test/promotions";
import { anEntry } from "../test/usages";
import type { PromotionUsageEntry } from "../usages";

const overrider: Me = { ...owner, storePermissions: [...owner.storePermissions, "PROMOTION_VIEW", "PROMOTION_OVERRIDE"] };
const viewer: Me = { ...owner, storePermissions: ["PROMOTION_VIEW"] };

const restoreRoute = "POST /promotions/pr-1/usages/o-1/restore";

function usagePage(items: PromotionUsageEntry[], { number = 0, totalItems = items.length, totalPages = items.length ? 1 : 0 } = {}) {
  return json({ items, page: { number, size: 20, totalItems, totalPages } });
}

const restoredByCancel = anEntry({
  usageId: "u-2",
  action: "RESTORE",
  source: "ORDER_CANCEL",
  restorable: false,
  order: { orderId: "o-2", orderCode: "HY261227K8P2D" },
});
const consumedBefore = anEntry({ usageId: "u-3", restorable: false, order: { orderId: "o-2", orderCode: "HY261227K8P2D" } });

type Handlers = Parameters<typeof renderAdmin>[1];

function open(path: string, handlers: Handlers = {}, me: Me = overrider) {
  const pages: string[] = [];
  const list = handlers["GET /promotions/pr-1/usages"] ?? (() => usagePage([anEntry(), restoredByCancel, consumedBefore]));
  const app = renderAdmin(
    path,
    {
      "GET /promotions/pr-1": () => promotionResponse(aPromotion()),
      "GET /promotions/pr-1/coupon-codes": () => json({ items: [], page: { number: 0, size: 20, totalItems: 0, totalPages: 0 } }),
      ...handlers,
      "GET /promotions/pr-1/usages": (body, request) => {
        pages.push(new URL(request.url).searchParams.get("page") ?? "");
        return list(body, request);
      },
    },
    me,
  );
  return { ...app, pages };
}

async function logRows() {
  const table = await screen.findByRole("table", { name: "Nhật ký dùng và trả lại lượt, mới nhất trước" });
  return within(table).getAllByRole("row").slice(1);
}

describe("Usage log (D3o screen 64, API 11 §1.2)", () => {
  it("lists uses and restores, newest first, reached from its tab", async () => {
    const { user } = open("/promotions/pr-1");
    await user.click(await screen.findByRole("link", { name: "Lượt dùng" }));

    const [first, second, third] = await logRows();
    expect(first).toHaveTextContent("28/12/2026 12:10");
    expect(within(first!).getByRole("link", { name: "HY261228Q4M7T" })).toHaveAttribute("href", "/branches/b-td/orders/o-1");
    expect(first).toHaveTextContent("Chị My · 097****302");
    expect(first).toHaveTextContent("Thủ Đức · Võ Văn Ngân");
    expect(first).toHaveTextContent("FIRST10");
    expect(first).toHaveTextContent(/9\.500\s₫/);
    expect(first).toHaveTextContent("Dùng lượt");
    expect(second).toHaveTextContent("Trả lại · đơn huỷ");
    expect(second).toHaveTextContent("Hệ thống");
    expect(within(third!).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Lượt dùng" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByText("1–3 trong 3 dòng")).toBeInTheDocument();
    expect(screen.getByText(/Đơn huỷ được trả lại lượt theo chính sách/)).toBeInTheDocument();
  });

  it("offers “Trả lại lượt” only on a restorable row, and only with PROMOTION_OVERRIDE", async () => {
    open("/promotions/pr-1/usages");
    const [first, second] = await logRows();
    expect(within(first!).getByRole("button", { name: "Trả lại lượt của đơn HY261228Q4M7T" })).toBeInTheDocument();
    expect(within(second!).queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows no action column to a viewer", async () => {
    open("/promotions/pr-1/usages", {}, viewer);
    const [first] = await logRows();
    expect(within(first!).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Thao tác" })).not.toBeInTheDocument();
  });

  it("pages through the URL", async () => {
    const { user, pages, router } = open("/promotions/pr-1/usages", {
      "GET /promotions/pr-1/usages": (_, request) => {
        const page = Number(new URL(request.url).searchParams.get("page"));
        return usagePage(page === 1 ? [consumedBefore] : [anEntry()], { number: page, totalItems: 21, totalPages: 2 });
      },
    });
    await logRows();
    await user.click(screen.getByRole("button", { name: "Trang sau" }));
    expect(await screen.findByText("21–21 trong 21 dòng")).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ page: 1 });
    expect(pages).toEqual(["0", "1"]);
  });

  it("gives a use back with a reason after the step-up, then reloads the log", async () => {
    let steppedUp = false;
    let restored = false;
    const { user, api } = open("/promotions/pr-1/usages", {
      "GET /promotions/pr-1/usages": () =>
        usagePage(
          restored
            ? [
                anEntry({
                  usageId: "u-9",
                  action: "RESTORE",
                  source: "MANUAL",
                  restorable: false,
                  restoredBy: { userId: "u-o", name: "Ngọc Hà" },
                  reason: "Món làm sai",
                }),
                anEntry({ restorable: false }),
              ]
            : [anEntry()],
        ),
      [restoreRoute]: () => {
        if (!steppedUp) return problem(403, "STEP_UP_REQUIRED");
        restored = true;
        return json(anEntry({ usageId: "u-9", action: "RESTORE", source: "MANUAL", restorable: false }));
      },
      "POST /auth/step-up": () => {
        steppedUp = true;
        return noContent();
      },
    });
    const [first] = await logRows();
    await user.click(within(first!).getByRole("button", { name: /Trả lại lượt/ }));
    const dialog = within(await screen.findByRole("dialog", { name: "Trả lại lượt cho đơn HY261228Q4M7T?" }));
    expect(dialog.getByText("Chị My")).toBeInTheDocument();
    expect(dialog.getByText(/9\.500\s₫ · mã/)).toBeInTheDocument();

    await user.click(dialog.getByRole("button", { name: "Trả lại lượt" }));
    expect(dialog.getByText("Ghi lý do trả lại lượt.")).toBeInTheDocument();
    expect(dialog.getByLabelText("Lý do (bắt buộc)")).toHaveFocus();
    expect(api.calls.some((c) => c.route === restoreRoute)).toBe(false);

    await user.type(dialog.getByLabelText("Lý do (bắt buộc)"), "  Món làm sai ");
    await user.click(dialog.getByRole("button", { name: "Trả lại lượt" }));
    await user.type(await screen.findByLabelText("Mã từ ứng dụng xác thực"), "482913");
    await user.click(screen.getByRole("button", { name: "Xác thực và tiếp tục" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Đã trả lại lượt của đơn HY261228Q4M7T. Khách dùng lại được mã; đơn giữ nguyên mức giảm.",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const bodies = api.calls.filter((c) => c.route === restoreRoute).map((c) => c.body);
    expect(bodies).toEqual([{ reason: "Món làm sai" }, { reason: "Món làm sai" }]);
    await waitFor(async () => expect((await logRows())[0]).toHaveTextContent("Trả lại tay"));
    expect((await logRows())[0]).toHaveTextContent("Ngọc Hà · “Món làm sai”");
  });

  it("closes, reloads and explains when the use was already given back elsewhere (404)", async () => {
    let gone = false;
    const { user } = open("/promotions/pr-1/usages", {
      "GET /promotions/pr-1/usages": () => usagePage([anEntry({ restorable: !gone })]),
      [restoreRoute]: () => {
        gone = true;
        return problem(404, "PROMOTION_USAGE_NOT_FOUND");
      },
    });
    const [first] = await logRows();
    await user.click(within(first!).getByRole("button", { name: /Trả lại lượt/ }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByLabelText("Lý do (bắt buộc)"), "Khách khiếu nại");
    await user.click(dialog.getByRole("button", { name: "Trả lại lượt" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Đơn này không còn lượt nào để trả lại (có thể vừa được trả ở nơi khác). Đã tải lại nhật ký.",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(async () => expect(within((await logRows())[0]!).queryByRole("button")).not.toBeInTheDocument());
  });

  it("keeps the dialog open when the step-up is cancelled", async () => {
    const { user } = open("/promotions/pr-1/usages", { [restoreRoute]: () => problem(403, "STEP_UP_REQUIRED") });
    const [first] = await logRows();
    await user.click(within(first!).getByRole("button", { name: /Trả lại lượt/ }));
    const dialog = await screen.findByRole("dialog", { name: /^Trả lại lượt cho đơn/ });
    await user.type(within(dialog).getByLabelText("Lý do (bắt buộc)"), "Khách khiếu nại");
    await user.click(within(dialog).getByRole("button", { name: "Trả lại lượt" }));
    await user.click(await screen.findByRole("button", { name: "Hủy" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Cần xác thực lại để trả lại lượt. Bấm “Trả lại lượt” để thử lại.");
  });

  it("says when no Order has used the Promotion yet", async () => {
    open("/promotions/pr-1/usages", { "GET /promotions/pr-1/usages": () => usagePage([]) });
    expect(await screen.findByText("Chưa có đơn nào dùng khuyến mãi này.")).toBeInTheDocument();
  });
});
