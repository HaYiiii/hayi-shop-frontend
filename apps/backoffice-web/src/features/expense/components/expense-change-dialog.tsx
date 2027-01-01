import { formatIsoDate, formatVnd } from "@hayi/domain-utils";
import { Button, Dialog, Field } from "@hayi/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useRef, useState } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { formText } from "../../../lib/form";
import { type Expense, type ExpensePatch, expenseKeys, expenseQuery, updateExpense, voidExpense } from "../api/expenses";
import { type ExpenseErrors, categoryLabel, readExpense, serverErrors } from "../expense";
import { type BranchOption, ExpenseFields, useFocusFirstExpenseError } from "./expense-fields";

export interface ExpenseChange {
  kind: "edit" | "void";
  expense: Expense;
}

/** Voided entries are final; entries made from a stock receipt are only voided (Expense §16B.4, §16B.5). */
export const canEdit = (expense: Expense) => expense.status === "ACTIVE" && expense.source === "MANUAL";
export const canVoid = (expense: Expense) => expense.status === "ACTIVE";

interface ExpenseChangeDialogProps {
  change: ExpenseChange;
  branches: BranchOption[];
  branchesFailed: boolean;
  onClose: () => void;
}

/** Edit (D3n screen 53) or void (screen 54) one entry, from the list or its detail. */
export function ExpenseChangeDialog({ change, branches, branchesFailed, onClose }: ExpenseChangeDialogProps) {
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      {change.kind === "edit" ? (
        <EditContent initial={change.expense} branches={branches} branchesFailed={branchesFailed} onClose={onClose} />
      ) : (
        <VoidContent initial={change.expense} onClose={onClose} />
      )}
    </Dialog.Root>
  );
}

/** The version of the entry the dialog works on, reloaded on demand after someone else changed it. */
function useLatest(initial: Expense) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [expense, setExpense] = useState(initial);
  const refresh = () => queryClient.invalidateQueries({ queryKey: expenseKeys.all });
  async function reload() {
    const latest = await queryClient.fetchQuery({ ...expenseQuery(api, initial.expenseId), staleTime: 0 });
    setExpense(latest);
    await refresh();
  }
  return { expense, reload, refresh };
}

function EditContent({ initial, branches, branchesFailed, onClose }: Omit<ExpenseChangeDialogProps, "change"> & { initial: Expense }) {
  const api = useApi();
  const { expense, reload, refresh } = useLatest(initial);
  const formRef = useRef<HTMLFormElement>(null);
  const [localErrors, setLocalErrors] = useState<ExpenseErrors>({});
  const [attempt, setAttempt] = useState(0);

  const save = useMutation({
    mutationFn: (body: ExpensePatch) => updateExpense(api, expense, body),
    onSuccess: async () => {
      await refresh();
      onClose();
    },
    // The entry can no longer be edited: show it as it is now behind the dialog.
    onError: (error) => {
      if (errorCode(error) === "EXPENSE_VOIDED" || errorCode(error) === "EXPENSE_NOT_EDITABLE") void refresh();
    },
  });
  const latest = useMutation({ mutationFn: reload, onSuccess: () => save.reset() });

  const code = errorCode(save.error);
  const fromServer = serverErrors(save.error);
  const errors = { ...fromServer, ...localErrors };
  useFocusFirstExpenseError(formRef, errors, attempt);
  const blocked =
    code === "EXPENSE_VOIDED"
      ? "Khoản chi này đã bị huỷ nên không sửa được."
      : code === "EXPENSE_NOT_EDITABLE"
        ? "Khoản tự tạo từ phiếu nhập không sửa được. Nhập sai thì huỷ rồi ghi khoản mới."
        : null;
  const stale = code === "VERSION_CONFLICT";
  const failure =
    !save.isError || blocked || stale || Object.keys(fromServer).length > 0
      ? null
      : code === "PERMISSION_DENIED"
        ? "Bạn không có quyền sửa khoản chi."
        : "Chưa lưu được thay đổi. Kiểm tra mạng rồi bấm Lưu lại.";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    const read = readExpense(event.currentTarget);
    setAttempt((n) => n + 1);
    save.reset();
    if ("errors" in read) {
      setLocalErrors(read.errors);
      return;
    }
    setLocalErrors({});
    save.mutate(read.body);
  }

  return (
    <Dialog.Content
      aria-describedby={undefined}
      className="max-h-[calc(100dvh-32px)] w-[min(calc(100%-32px),640px)] overflow-y-auto overscroll-contain p-6"
    >
      <Dialog.Title>Sửa khoản chi</Dialog.Title>
      {/* Keyed by version: "Tải bản mới" refills the fields with what is stored now. */}
      <form key={expense.version} ref={formRef} noValidate className="grid gap-4" onSubmit={submit}>
        {blocked ? <FormAlert tone="danger">{blocked}</FormAlert> : null}
        {failure ? <FormAlert tone="danger">{failure}</FormAlert> : null}
        {stale ? (
          <div className="grid justify-items-start gap-2">
            <FormAlert tone="warning">Khoản chi vừa được người khác sửa.</FormAlert>
            <Button type="button" variant="outline" density="compact" busy={latest.isPending} onClick={() => latest.mutate()}>
              Tải bản mới
            </Button>
            {latest.isError ? <FormAlert tone="danger">Chưa tải được bản mới. Thử lại.</FormAlert> : null}
          </div>
        ) : null}

        <ExpenseFields branches={branches} branchesFailed={branchesFailed} errors={errors} expense={expense} />

        <Dialog.Actions>
          <Dialog.Close asChild>
            <Button type="button" variant="outline">
              Đóng
            </Button>
          </Dialog.Close>
          {blocked ? null : (
            <Button type="submit" busy={save.isPending}>
              Lưu thay đổi
            </Button>
          )}
        </Dialog.Actions>
      </form>
    </Dialog.Content>
  );
}

function VoidContent({ initial, onClose }: { initial: Expense; onClose: () => void }) {
  const api = useApi();
  const { expense, reload, refresh } = useLatest(initial);
  const [missing, setMissing] = useState(false);

  const remove = useMutation({
    mutationFn: (reason: string) => voidExpense(api, expense, reason),
    onSuccess: async () => {
      await refresh();
      onClose();
    },
    onError: async (error) => {
      // Show what is stored now, so the next click voids the entry the user has read.
      if (errorCode(error) === "VERSION_CONFLICT") await reload();
      else if (errorCode(error) === "EXPENSE_VOIDED") await refresh();
    },
  });

  const code = errorCode(remove.error);
  const gone = code === "EXPENSE_VOIDED";
  const message = !remove.isError
    ? null
    : gone
      ? "Khoản chi này đã bị huỷ trước đó."
      : code === "VERSION_CONFLICT"
        ? "Khoản chi vừa được sửa. Kiểm tra lại số tiền rồi huỷ."
        : code === "PERMISSION_DENIED"
          ? "Bạn không có quyền huỷ khoản chi."
          : "Chưa huỷ được khoản chi. Kiểm tra mạng rồi thử lại.";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (remove.isPending) return;
    const form = event.currentTarget;
    const reason = formText(form, "reason").trim();
    remove.reset();
    setMissing(!reason);
    if (!reason) {
      (form.elements.namedItem("reason") as HTMLTextAreaElement).focus();
      return;
    }
    remove.mutate(reason);
  }

  return (
    <Dialog.Content className="w-[min(calc(100%-32px),480px)] overscroll-contain p-6">
      <Dialog.Title>Huỷ khoản chi {formatVnd(expense.amount)}?</Dialog.Title>
      <Dialog.Description>
        {[categoryLabel[expense.category], expense.vendorName, formatIsoDate(expense.paidOn)].filter(Boolean).join(" · ")}. Khoản đã
        huỷ vẫn nằm trong sổ, <strong>không tính vào tổng</strong> và không sửa hay khôi phục được.
      </Dialog.Description>
      <form noValidate className="grid gap-4" onSubmit={submit}>
        {message ? <FormAlert tone="danger">{message}</FormAlert> : null}
        {gone ? null : (
          <Field.Root>
            <Field.Label>Lý do huỷ (bắt buộc)</Field.Label>
            <Field.Textarea name="reason" rows={3} maxLength={500} />
            {missing ? <Field.Error>Nhập lý do huỷ.</Field.Error> : null}
          </Field.Root>
        )}
        <Dialog.Actions>
          <Dialog.Close asChild>
            <Button type="button" variant="outline">
              {gone ? "Đóng" : "Giữ khoản chi"}
            </Button>
          </Dialog.Close>
          {gone ? null : (
            <Button type="submit" variant="danger" busy={remove.isPending}>
              Huỷ khoản chi
            </Button>
          )}
        </Dialog.Actions>
      </form>
    </Dialog.Content>
  );
}
