import { Button } from "@hayi/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { type Expense, expenseReceiptQuery } from "../api/expenses";

/** The stored receipt through its short-lived signed link (API 18 §1, API 06 §2). */
export function ReceiptView({ expense }: { expense: Expense }) {
  const api = useApi();
  const { data, error, refetch, isFetching } = useQuery(expenseReceiptQuery(api, expense.expenseId, expense.receiptObjectId));
  // The link does not say what the file is: a PDF (or an expired link) fails as an image.
  const [broken, setBroken] = useState<string | null>(null);

  return (
    <div className="grid justify-items-start gap-2">
      <h3 className="text-label text-ink">Ảnh hoá đơn</h3>
      {error ? (
        <FormAlert tone="danger">Không mở được ảnh hoá đơn.</FormAlert>
      ) : !data ? (
        <p role="status" className="text-body text-ink-muted">
          Đang mở ảnh hoá đơn…
        </p>
      ) : broken === data.url ? (
        <p className="text-body text-ink-muted">Không xem trước được (tệp PDF, hoặc liên kết đã hết hạn).</p>
      ) : (
        <img
          src={data.url}
          alt={`Ảnh hoá đơn của ${expense.vendorName ?? "khoản chi"}`}
          width={360}
          height={480}
          className="h-auto max-h-[480px] w-full max-w-[360px] rounded-md border border-line object-contain"
          onError={() => setBroken(data.url)}
        />
      )}
      <div className="flex flex-wrap gap-2">
        {data && !error ? (
          <Button asChild variant="outline">
            <a href={data.url} target="_blank" rel="noreferrer">
              Mở tệp
            </a>
          </Button>
        ) : null}
        <Button variant="ghost" busy={isFetching} onClick={() => void refetch()}>
          Tải lại ảnh
        </Button>
      </div>
    </div>
  );
}
