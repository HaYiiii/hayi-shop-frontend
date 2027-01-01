import { Button, Dialog } from "@hayi/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useRef, useState } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { type ExpenseCreateRequest, createExpense, expenseKeys } from "../api/expenses";
import { type ExpenseErrors, readExpense, serverErrors } from "../expense";
import { type BranchOption, ExpenseFields, useFocusFirstExpenseError } from "./expense-fields";
import { ReceiptField, useReceipt } from "./receipt-field";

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

  useFocusFirstExpenseError(formRef, errors, attempt);
  const receipt = useReceipt(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (create.isPending || receipt.uploading) return;
    const read = readExpense(event.currentTarget);
    setAttempt((n) => n + 1);
    create.reset();
    if ("errors" in read) {
      setLocalErrors(read.errors);
      return;
    }
    setLocalErrors({});
    const body = receipt.value ? { ...read.body, receiptObjectId: receipt.value } : read.body;
    const id = JSON.stringify(body);
    const key = keys.current.get(id) ?? crypto.randomUUID();
    keys.current.set(id, key);
    create.mutate({ body, key });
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
        <ExpenseFields branches={branches} branchesFailed={branchesFailed} errors={errors} />
        <ReceiptField receipt={receipt} serverError={errors.receipt} onChange={() => errors.receipt && create.reset()} />

        <Dialog.Actions>
          <Dialog.Close asChild>
            <Button type="button" variant="outline">
              Đóng
            </Button>
          </Dialog.Close>
          {receipt.uploading ? (
            // Kept focusable and announced, unlike `disabled`; submit ignores it while the upload runs.
            <Button type="submit" aria-disabled="true">
              Đợi tải xong ảnh…
            </Button>
          ) : (
            <Button type="submit" busy={create.isPending}>
              Lưu khoản chi
            </Button>
          )}
        </Dialog.Actions>
      </form>
    </Dialog.Content>
  );
}
