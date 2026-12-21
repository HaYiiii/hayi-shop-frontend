import { formatBranchTime, formatVnd } from "@hayi/domain-utils";
import { Button, Card, Skeleton, StatusBadge, Table, cn } from "@hayi/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { PermissionGuard } from "../../../lib/permission-guard";
import { useWorkspace } from "../../../lib/workspace";
import { orderDetailQuery } from "../../order/api/orders";
import { FALLBACK_POLL_MS, useBranchEvents } from "../../order/hooks/use-branch-events";
import { slotLabel } from "../../order/order-board";
import { type BranchPayment, type BranchPaymentTransaction, branchPaymentQuery, evidenceLinkQuery } from "../api/payment-review";
import { dueText, outstandingDeposit, prepaymentLabel, reviewLabel, transactionStatus } from "../payment-review";
import { settlementBadge } from "../refunds";
import { useNow } from "../use-now";
import { HoldBanner, PaymentActions } from "./payment-actions";
import { RefundPanel } from "./refund-panel";

interface PaymentDetailProps {
  branchId: string;
  paymentId: string;
}

/** D3j screens 34–35: one Payment for Staff, its transactions, the customer's screenshot and the actions (API 05 §3.2–§3.3). */
export function PaymentDetail(props: PaymentDetailProps) {
  return (
    <PermissionGuard permission="PAYMENT_VIEW">
      <DetailScreen {...props} />
    </PermissionGuard>
  );
}

function BackLink({ branchId }: { branchId: string }) {
  return (
    <Link to="/branches/$branchId/payments" params={{ branchId }} className="text-label text-matcha-700 underline-offset-2 hover:underline">
      ← Duyệt thanh toán
    </Link>
  );
}

function DetailScreen({ branchId, paymentId }: PaymentDetailProps) {
  const api = useApi();
  const stream = useBranchEvents(branchId);
  const { data, error, refetch, isFetching } = useQuery(
    branchPaymentQuery(api, branchId, paymentId, stream === "down" ? FALLBACK_POLL_MS : false),
  );
  if (!data) {
    return (
      <>
        <BackLink branchId={branchId} />
        {error ? (
          errorCode(error) === "PAYMENT_NOT_FOUND" ? (
            <FormAlert tone="warning">Không tìm thấy thanh toán này ở chi nhánh đang chọn.</FormAlert>
          ) : (
            <div className="grid justify-items-start gap-2">
              <FormAlert tone="danger">Chưa tải được thanh toán. Kiểm tra mạng rồi thử lại.</FormAlert>
              <Button variant="outline" busy={isFetching} onClick={() => void refetch()}>
                Thử lại
              </Button>
            </div>
          )
        ) : (
          <Skeleton className="h-80 w-full" />
        )}
      </>
    );
  }
  return <Detail payment={data} branchId={branchId} />;
}

/** The transaction to look at first: the latest one the customer reported, else the latest one (listed oldest first). */
function firstPick(payment: BranchPayment): string | undefined {
  const reported = payment.transactions.filter((t) => t.status === "CUSTOMER_REPORTED").at(-1);
  return (reported ?? payment.transactions.at(-1))?.transactionId;
}

function Detail({ payment, branchId }: { payment: BranchPayment; branchId: string }) {
  const { permissions } = useWorkspace();
  const canSeeOrder = permissions.has("ORDER_VIEW");
  const [picked, setPicked] = useState(() => firstPick(payment));
  const selected = payment.transactions.find((t) => t.transactionId === picked);
  const refunded = settlementBadge(payment.settlementStatus);

  return (
    <>
      <BackLink branchId={branchId} />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-heading-lg">
          Thanh toán đơn <span translate="no" className="tabular-nums">{payment.orderCode}</span>
        </h1>
        {payment.labels.map((label) => {
          const { label: text, tone } = reviewLabel(label);
          return (
            <StatusBadge key={label} tone={tone} dot>
              {text}
            </StatusBadge>
          );
        })}
        {payment.labels.length === 0 && payment.settlementStatus === "PAID" ? (
          <StatusBadge tone="success" dot>
            Đã đủ trả trước
          </StatusBadge>
        ) : null}
        {refunded ? (
          <StatusBadge tone={refunded.tone} dot>
            {refunded.label}
          </StatusBadge>
        ) : null}
        {canSeeOrder ? (
          <Link
            to="/branches/$branchId/orders/$orderId"
            params={{ branchId, orderId: payment.orderId }}
            className="ml-auto text-label text-matcha-700 underline-offset-2 hover:underline"
          >
            Mở chi tiết đơn
          </Link>
        ) : null}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 gap-4">
          <HoldBanner branchId={branchId} payment={payment} />
          <Card role="region" aria-labelledby="pay-tx" className="gap-3 p-5">
            <h2 id="pay-tx" className="text-title">
              Giao dịch
            </h2>
            {payment.transactions.length ? (
              <Table.Root aria-label="Các giao dịch">
                <Table.Head>
                  <Table.Row>
                    <Table.HeaderCell>Nội dung CK</Table.HeaderCell>
                    <Table.HeaderCell numeric>Số tiền</Table.HeaderCell>
                    <Table.HeaderCell>Trạng thái</Table.HeaderCell>
                    <Table.HeaderCell>Khách báo</Table.HeaderCell>
                    <Table.HeaderCell>Hết hạn</Table.HeaderCell>
                  </Table.Row>
                </Table.Head>
                <Table.Body>
                  {payment.transactions.map((tx) => (
                    <TransactionRow key={tx.transactionId} tx={tx} selected={tx.transactionId === picked} onPick={() => setPicked(tx.transactionId)} />
                  ))}
                </Table.Body>
              </Table.Root>
            ) : (
              <p className="text-body text-ink-muted">Chưa có giao dịch nào.</p>
            )}
          </Card>
          {selected ? <Evidence key={selected.transactionId} branchId={branchId} paymentId={payment.paymentId} tx={selected} /> : null}
          <RefundPanel branchId={branchId} payment={payment} />
        </div>

        <Facts payment={payment} branchId={branchId} canSeeOrder={canSeeOrder}>
          <PaymentActions branchId={branchId} payment={payment} tx={selected} />
        </Facts>
      </div>
    </>
  );
}

function TransactionRow({ tx, selected, onPick }: { tx: BranchPaymentTransaction; selected: boolean; onPick: () => void }) {
  const status = transactionStatus(tx.status);
  return (
    <Table.Row selected={selected}>
      <Table.Cell>
        <button
          type="button"
          translate="no"
          aria-pressed={selected}
          onClick={onPick}
          className="cursor-pointer rounded-sm font-semibold text-matcha-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-matcha-700"
        >
          {tx.transactionCode}
        </button>
      </Table.Cell>
      <Table.Cell numeric>{formatVnd(tx.amount)}</Table.Cell>
      <Table.Cell>
        <span className="grid justify-items-start gap-0.5">
          <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
          {tx.providerReference ? <span className="text-caption text-ink-muted" translate="no">{`Mã NH ${tx.providerReference}`}</span> : null}
          {tx.failureReason ? <span className="text-caption text-ink-muted">{tx.failureReason}</span> : null}
        </span>
      </Table.Cell>
      <Table.Cell>{tx.customerReportedAt ? formatBranchTime(tx.customerReportedAt) : <span className="text-ink-muted">—</span>}</Table.Cell>
      <Table.Cell>{tx.expiresAt ? formatBranchTime(tx.expiresAt) : <span className="text-ink-muted">—</span>}</Table.Cell>
    </Table.Row>
  );
}

/** "Ảnh chuyển khoản của khách": a signed link asked for when shown (Decision BH8), zoom, rotate, open. */
function Evidence({ branchId, paymentId, tx }: { branchId: string; paymentId: string; tx: BranchPaymentTransaction }) {
  return (
    <Card role="region" aria-labelledby="pay-ev" className="gap-3 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="pay-ev" className="text-title">
          Ảnh chuyển khoản của khách
        </h2>
        <span className="text-caption text-ink-muted">Liên kết xem ảnh hết hạn sau 5 phút</span>
      </div>
      {tx.hasEvidence ? (
        <EvidenceViewer branchId={branchId} paymentId={paymentId} tx={tx} />
      ) : (
        <p className="text-body text-ink-muted">Giao dịch này không có ảnh.</p>
      )}
    </Card>
  );
}

function EvidenceViewer({ branchId, paymentId, tx }: { branchId: string; paymentId: string; tx: BranchPaymentTransaction }) {
  const api = useApi();
  const link = useQuery(evidenceLinkQuery(api, branchId, paymentId, tx.transactionId));
  const [zoomed, setZoomed] = useState(false);
  const [turns, setTurns] = useState(0);
  // The file may be a PDF or not an image the browser shows: then it opens in a new tab.
  const [broken, setBroken] = useState<string | null>(null);

  if (!link.data) {
    if (!link.error) return <Skeleton className="h-72 w-full" />;
    return errorCode(link.error) === "PAYMENT_EVIDENCE_NOT_FOUND" ? (
      <p className="text-body text-ink-muted">Ảnh không còn xem được (đã xoá hoặc bị chặn).</p>
    ) : (
      <div className="grid justify-items-start gap-2">
        <FormAlert tone="danger">Chưa mở được ảnh. Kiểm tra mạng rồi thử lại.</FormAlert>
        <Button variant="outline" density="compact" busy={link.isFetching} onClick={() => void link.refetch()}>
          Thử lại
        </Button>
      </div>
    );
  }
  const { url } = link.data;
  return (
    <>
      <div className={cn("grid h-72 place-items-center overflow-hidden rounded-md bg-sunken", zoomed && "h-[560px] overflow-auto")}>
        {broken === url ? (
          <p className="px-6 text-center text-body text-ink-muted">Không xem trước được tệp này (có thể là PDF). Bấm “Mở tab mới” để xem.</p>
        ) : (
          <img
            src={url}
            alt={`Ảnh chuyển khoản khách gửi cho ${tx.transactionCode}`}
            onError={() => setBroken(url)}
            style={{ transform: `rotate(${turns * 90}deg)` }}
            className={cn("max-h-full max-w-full object-contain transition-transform", zoomed && "max-h-none max-w-none")}
          />
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" density="compact" aria-pressed={zoomed} onClick={() => setZoomed((z) => !z)}>
          Phóng to
        </Button>
        <Button variant="outline" density="compact" onClick={() => setTurns((t) => (t + 1) % 4)}>
          Xoay
        </Button>
        <Button asChild variant="ghost" density="compact">
          <a href={url} target="_blank" rel="noopener noreferrer">
            Mở tab mới<span className="sr-only"> (mở cửa sổ mới)</span>
          </a>
        </Button>
      </div>
    </>
  );
}

interface FactsProps {
  payment: BranchPayment;
  branchId: string;
  canSeeOrder: boolean;
  /** The actions under the amounts (D3j screens 34–35). */
  children?: ReactNode;
}

function Facts({ payment, branchId, canSeeOrder, children }: FactsProps) {
  const now = useNow();
  const due = dueText(payment.paymentDueAt, now, payment.labels.includes("STAFF_HOLD"));
  return (
    <Card role="complementary" aria-label="Số tiền" className="gap-3.5 p-5">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-body">
        <Fact label="Yêu cầu trả trước">{prepaymentLabel[payment.prepaymentRequirement]}</Fact>
        <Fact label="Cần trả trước">{formatVnd(payment.requiredPrepaymentAmount)}</Fact>
        <Fact label="Đã xác minh">{formatVnd(payment.verifiedNetPaidAmount)}</Fact>
        <Fact label="Còn thiếu">{formatVnd(outstandingDeposit(payment))}</Fact>
        {payment.refunds.length ? <Fact label="Đã hoàn">{formatVnd(payment.refundedAmount)}</Fact> : null}
        {/* The server's figure (BE #200): verifiedNetPaidAmount − open refunds, never < 0; never computed here. */}
        {payment.verifiedNetPaidAmount > 0 ? <Fact label="Còn hoàn được">{formatVnd(payment.refundableAmount)}</Fact> : null}
        {due ? <Fact label="Hạn thanh toán">{`${due.time} · ${due.note}`}</Fact> : null}
        {canSeeOrder ? <PickupFact branchId={branchId} orderId={payment.orderId} /> : null}
      </dl>
      {children}
    </Card>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-right font-medium tabular-nums">{children}</dd>
    </>
  );
}

/** "Giờ lấy" comes from the Order: the Payment does not carry the slot. */
function PickupFact({ branchId, orderId }: { branchId: string; orderId: string }) {
  const api = useApi();
  const { data } = useQuery(orderDetailQuery(api, branchId, orderId));
  if (!data) return null;
  const { slotStart, slotEnd } = data.fulfillment;
  return <Fact label="Giờ lấy">{slotStart ? slotLabel(slotStart, slotEnd) : "Sớm nhất"}</Fact>;
}
