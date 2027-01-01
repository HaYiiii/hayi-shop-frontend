import { todayInBranch } from "@hayi/domain-utils";
import { Field } from "@hayi/ui";
import { type RefObject, useEffect } from "react";
import type { BranchNames } from "../../../lib/scope";
import type { Expense } from "../api/expenses";
import { type ExpenseErrors, categories, categoryLabel } from "../expense";

export interface BranchOption {
  branchId: string;
  name: string;
}

export function branchOptionsOf(branches: BranchNames): BranchOption[] {
  return typeof branches === "object" ? [...branches].map(([branchId, b]) => ({ branchId, name: b.name })) : [];
}

export function branchName(branchId: string | null, branches: BranchNames): string {
  if (branchId === null) return "Toàn quán";
  if (typeof branches !== "object") return branches === "loading" ? "Đang tải…" : "Chưa tải được tên";
  return branches.get(branchId)?.name ?? "Chi nhánh không xác định";
}

const fieldOrder = ["paidOn", "amount", "category", "branchId", "vendorName", "note"] as const;

/**
 * After a failed submit, put the keyboard on the first field (in form order) to fix, found by name right after the
 * commit: waiting for Field to mark it `aria-invalid` could steal focus once the user types on.
 */
export function useFocusFirstExpenseError(form: RefObject<HTMLFormElement | null>, errors: ExpenseErrors, attempt: number) {
  const first = fieldOrder.find((name) => errors[name]);
  useEffect(() => {
    if (!first) return;
    const named = form.current?.elements.namedItem(first);
    const control = named instanceof RadioNodeList ? named[0] : named;
    if (control instanceof HTMLElement) control.focus();
  }, [form, first, attempt]);
}

interface ExpenseFieldsProps {
  branches: BranchOption[];
  branchesFailed: boolean;
  errors: ExpenseErrors;
  /** The entry being edited; absent when recording a new one. */
  expense?: Expense;
}

/** The inputs of D3n screen 53, shared by recording and editing. Read back with `readExpense`. */
export function ExpenseFields({ branches, branchesFailed, errors, expense }: ExpenseFieldsProps) {
  // The entry's Branch stays selectable even when its name is not loaded: saving must not make the cost shop-wide.
  const ownBranch = expense?.branchId;
  const options =
    ownBranch && !branches.some((b) => b.branchId === ownBranch)
      ? [...branches, { branchId: ownBranch, name: "Chi nhánh hiện tại" }]
      : branches;

  return (
    <>
      <Field.Group>
        <Field.Root>
          <Field.Label>Ngày chi</Field.Label>
          <Field.Input type="date" name="paidOn" defaultValue={expense?.paidOn ?? todayInBranch()} max={todayInBranch()} />
          {errors.paidOn ? <Field.Error>{errors.paidOn}</Field.Error> : null}
        </Field.Root>
        <Field.Root>
          <Field.Label>Số tiền (₫)</Field.Label>
          <Field.Input
            name="amount"
            inputMode="numeric"
            autoComplete="off"
            className="tabular-nums"
            defaultValue={expense?.amount.toLocaleString("vi-VN")}
          />
          {errors.amount ? <Field.Error>{errors.amount}</Field.Error> : null}
        </Field.Root>
      </Field.Group>

      <CategoryChoice error={errors.category} defaultValue={expense?.category} />

      <Field.Group>
        <Field.Root>
          <Field.Label>Chi cho</Field.Label>
          <Field.Select name="branchId" defaultValue={expense?.branchId ?? ""}>
            <option value="">Toàn quán (chi chung)</option>
            {options.map((b) => (
              <option key={b.branchId} value={b.branchId}>
                {b.name}
              </option>
            ))}
          </Field.Select>
          {errors.branchId ? (
            <Field.Error>{errors.branchId}</Field.Error>
          ) : branchesFailed ? (
            <Field.Hint>
              {expense
                ? "Chưa tải được danh sách chi nhánh nên không đổi sang chi nhánh khác được."
                : "Chưa tải được danh sách chi nhánh, chỉ ghi được chi chung."}
            </Field.Hint>
          ) : null}
        </Field.Root>
        <Field.Root>
          <Field.Label>Nơi mua / người nhận (tuỳ chọn)</Field.Label>
          <Field.Input name="vendorName" maxLength={160} autoComplete="off" defaultValue={expense?.vendorName ?? ""} />
          {errors.vendorName ? <Field.Error>{errors.vendorName}</Field.Error> : null}
        </Field.Root>
      </Field.Group>

      <Field.Root>
        <Field.Label>Ghi chú (tuỳ chọn)</Field.Label>
        <Field.Textarea name="note" rows={2} maxLength={500} defaultValue={expense?.note ?? ""} />
        {errors.note ? <Field.Error>{errors.note}</Field.Error> : <Field.Hint>Tối đa 500 ký tự.</Field.Hint>}
      </Field.Root>
    </>
  );
}

function CategoryChoice({ error, defaultValue }: { error: string | undefined; defaultValue: string | undefined }) {
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="mb-2 text-label text-ink">Loại</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {categories.map((category) => (
          <label
            key={category}
            className="flex min-h-control-touch cursor-pointer items-center gap-2 rounded-md border border-line px-3 text-body font-medium has-checked:border-matcha-700 has-checked:bg-matcha-50"
          >
            <input
              type="radio"
              name="category"
              value={category}
              defaultChecked={category === defaultValue}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "expense-category-error" : undefined}
              className="m-0 size-5 shrink-0 accent-matcha-700"
            />
            {categoryLabel[category]}
          </label>
        ))}
      </div>
      {error ? (
        <p id="expense-category-error" className="mt-1 text-caption font-medium text-danger">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
