import { todayInBranch } from "@hayi/domain-utils";
import { Button, Dialog, Field } from "@hayi/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { type ExpenseCreateRequest, createExpense, expenseKeys } from "../api/expenses";
import { type ExpenseErrors, categories, categoryLabel, readExpense, serverErrors } from "../expense";

const fieldOrder = ["paidOn", "amount", "category", "branchId", "vendorName", "note"] as const;

export interface BranchOption {
  branchId: string;
  name: string;
}

interface ExpenseCreateDialogProps {
  branches: BranchOption[];
  branchesFailed: boolean;
  onSaved: () => void;
}

/** D3n screen 53: record a `MANUAL` expense. Stays open with what was typed until the server has it. */
export function ExpenseCreateDialog({ branches, branchesFailed, onSaved }: ExpenseCreateDialogProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);
  const [localErrors, setLocalErrors] = useState<ExpenseErrors>({});
  const [attempt, setAttempt] = useState(0);
  // One Idempotency-Key per body: a double click or a retry never records it twice.
  const keys = useRef(new Map<string, string>());

  const create = useMutation({
    mutationFn: ({ body, key }: { body: ExpenseCreateRequest; key: string }) => createExpense(api, body, key),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: expenseKeys.all });
      onSaved();
    },
  });

  const errors = { ...serverErrors(create.error), ...localErrors };
  const failed = create.isError && Object.keys(serverErrors(create.error)).length === 0;
  const refused = errorCode(create.error) === "PERMISSION_DENIED";

  // After a failed submit, put the keyboard on the first field (in form order) to fix, found by name right after
  // the commit: waiting for Field to mark it `aria-invalid` could steal focus once the user types on.
  const first = fieldOrder.find((name) => errors[name]);
  useEffect(() => {
    if (!first) return;
    const named = formRef.current?.elements.namedItem(first);
    const control = named instanceof RadioNodeList ? named[0] : named;
    if (control instanceof HTMLElement) control.focus();
  }, [first, attempt]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (create.isPending) return;
    const read = readExpense(event.currentTarget);
    setAttempt((n) => n + 1);
    create.reset();
    if ("errors" in read) {
      setLocalErrors(read.errors);
      return;
    }
    setLocalErrors({});
    const id = JSON.stringify(read.body);
    const key = keys.current.get(id) ?? crypto.randomUUID();
    keys.current.set(id, key);
    create.mutate({ body: read.body, key });
  }

  return (
    <Dialog.Content
      aria-describedby={undefined}
      className="max-h-[calc(100dvh-32px)] w-[min(calc(100%-32px),640px)] overflow-y-auto overscroll-contain p-6"
    >
      <Dialog.Title>Thêm khoản chi</Dialog.Title>
      <form ref={formRef} noValidate className="grid gap-4" onSubmit={submit}>
        {failed ? (
          <FormAlert tone="danger">
            {refused
              ? "Bạn không có quyền ghi khoản chi."
              : "Chưa lưu được khoản chi. Kiểm tra mạng rồi bấm Lưu lại, khoản chi không bị ghi hai lần."}
          </FormAlert>
        ) : null}
        <Field.Group>
          <Field.Root>
            <Field.Label>Ngày chi</Field.Label>
            <Field.Input type="date" name="paidOn" defaultValue={todayInBranch()} max={todayInBranch()} />
            {errors.paidOn ? <Field.Error>{errors.paidOn}</Field.Error> : null}
          </Field.Root>
          <Field.Root>
            <Field.Label>Số tiền (₫)</Field.Label>
            <Field.Input name="amount" inputMode="numeric" autoComplete="off" className="tabular-nums" />
            {errors.amount ? <Field.Error>{errors.amount}</Field.Error> : null}
          </Field.Root>
        </Field.Group>

        <CategoryChoice error={errors.category} />

        <Field.Group>
          <Field.Root>
            <Field.Label>Chi cho</Field.Label>
            <Field.Select name="branchId" defaultValue="">
              <option value="">Toàn quán (chi chung)</option>
              {branches.map((b) => (
                <option key={b.branchId} value={b.branchId}>
                  {b.name}
                </option>
              ))}
            </Field.Select>
            {errors.branchId ? (
              <Field.Error>{errors.branchId}</Field.Error>
            ) : branchesFailed ? (
              <Field.Hint>Chưa tải được danh sách chi nhánh, chỉ ghi được chi chung.</Field.Hint>
            ) : null}
          </Field.Root>
          <Field.Root>
            <Field.Label>Nơi mua / người nhận (tuỳ chọn)</Field.Label>
            <Field.Input name="vendorName" maxLength={160} autoComplete="off" />
            {errors.vendorName ? <Field.Error>{errors.vendorName}</Field.Error> : null}
          </Field.Root>
        </Field.Group>

        <Field.Root>
          <Field.Label>Ghi chú (tuỳ chọn)</Field.Label>
          <Field.Textarea name="note" rows={2} maxLength={500} />
          {errors.note ? <Field.Error>{errors.note}</Field.Error> : <Field.Hint>Tối đa 500 ký tự.</Field.Hint>}
        </Field.Root>

        <Dialog.Actions>
          <Dialog.Close asChild>
            <Button type="button" variant="outline">
              Đóng
            </Button>
          </Dialog.Close>
          <Button type="submit" busy={create.isPending}>
            Lưu khoản chi
          </Button>
        </Dialog.Actions>
      </form>
    </Dialog.Content>
  );
}

function CategoryChoice({ error }: { error: string | undefined }) {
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
