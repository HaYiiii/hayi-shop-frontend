import { formatVnd } from "@hayi/domain-utils";
import { Button, Dialog } from "@hayi/ui";
import { type ReactNode, useId } from "react";
import type { PrepaymentShortfall } from "../../payment/payment-actions";

const dialogBox = "max-h-[calc(100dvh-32px)] w-[min(calc(100%-32px),480px)] overflow-y-auto overscroll-contain p-6";

interface PrepaymentDialogProps {
  orderCode: string;
  /** "xác nhận" or "bắt đầu pha". */
  verb: string;
  shortfall: PrepaymentShortfall;
  /** Where to go next: the payment, or the Order when the Board has no payment id. */
  next: ReactNode;
  onClose: () => void;
}

/** D3j screen 37 "confirmError": a confirm / start-preparing refused with `422 PREPAYMENT_NOT_SATISFIED`, with its amounts. */
export function PrepaymentDialog({ orderCode, verb, shortfall, next, onClose }: PrepaymentDialogProps) {
  return (
    <Dialog.Root open onOpenChange={(open) => (open ? undefined : onClose())}>
      <Dialog.Content role="alertdialog" className={dialogBox}>
        <div className="grid gap-4">
          <Dialog.Title>
            Chưa {verb} được đơn <span className="tabular-nums">{orderCode}</span>
          </Dialog.Title>
          <Dialog.Description>
            {shortfall.pendingVerification
              ? "Tiền trả trước chưa đủ: khoản khách báo đã chuyển chưa được kiểm tra. Xác nhận tiền ở màn thanh toán trước."
              : "Tiền trả trước chưa đủ. Có thể khoản vừa xác minh đã bị điều chỉnh, hoặc đơn vừa đổi tổng tiền."}
          </Dialog.Description>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-body">
            <Amount label="Cần trả trước" strong>
              {formatVnd(shortfall.required)}
            </Amount>
            <Amount label="Đã xác minh">{formatVnd(shortfall.verified)}</Amount>
            <Amount label="Còn thiếu" danger>
              {formatVnd(shortfall.missing)}
            </Amount>
          </dl>
          <Dialog.Actions>
            <Dialog.Close asChild>
              <Button variant="outline">Đóng</Button>
            </Dialog.Close>
            {next}
          </Dialog.Actions>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  );
}

function Amount({ label, strong, danger, children }: { label: string; strong?: boolean; danger?: boolean; children: ReactNode }) {
  const id = useId();
  return (
    <>
      <dt id={id} className="text-ink-muted">
        {label}
      </dt>
      <dd aria-labelledby={id} className={`text-right tabular-nums ${strong || danger ? "font-semibold" : ""} ${danger ? "text-danger" : ""}`}>
        {children}
      </dd>
    </>
  );
}
