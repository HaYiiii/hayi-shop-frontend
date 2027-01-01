import type { BackofficeComponents } from "@hayi/api-client";
import { todayInBranch } from "@hayi/domain-utils";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../../../lib/scope";
import { json, problem } from "../../../test/fake-api";
import { aBranch, owner, renderAdmin } from "../../branch/test/render-admin";

type Summary = BackofficeComponents["schemas"]["ExpenseSummary"];

const viewer: Me = { ...owner, storePermissions: ["BRANCH_VIEW", "EXPENSE_VIEW"] };

const aSummary = (overrides: Partial<Summary> = {}): Summary => ({
  month: "2026-12",
  cashCollected: 48_650_000,
  refunded: 150_000,
  income: 48_500_000,
  expenseTotal: 21_375_000,
  byCategory: [
    { category: "SERVICE", amount: 14_145_000 },
    { category: "INGREDIENT", amount: 7_230_000 },
  ],
  net: 27_125_000,
  ...overrides,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function open(path = "/expenses/summary?month=2026-12", answer: () => Response | Promise<Response> = () => json(aSummary())) {
  const queries: URLSearchParams[] = [];
  const app = renderAdmin(
    path,
    {
      "GET /branches": () => json({ items: [aBranch()] }),
      "GET /expenses": () => json({ items: [], page: { number: 0, size: 20, totalItems: 0, totalPages: 0 } }),
      "GET /expenses/summary": (_body, request) => {
        queries.push(new URL(request.url).searchParams);
        return answer();
      },
    },
    viewer,
  );
  return { ...app, queries };
}

const card = (name: string) => screen.getByRole("region", { name });

describe("Monthly summary (D3n screen 56)", () => {
  it("shows the server's income, expense, what is left and the categories", async () => {
    open();

    expect(await screen.findByRole("region", { name: "Thu" })).toHaveTextContent(/48\.500\.000\s₫/);
    expect(card("Thu")).toHaveTextContent(/Đã thu 48\.650\.000\s₫ − đã hoàn 150\.000\s₫/);
    expect(card("Chi")).toHaveTextContent(/21\.375\.000\s₫/);
    expect(card("Còn lại")).toHaveTextContent(/27\.125\.000\s₫/);
    const rows = within(card("Chi theo loại")).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent?.replace(/\s/g, " "))).toEqual([
      "Nguyên liệu7.230.000 ₫",
      "Vật dụng0 ₫",
      "Thiết bị0 ₫",
      "Dịch vụ14.145.000 ₫",
      "Nhân công0 ₫",
      "Khác0 ₫",
    ]);
    expect(screen.getByText("Đây là dòng tiền trong tháng, không phải lợi nhuận kế toán hay giá vốn từng món.")).toBeInTheDocument();
    expect(screen.queryByText(/lãi|Lợi nhuận:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/chi chung toàn quán không được tính/)).not.toBeInTheDocument();
  });

  it("is a tab of Sổ chi, starting at the shop's current month", async () => {
    const { user, queries, router } = open("/expenses");

    await user.click(await screen.findByRole("link", { name: "Tổng hợp tháng" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/expenses/summary"));
    expect(await screen.findByLabelText("Tháng")).toHaveValue(todayInBranch().slice(0, 7));
    expect(queries[0]?.get("month")).toBe(todayInBranch().slice(0, 7));
    expect(screen.getByRole("link", { name: "Tổng hợp tháng" })).toHaveAttribute("aria-current", "page");
  });

  it("asks for the chosen month and Branch, and says shop-wide expenses are left out", async () => {
    const { user, queries, router } = open();
    await screen.findByRole("region", { name: "Thu" });

    fireEvent.change(screen.getByLabelText("Tháng"), { target: { value: "2026-11" } });
    await user.selectOptions(screen.getByLabelText("Chi nhánh"), "Quận 1 · Lê Lợi");

    await waitFor(() => expect(Object.fromEntries(queries.at(-1) ?? [])).toEqual({ month: "2026-11", branchId: "b-q1" }));
    expect(router.state.location.search).toEqual({ month: "2026-11", branchId: "b-q1" });
    expect(await screen.findByText(/khoản chi chung toàn quán không được tính hay phân bổ/)).toBeInTheDocument();
  });

  it("never shows the previous numbers under a new filter while they load", async () => {
    let hold = false;
    const { user } = open(undefined, () => (hold ? new Promise<Response>(() => {}) : json(aSummary())));
    await screen.findByRole("region", { name: "Thu" });

    hold = true;
    await user.selectOptions(screen.getByLabelText("Chi nhánh"), "Quận 1 · Lê Lợi");

    expect(await screen.findByRole("status", { name: "Đang tính tổng hợp…" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Thu" })).not.toBeInTheDocument();
  });

  it("spells out a month that spent more than it took", async () => {
    open(undefined, () => json(aSummary({ net: -3_325_000 })));

    expect(await screen.findByRole("region", { name: "Còn lại" })).toHaveTextContent(/-3\.325\.000\s₫/);
    expect(card("Còn lại")).toHaveTextContent("Chi nhiều hơn thu");
  });

  it("says when the month has no expense", async () => {
    open(undefined, () => json(aSummary({ expenseTotal: 0, byCategory: [], net: 48_500_000 })));

    expect(await screen.findByText("Tháng này chưa ghi khoản chi nào.")).toBeInTheDocument();
  });

  it("offers a retry when the summary cannot be computed", async () => {
    let fail = true;
    const { user } = open(undefined, () => (fail ? problem(500, "INTERNAL_ERROR") : json(aSummary())));

    expect(await screen.findByText("Chưa tính được tổng hợp.")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByRole("region", { name: "Thu" })).toBeInTheDocument();
  });
});
