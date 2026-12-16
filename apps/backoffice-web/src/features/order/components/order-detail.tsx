import { formatBranchTime, formatIsoDate, formatVnd, todayInBranch } from "@hayi/domain-utils";
import { Button, Card, Skeleton, StatusBadge } from "@hayi/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { PermissionGuard } from "../../../lib/permission-guard";
import { useWorkspace } from "../../../lib/workspace";
import { type BranchOrderDetail, orderDetailQuery } from "../api/orders";
import { isMaskedPhone, orderStatusLabel, paymentLabel, slotLabel } from "../order-board";
import { FALLBACK_POLL_MS, useBranchEvents } from "../hooks/use-branch-events";
import { OrderActions } from "./order-actions";

interface OrderDetailProps {
  branchId: string;
  orderId: string;
}

/** D3i screen 30: one Order for the counter (API 04 §3.1); the commands come with #105. */
export function OrderDetail(props: OrderDetailProps) {
  return (
    <PermissionGuard permission="ORDER_VIEW">
      <DetailScreen {...props} />
    </PermissionGuard>
  );
}

function BackLink({ branchId }: { branchId: string }) {
  return (
    <Link to="/branches/$branchId/orders" params={{ branchId }} className="text-label text-matcha-700 underline-offset-2 hover:underline">
      ← Bảng đơn
    </Link>
  );
}

function DetailScreen({ branchId, orderId }: OrderDetailProps) {
  const api = useApi();
  const stream = useBranchEvents(branchId);
  const { data, error, refetch, isFetching } = useQuery(
    orderDetailQuery(api, branchId, orderId, stream === "down" ? FALLBACK_POLL_MS : false),
  );

  if (!data) {
    return (
      <>
        <BackLink branchId={branchId} />
        {error ? (
          errorCode(error) === "ORDER_NOT_FOUND" ? (
            <FormAlert tone="warning">Không tìm thấy đơn này ở chi nhánh đang chọn.</FormAlert>
          ) : (
            <div className="grid justify-items-start gap-2">
              <FormAlert tone="danger">Chưa tải được đơn. Kiểm tra mạng rồi thử lại.</FormAlert>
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
  return <Detail order={data} branchId={branchId} />;
}

function Detail({ order, branchId }: { order: BranchOrderDetail; branchId: string }) {
  const status = orderStatusLabel(order.status);
  const payment = paymentLabel(order.payment.method, order.payment.settlementStatus);
  const tz = order.branch.timezone;
  const { requestedDate, slotStart, slotEnd } = order.fulfillment;
  const day = requestedDate === todayInBranch(new Date(), tz) ? "hôm nay" : formatIsoDate(requestedDate);
  const masked = isMaskedPhone(order.recipient.phone);
  const canSeePayment = useWorkspace().permissions.has("PAYMENT_VIEW");

  return (
    <>
      <BackLink branchId={branchId} />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-heading-lg tabular-nums">{`Đơn ${order.orderCode}`}</h1>
        <StatusBadge tone={status.tone} dot>
          {status.label}
        </StatusBadge>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="grid gap-4">
          <Card className="gap-3 p-5" aria-labelledby="order-items">
            <h2 id="order-items" className="text-title">
              Món
            </h2>
            <ul className="grid gap-3">
              {order.items.map((line) => (
                <li key={line.orderItemId} className="flex gap-3 text-body">
                  <span className="tabular-nums">{`${line.quantity}×`}</span>
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="font-medium">
                      {line.variantName ? `${line.productName} · ${line.variantName}` : line.productName}
                    </span>
                    {line.options.length ? (
                      <span className="text-caption text-ink-muted">{line.options.map((o) => o.optionItemName).join(", ")}</span>
                    ) : null}
                    {line.note ? <span className="text-caption text-ink-muted">{`Ghi chú: “${line.note}”`}</span> : null}
                  </span>
                  <span className="tabular-nums">{formatVnd(line.netLineTotal)}</span>
                </li>
              ))}
            </ul>
            <div className="flex justify-between border-t border-line pt-2 text-body font-semibold">
              <span>{order.payment.method === "PAY_AT_STORE" ? "Tổng · trả tại quầy" : "Tổng"}</span>
              <span className="tabular-nums">{formatVnd(order.totals.grandTotal)}</span>
            </div>
          </Card>

          <Card className="gap-1.5 p-5" aria-labelledby="order-recipient">
            <h2 id="order-recipient" className="text-title">
              Người nhận
            </h2>
            <span>
              {order.recipient.name} · <span className="tabular-nums">{order.recipient.phone}</span>
            </span>
            {masked ? <span className="text-caption text-ink-muted">Số đã che: cần quyền xem thông tin khách.</span> : null}
            <span>
              {`Lấy ${slotStart ? slotLabel(slotStart, slotEnd) : "sớm nhất"} ${day}`}
              {order.customerNote ? ` · Ghi chú: “${order.customerNote}”` : ""}
            </span>
          </Card>

          <Card className="gap-1.5 p-5" aria-labelledby="order-timeline">
            <h2 id="order-timeline" className="text-title">
              Lịch sử
            </h2>
            <ol className="grid gap-1 text-caption text-ink-muted">
              {order.timeline.map((entry) => (
                <li key={`${entry.status}-${entry.at}`}>
                  <span className="tabular-nums">{formatBranchTime(entry.at, tz)}</span> {entry.status === "PENDING" ? "Đặt đơn" : orderStatusLabel(entry.status).label}
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <Card role="region" className="gap-2.5 p-5" aria-labelledby="order-actions">
          <h2 id="order-actions" className="text-title">
            Thao tác
          </h2>
          <OrderActions order={order} branchId={branchId} />
          <StatusBadge tone={payment.tone} className="self-start justify-self-start">
            {payment.label}
          </StatusBadge>
          {canSeePayment ? (
            <Link
              to="/branches/$branchId/payments/$paymentId"
              params={{ branchId, paymentId: order.payment.paymentId }}
              className="text-label text-matcha-700 underline-offset-2 hover:underline"
            >
              Mở thanh toán
            </Link>
          ) : null}
        </Card>
      </div>
    </>
  );
}
