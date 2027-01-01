import { formatVnd, todayInBranch } from "@hayi/domain-utils";
import { Button, Field, Skeleton, cn } from "@hayi/ui";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useId } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { useWorkspace } from "../../../lib/workspace";
import { type ExpenseSummaryData, expenseSummaryQuery } from "../api/expenses";
import { categories, categoryLabel } from "../expense";
import { DateFilter } from "./date-filter";
import { branchOptionsOf } from "./expense-fields";
import { ExpensePage } from "./expense-page";

export interface SummaryFilters {
  /** `yyyy-MM`; left out for the shop's current month. */
  month?: string | undefined;
  branchId?: string | undefined;
}

interface ExpenseSummaryProps {
  filters: SummaryFilters;
  onFiltersChange: (filters: SummaryFilters) => void;
}

/** D3n screens 56 and 59: one month's cash in and out. Every number comes from the server (API 18 §2). */
export function ExpenseSummary({ filters, onFiltersChange }: ExpenseSummaryProps) {
  const api = useApi();
  const { branches } = useWorkspace();
  const month = filters.month ?? todayInBranch().slice(0, 7);
  // No previous data as a placeholder: money of another month or Branch must never sit under the new filter.
  const { data, error, refetch, isFetching } = useQuery(expenseSummaryQuery(api, month, filters.branchId));

  const branchOptions = branchOptionsOf(branches);
  const { branchId } = filters;
  // The URL's Branch stays chosen even when its name is not known, so the totals are never mistaken for all of them.
  const unnamed = branchId !== undefined && !branchOptions.some((b) => b.branchId === branchId);

  return (
    <ExpensePage>
      <form aria-label="Chọn kỳ tổng hợp" className="flex flex-wrap items-end gap-3 *:w-48 max-md:*:w-full" onSubmit={(e) => e.preventDefault()}>
        <DateFilter type="month" label="Tháng" name="month" value={month} onChange={(next) => onFiltersChange({ ...filters, month: next })} />
        <Field.Root>
          <Field.Label>Chi nhánh</Field.Label>
          <Field.Select
            name="branchId"
            value={filters.branchId ?? ""}
            onChange={(e) => onFiltersChange({ ...filters, branchId: e.target.value || undefined })}
          >
            <option value="">Tất cả</option>
            {unnamed ? <option value={branchId}>Chi nhánh đã chọn</option> : null}
            {branchOptions.map((b) => (
              <option key={b.branchId} value={b.branchId}>
                {b.name}
              </option>
            ))}
          </Field.Select>
          {branches === "failed" ? <Field.Hint>Chưa tải được danh sách chi nhánh.</Field.Hint> : null}
        </Field.Root>
      </form>

      {errorCode(error) === "PERMISSION_DENIED" ? (
        <FormAlert tone="danger">Bạn không có quyền xem Sổ chi.</FormAlert>
      ) : error ? (
        <div className="grid justify-items-start gap-2">
          <FormAlert tone="danger">Chưa tính được tổng hợp.</FormAlert>
          <Button variant="outline" busy={isFetching} onClick={() => void refetch()}>
            Thử lại
          </Button>
        </div>
      ) : !data ? (
        <div role="status" aria-label="Đang tính tổng hợp…">
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <Totals summary={data} byBranch={filters.branchId !== undefined} />
      )}
    </ExpensePage>
  );
}

function Totals({ summary, byBranch }: { summary: ExpenseSummaryData; byBranch: boolean }) {
  const short = summary.net < 0;
  return (
    <div aria-live="polite" className="grid gap-4">
      <div className="grid gap-4 md:grid-cols-3">
        <Card title="Thu">
          <Amount value={summary.income} />
          <p className="text-label font-normal text-ink-muted">
            Đã thu {formatVnd(summary.cashCollected)} − đã hoàn {formatVnd(summary.refunded)}
          </p>
        </Card>
        <Card title="Chi">
          <Amount value={summary.expenseTotal} />
          <p className="text-label font-normal text-ink-muted">Khoản đang tính, theo ngày chi</p>
        </Card>
        <Card title="Còn lại">
          <Amount value={summary.net} className={cn(short && "text-danger")} />
          <p className="text-label font-normal text-ink-muted">{short ? "Chi nhiều hơn thu" : "Thu − Chi"}</p>
        </Card>
      </div>
      {byBranch ? (
        <FormAlert tone="warning">Đang xem một chi nhánh: khoản chi chung toàn quán không được tính hay phân bổ.</FormAlert>
      ) : null}
      <Card title="Chi theo loại">
        {summary.byCategory.length === 0 ? (
          <p className="text-body text-ink-muted">Tháng này chưa ghi khoản chi nào.</p>
        ) : (
          <ByCategory summary={summary} />
        )}
      </Card>
      <p className="text-label font-normal text-ink-muted">Đây là dòng tiền trong tháng, không phải lợi nhuận kế toán hay giá vốn từng món.</p>
    </div>
  );
}

/** Every category in the fixed order; the API leaves out the ones with no expense. */
function ByCategory({ summary }: { summary: ExpenseSummaryData }) {
  return (
    <ul className="m-0 grid list-none gap-2 p-0">
      {categories.map((category) => {
        const amount = summary.byCategory.find((c) => c.category === category)?.amount ?? 0;
        return (
          <li key={category} className="grid grid-cols-[110px_minmax(0,1fr)_auto] items-center gap-3 text-body">
            <span>{categoryLabel[category]}</span>
            <span aria-hidden="true" className="h-2 overflow-hidden rounded-pill bg-sunken max-md:invisible">
              {/* Only the bar's length is worked out here, never an amount. */}
              <span className="block h-full bg-matcha-700" style={{ width: `${summary.expenseTotal ? (amount / summary.expenseTotal) * 100 : 0}%` }} />
            </span>
            <span className="text-right font-semibold tabular-nums">{formatVnd(amount)}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid content-start gap-2 rounded-lg border border-line bg-paper p-4">
      <h2 id={id} className="text-label text-ink-muted">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Amount({ value, className }: { value: number; className?: string }) {
  return <p className={cn("text-heading-lg font-semibold break-words tabular-nums", className)}>{formatVnd(value)}</p>;
}
