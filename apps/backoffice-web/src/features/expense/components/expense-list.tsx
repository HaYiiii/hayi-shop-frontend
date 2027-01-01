import { formatIsoDate, formatVnd } from "@hayi/domain-utils";
import { Button, Dialog, Field, Skeleton, StatusBadge, Table, cn } from "@hayi/ui";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import type { BranchNames } from "../../../lib/scope";
import { useWorkspace } from "../../../lib/workspace";
import { type Expense, PAGE_SIZE, expensesQuery } from "../api/expenses";
import { type ExpenseFilters, categories, categoryLabel, statusLabel, statuses } from "../expense";
import { ExpenseChangeDialog, type ExpenseChange, canEdit, canVoid } from "./expense-change-dialog";
import { ExpenseCreateDialog } from "./expense-create-dialog";
import { branchName, type BranchOption, branchOptionsOf } from "./expense-fields";

interface ExpenseListProps {
  /** From the URL. */
  filters: ExpenseFilters;
  onFiltersChange: (filters: ExpenseFilters) => void;
}

/** D3n screens 51, 52 and 57: the shop's ledger, newest first. Totals are the monthly summary's, never added here. */
export function ExpenseList({ filters, onFiltersChange }: ExpenseListProps) {
  const api = useApi();
  const { me, branches } = useWorkspace();
  const canRecord = me.storePermissions.includes("EXPENSE_MANAGE");
  const [recording, setRecording] = useState(false);
  const { data, error, refetch, isFetching } = useQuery({
    ...expensesQuery(api, filters),
    placeholderData: keepPreviousData,
  });
  const [change, setChange] = useState<ExpenseChange | null>(null);
  const branchOptions = branchOptionsOf(branches);
  const filtered = Object.entries(filters).some(([key, value]) => key !== "page" && value !== undefined);
  const clear = () => onFiltersChange({});

  return (
    <Dialog.Root open={recording} onOpenChange={setRecording}>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-heading-lg text-balance">Sổ chi</h1>
        <span className="text-body text-ink-muted">Tiền quán đã chi</span>
        {canRecord ? (
          <Dialog.Trigger asChild>
            <Button className="ml-auto max-md:fixed max-md:inset-x-4 max-md:bottom-4 max-md:z-10 max-md:h-control-touch">
              Thêm khoản chi
            </Button>
          </Dialog.Trigger>
        ) : null}
      </div>

      <Filters filters={filters} branches={branchOptions} onFiltersChange={onFiltersChange} />

      {errorCode(error) === "PERMISSION_DENIED" ? (
        <FormAlert tone="danger">Bạn không có quyền xem Sổ chi.</FormAlert>
      ) : error ? (
        <div className="grid justify-items-start gap-2">
          <FormAlert tone="danger">Chưa tải được Sổ chi. Kiểm tra mạng rồi thử lại.</FormAlert>
          <Button variant="outline" busy={isFetching} onClick={() => void refetch()}>
            Thử lại
          </Button>
        </div>
      ) : !data ? (
        <div role="status" aria-label="Đang tải khoản chi…">
          <Skeleton className="h-60 w-full" />
        </div>
      ) : data.page.totalItems === 0 ? (
        <div role="status" className="grid justify-items-center gap-3 rounded-lg border border-dashed border-line-strong bg-paper p-8 text-center">
          <h2 className="font-display text-heading-md text-balance">
            {filtered ? "Không có khoản chi khớp bộ lọc" : "Sổ chi còn trống"}
          </h2>
          <p className="max-w-[40ch] text-body text-ink-muted">
            {filtered ? "Đổi khoảng ngày hoặc bỏ bớt điều kiện." : "Ghi khoản đầu tiên: nguyên liệu, ly, tiền điện, lương…"}
          </p>
          {filtered ? (
            <Button variant="outline" onClick={clear}>
              Xoá bộ lọc
            </Button>
          ) : canRecord ? (
            <Dialog.Trigger asChild>
              <Button>Thêm khoản chi</Button>
            </Dialog.Trigger>
          ) : null}
        </div>
      ) : (
        <>
          <ExpenseTable expenses={data.items} branches={branches} canManage={canRecord} onChange={setChange} />
          <Pages
            shown={data.items.length}
            page={data.page.number}
            totalItems={data.page.totalItems}
            totalPages={data.page.totalPages}
            onPage={(page) => onFiltersChange({ ...filters, page: page || undefined })}
          />
        </>
      )}

      {/* Keeps the last row clear of the fixed button on a phone. */}
      {canRecord ? <div aria-hidden="true" className="h-12 md:hidden" /> : null}
      {change ? (
        <ExpenseChangeDialog change={change} branches={branchOptions} branchesFailed={branches === "failed"} onClose={() => setChange(null)} />
      ) : null}
      {recording ? <ExpenseCreateDialog branches={branchOptions} branchesFailed={branches === "failed"} onSaved={() => setRecording(false)} /> : null}
    </Dialog.Root>
  );
}

interface FiltersProps extends ExpenseListProps {
  branches: BranchOption[];
}

function Filters({ filters, branches, onFiltersChange }: FiltersProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const count = Object.entries(filters).filter(([key, value]) => key !== "page" && value !== undefined).length;
  // Any change of filter starts again at the first page.
  const set = (change: ExpenseFilters) => onFiltersChange({ ...filters, ...change, page: undefined });
  const pick = <T extends string>(options: readonly T[], value: string) => options.find((o) => o === value);

  return (
    <>
      <Button variant="outline" className="self-start md:hidden" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((o) => !o)}>
        {count ? `Bộ lọc (${count})` : "Bộ lọc"}
      </Button>
      <form
        id={panelId}
        aria-label="Lọc khoản chi"
        className={cn("flex flex-wrap items-end gap-3 *:w-40 max-md:*:w-full", !open && "max-md:hidden")}
        onSubmit={(event) => event.preventDefault()}
      >
        <DateFilter label="Từ ngày" name="from" max={filters.to} value={filters.from} onChange={(from) => set({ from })} />
        <DateFilter label="Đến ngày" name="to" min={filters.from} value={filters.to} onChange={(to) => set({ to })} />
        <Field.Root>
          <Field.Label>Loại</Field.Label>
          <Field.Select name="category" value={filters.category ?? ""} onChange={(e) => set({ category: pick(categories, e.target.value) })}>
            <option value="">Tất cả</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {categoryLabel[c]}
              </option>
            ))}
          </Field.Select>
        </Field.Root>
        <Field.Root>
          <Field.Label>Chi nhánh</Field.Label>
          <Field.Select name="branchId" value={filters.branchId ?? ""} onChange={(e) => set({ branchId: e.target.value || undefined })}>
            <option value="">Tất cả</option>
            {branches.map((b) => (
              <option key={b.branchId} value={b.branchId}>
                {b.name}
              </option>
            ))}
          </Field.Select>
        </Field.Root>
        <Field.Root>
          <Field.Label>Trạng thái</Field.Label>
          <Field.Select name="status" value={filters.status ?? ""} onChange={(e) => set({ status: pick(statuses, e.target.value) })}>
            <option value="">Tất cả</option>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {statusLabel[s]}
              </option>
            ))}
          </Field.Select>
        </Field.Root>
        {count ? (
          <Button type="button" variant="ghost" onClick={() => onFiltersChange({})}>
            Xoá bộ lọc
          </Button>
        ) : null}
      </form>
    </>
  );
}

interface DateFilterProps {
  label: string;
  name: string;
  value: string | undefined;
  min?: string | undefined;
  max?: string | undefined;
  onChange: (value: string | undefined) => void;
}

/**
 * Uncontrolled: the URL updates a render later, and writing the old value back would wipe the day, month and year
 * segments being typed. The field is only rewritten when the filter in the URL changes.
 */
function DateFilter({ label, value, onChange, ...limits }: DateFilterProps) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (input.current && input.current.value !== (value ?? "")) input.current.value = value ?? "";
  }, [value]);

  return (
    <Field.Root>
      <Field.Label>{label}</Field.Label>
      <Field.Input
        {...limits}
        ref={input}
        type="date"
        defaultValue={value ?? ""}
        onChange={(e) => {
          const next = e.target.value;
          // While the year is typed the field reads 0002, 0020, 0202: not a date to filter by yet.
          if (next === "" || next >= "1000") onChange(next || undefined);
        }}
      />
    </Field.Root>
  );
}

interface ExpenseTableProps {
  expenses: Expense[];
  branches: BranchNames;
  canManage: boolean;
  onChange: (change: ExpenseChange) => void;
}

/** One table at every width: on a phone each row becomes a card (screen 57). */
function ExpenseTable({ expenses, branches, canManage, onChange }: ExpenseTableProps) {
  return (
    <Table.Root aria-label="Khoản chi, mới nhất trước" className="max-md:block">
      <Table.Head className="max-md:sr-only">
        <Table.Row>
          <Table.HeaderCell>Ngày chi</Table.HeaderCell>
          <Table.HeaderCell>Loại</Table.HeaderCell>
          <Table.HeaderCell>Nơi mua / người nhận</Table.HeaderCell>
          <Table.HeaderCell>Chi nhánh</Table.HeaderCell>
          <Table.HeaderCell>Hoá đơn</Table.HeaderCell>
          <Table.HeaderCell numeric>Số tiền</Table.HeaderCell>
          <Table.HeaderCell>
            <span className="sr-only">Thao tác</span>
          </Table.HeaderCell>
        </Table.Row>
      </Table.Head>
      <Table.Body className="max-md:block">
        {expenses.map((expense) => {
          const voided = expense.status === "VOIDED";
          const cell = "max-md:block max-md:h-auto max-md:py-0";
          return (
            <Table.Row key={expense.expenseId} className={cn("max-md:grid max-md:grid-cols-[auto_auto_minmax(0,1fr)] max-md:py-2", voided && "text-ink-muted")}>
              <Table.Cell className={cn(cell, "whitespace-nowrap max-md:col-start-1 max-md:row-start-2")}>{formatIsoDate(expense.paidOn)}</Table.Cell>
              <Table.Cell className={cn(cell, "max-md:col-start-2 max-md:row-start-2")}>{categoryLabel[expense.category]}</Table.Cell>
              <Table.Cell className={cn(cell, "min-w-0 break-words max-md:col-span-2 max-md:col-start-1 max-md:row-start-1")}>
                <span className="font-medium">{expense.vendorName ?? "—"}</span>
                {voided ? (
                  <StatusBadge tone="neutral" className="ml-2">
                    {statusLabel.VOIDED}
                  </StatusBadge>
                ) : null}
                {expense.note ? <span className="block text-label font-normal text-ink-muted">{expense.note}</span> : null}
              </Table.Cell>
              <Table.Cell className={cn(cell, "max-md:col-start-3 max-md:row-start-2")}>{branchName(expense.branchId, branches)}</Table.Cell>
              <Table.Cell className={cn(cell, "max-md:col-start-3 max-md:row-start-3 max-md:text-right", !expense.receiptObjectId && "max-md:hidden")}>
                {expense.receiptObjectId ? (
                  <Link to="/expenses/$expenseId" params={{ expenseId: expense.expenseId }} className="text-matcha-700 underline">
                    Xem{" "}
                    <span className="sr-only">
                      hoá đơn khoản {formatVnd(expense.amount)}, {expense.vendorName ?? categoryLabel[expense.category]}
                    </span>
                  </Link>
                ) : (
                  "—"
                )}
              </Table.Cell>
              <Table.Cell numeric className={cn(cell, "whitespace-nowrap font-semibold max-md:col-start-3 max-md:row-start-1", voided && "line-through")}>
                {formatVnd(expense.amount)}
              </Table.Cell>
              <Table.Cell className={cn(cell, "whitespace-nowrap text-right max-md:col-span-2 max-md:col-start-1 max-md:row-start-3 max-md:text-left")}>
                <RowActions expense={expense} canManage={canManage} onChange={onChange} />
              </Table.Cell>
            </Table.Row>
          );
        })}
      </Table.Body>
    </Table.Root>
  );
}

function RowActions({ expense, canManage, onChange }: Omit<ExpenseTableProps, "expenses" | "branches"> & { expense: Expense }) {
  // Names the row for screen readers: "Sửa khoản 450.000 ₫, Cửa hàng bao bì A".
  const which = (
    <span className="sr-only">
      khoản {formatVnd(expense.amount)}, {expense.vendorName ?? categoryLabel[expense.category]}
    </span>
  );
  return (
    <span className="inline-flex gap-1">
      <Button asChild variant="ghost" density="compact">
        <Link to="/expenses/$expenseId" params={{ expenseId: expense.expenseId }}>
          Chi tiết {which}
        </Link>
      </Button>
      {canManage && canEdit(expense) ? (
        <Button variant="ghost" density="compact" onClick={() => onChange({ kind: "edit", expense })}>
          Sửa {which}
        </Button>
      ) : null}
      {canManage && canVoid(expense) ? (
        <Button variant="ghost" density="compact" onClick={() => onChange({ kind: "void", expense })}>
          Huỷ {which}
        </Button>
      ) : null}
    </span>
  );
}

interface PagesProps {
  shown: number;
  page: number;
  totalItems: number;
  totalPages: number;
  onPage: (page: number) => void;
}

function Pages({ shown, page, totalItems, totalPages, onPage }: PagesProps) {
  const first = page * PAGE_SIZE + 1;
  return (
    <nav aria-label="Phân trang" className="flex flex-wrap items-center justify-end gap-3">
      <span className="text-label font-normal text-ink-muted tabular-nums">
        {shown ? `${first}–${first + shown - 1} trong ${totalItems} khoản` : `${totalItems} khoản`}
      </span>
      <Button variant="outline" density="compact" disabled={page === 0} onClick={() => onPage(page - 1)}>
        Trang trước
      </Button>
      <Button variant="outline" density="compact" disabled={page + 1 >= totalPages} onClick={() => onPage(page + 1)}>
        Trang sau
      </Button>
    </nav>
  );
}
