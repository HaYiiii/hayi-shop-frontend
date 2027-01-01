import { formatBranchDate, formatBranchTime, formatIsoDate, formatVnd } from "@hayi/domain-utils";
import { Button, Skeleton, StatusBadge } from "@hayi/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { useWorkspace } from "../../../lib/workspace";
import { type Expense, expenseQuery } from "../api/expenses";
import { categoryLabel, statusLabel } from "../expense";
import { ExpenseChangeDialog, type ExpenseChange, canEdit, canVoid } from "./expense-change-dialog";
import { branchName, branchOptionsOf } from "./expense-fields";
import { ReceiptView } from "./receipt-view";

const when = (instant: string) => `${formatBranchDate(instant)} ${formatBranchTime(instant)}`;

/** D3n screen 55: one entry and its receipt, with editing and voiding. */
export function ExpenseDetail({ expenseId }: { expenseId: string }) {
  const api = useApi();
  const { data, error, refetch, isFetching } = useQuery(expenseQuery(api, expenseId));
  const code = errorCode(error);

  return (
    <>
      <h1 className="font-display text-heading-lg text-balance">Chi tiết khoản chi</h1>
      <nav aria-label="Vị trí" className="text-label font-normal text-ink-muted">
        <Link to="/expenses" className="text-matcha-700 underline">
          Sổ chi
        </Link>
        {data ? ` / ${formatIsoDate(data.paidOn)}` : null}
      </nav>
      {code === "EXPENSE_NOT_FOUND" ? (
        <FormAlert tone="danger">Không tìm thấy khoản chi này.</FormAlert>
      ) : code === "PERMISSION_DENIED" ? (
        <FormAlert tone="danger">Bạn không có quyền xem Sổ chi.</FormAlert>
      ) : data ? (
        <Entry expense={data} />
      ) : error ? (
        <div className="grid justify-items-start gap-2">
          <FormAlert tone="danger">Chưa tải được khoản chi. Kiểm tra mạng rồi thử lại.</FormAlert>
          <Button variant="outline" busy={isFetching} onClick={() => void refetch()}>
            Thử lại
          </Button>
        </div>
      ) : (
        <div role="status" aria-label="Đang tải khoản chi…">
          <Skeleton className="h-60 w-full" />
        </div>
      )}
    </>
  );
}

function Entry({ expense }: { expense: Expense }) {
  const { me, branches } = useWorkspace();
  const canManage = me.storePermissions.includes("EXPENSE_MANAGE");
  const [change, setChange] = useState<ExpenseChange | null>(null);
  const voided = expense.status === "VOIDED";

  return (
    <section className="grid max-w-[720px] gap-4 rounded-lg border border-line bg-paper p-4 md:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className={voided ? "text-heading-lg font-semibold tabular-nums line-through" : "text-heading-lg font-semibold tabular-nums"}>
          {formatVnd(expense.amount)}
        </h2>
        <StatusBadge tone={voided ? "neutral" : "success"}>{statusLabel[expense.status]}</StatusBadge>
        <div className="ml-auto flex gap-2">
          {canManage && canEdit(expense) ? (
            <Button variant="outline" onClick={() => setChange({ kind: "edit", expense })}>
              Sửa
            </Button>
          ) : null}
          {canManage && canVoid(expense) ? (
            <Button variant="outline" onClick={() => setChange({ kind: "void", expense })}>
              Huỷ khoản chi
            </Button>
          ) : null}
        </div>
      </div>

      {voided ? (
        <FormAlert tone="warning">
          Đã huỷ{expense.voidedAt ? ` lúc ${when(expense.voidedAt)}` : ""}. Lý do: “{expense.voidReason}”
        </FormAlert>
      ) : expense.source === "INVENTORY_RECEIPT" ? (
        <p className="text-body text-ink-muted">Khoản này tạo từ phiếu nhập hàng nên không sửa được. Nhập sai thì huỷ rồi ghi khoản mới.</p>
      ) : null}

      <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-x-4 gap-y-2 text-body break-words">
        <Detail term="Ngày chi">{formatIsoDate(expense.paidOn)}</Detail>
        <Detail term="Loại">{categoryLabel[expense.category]}</Detail>
        <Detail term="Chi cho">{expense.branchId === null ? "Toàn quán (chi chung)" : branchName(expense.branchId, branches)}</Detail>
        <Detail term="Nơi mua">{expense.vendorName ?? "—"}</Detail>
        <Detail term="Ghi chú">{expense.note ?? "—"}</Detail>
        <Detail term="Ghi sổ">{when(expense.createdAt)}</Detail>
      </dl>

      {expense.receiptObjectId ? <ReceiptView expense={expense} /> : null}

      {change ? (
        <ExpenseChangeDialog
          change={change}
          branches={branchOptionsOf(branches)}
          branchesFailed={branches === "failed"}
          onClose={() => setChange(null)}
        />
      ) : null}
    </section>
  );
}

function Detail({ term, children }: { term: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-ink-muted">{term}</dt>
      <dd className="m-0 whitespace-pre-line">{children}</dd>
    </>
  );
}
