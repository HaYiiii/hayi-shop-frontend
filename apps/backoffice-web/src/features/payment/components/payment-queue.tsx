import { formatIsoDate, formatVnd, todayInBranch } from "@hayi/domain-utils";
import { Button, Card, Chip, ChipGroup, Skeleton, StatusBadge, Table } from "@hayi/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { PermissionGuard } from "../../../lib/permission-guard";
import { Pager } from "../../catalog/components/product-list";
import { LiveBadge } from "../../order/components/live-badge";
import { pollInterval, useBranchEvents } from "../../order/hooks/use-branch-events";
import { REVIEW_PAGE_SIZE, type PaymentReviewItem, type ReviewFilters, reviewQueueQuery } from "../api/payment-review";
import { dueText, isRefundLabel, labelChips, openRefundText, reportedText, reviewLabel } from "../payment-review";
import { useNow } from "../use-now";

/**
 * While live, the queue still reloads on this timer: a transfer reported by the customer does not yet send
 * `payment.changed` on the Branch stream, and the countdowns move.
 */
const LIVE_RELOAD_MS = 30_000;

interface PaymentQueueProps {
  branchId: string;
  filters: ReviewFilters;
  onFiltersChange: (filters: ReviewFilters) => void;
}

/** D3j screen 33: the Branch's Payments to review, by label (API 05 §3.1, Staff Ops §16.6). */
export function PaymentQueue(props: PaymentQueueProps) {
  return (
    <PermissionGuard permission="PAYMENT_VIEW">
      <QueueScreen {...props} />
    </PermissionGuard>
  );
}

function QueueScreen({ branchId, filters, onFiltersChange }: PaymentQueueProps) {
  const api = useApi();
  const stream = useBranchEvents(branchId);
  const now = useNow();
  const { data, error, refetch, isFetching, isPlaceholderData } = useQuery(
    reviewQueueQuery(api, branchId, filters, pollInterval(stream, LIVE_RELOAD_MS)),
  );
  const shown = isPlaceholderData ? undefined : data;
  const filter = labelChips.find((c) => c.value === filters.label) ?? labelChips[0]!;

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-heading-lg text-balance">Duyệt thanh toán</h1>
        <LiveBadge status={stream} />
        <span className="ml-auto text-caption text-ink-muted">Sắp theo hạn thanh toán, gần nhất trước</span>
      </div>

      <ChipGroup aria-label="Lọc theo nhãn">
        {labelChips.map((chip) => {
          const pressed = chip.value === filters.label;
          return (
            <Chip key={chip.label} pressed={pressed} onClick={() => onFiltersChange({ label: chip.value })}>
              {pressed && shown ? `${chip.label} ${shown.page.totalItems}` : chip.label}
            </Chip>
          );
        })}
      </ChipGroup>

      {!data ? (
        error ? (
          <div className="grid justify-items-start gap-2">
            <FormAlert tone="danger">
              {errorCode(error) === "PERMISSION_DENIED" || errorCode(error) === "BRANCH_SCOPE_DENIED"
                ? "Bạn không có quyền xem thanh toán ở chi nhánh này."
                : "Chưa tải được hàng đợi thanh toán. Kiểm tra mạng rồi thử lại."}
            </FormAlert>
            <Button variant="outline" busy={isFetching} onClick={() => void refetch()}>
              Thử lại
            </Button>
          </div>
        ) : (
          <Skeleton className="h-80 w-full" />
        )
      ) : data.items.length === 0 ? (
        <Card className="grid justify-items-center gap-2 p-8 text-center">
          <p className="text-title">
            {filters.label ? `Không còn khoản nào ${filter.label.toLowerCase()}` : "Không còn khoản nào cần duyệt"}
          </p>
          <p className="text-body text-ink-muted">
            {isRefundLabel(filters.label) ? "Hoàn tiền mới sẽ hiện ở đây ngay." : "Khoản mới khách báo chuyển sẽ hiện ở đây ngay."}
          </p>
          {filters.label ? (
            <Button variant="outline" onClick={() => onFiltersChange({})}>
              Xem tất cả nhãn
            </Button>
          ) : null}
        </Card>
      ) : (
        <div className="grid gap-4" aria-busy={isPlaceholderData || undefined}>
          <Table.Root aria-label="Thanh toán cần duyệt">
            <Table.Head>
              <Table.Row>
                <Table.HeaderCell>Mã đơn</Table.HeaderCell>
                <Table.HeaderCell>Nhãn</Table.HeaderCell>
                <Table.HeaderCell>Hoàn tiền</Table.HeaderCell>
                <Table.HeaderCell>Khách báo chuyển</Table.HeaderCell>
                <Table.HeaderCell numeric>Cần trả trước</Table.HeaderCell>
                <Table.HeaderCell numeric>Đã xác minh</Table.HeaderCell>
                <Table.HeaderCell>Hạn thanh toán</Table.HeaderCell>
                <Table.HeaderCell>Giờ lấy</Table.HeaderCell>
              </Table.Row>
            </Table.Head>
            <Table.Body>
              {data.items.map((item) => (
                <QueueRow key={item.paymentId} item={item} branchId={branchId} now={now} />
              ))}
            </Table.Body>
          </Table.Root>
          {data.page.totalPages > 1 ? (
            <Pager
              page={data.page.number}
              totalItems={data.page.totalItems}
              totalPages={data.page.totalPages}
              pageSize={REVIEW_PAGE_SIZE}
              unit="khoản"
              onPage={(page) => onFiltersChange({ ...filters, page: page || undefined })}
            />
          ) : null}
        </div>
      )}
      <p className="text-caption text-ink-muted">
        Nhãn do hệ thống tính từ tiền đã xác minh, hạn và trạng thái giữ. Bấm mã đơn để kiểm tra chứng từ. Đơn đã huỷ vẫn ở
        hàng đợi khi còn hoàn tiền chưa xong. “Hoàn do huỷ đơn”: hệ thống tạo khi huỷ đơn đã trả, cần kiểm tra số tiền.
        “Chờ duyệt hoàn”: nhân viên tạo, chờ người có quyền duyệt. “Đang hoàn tiền”: đã duyệt hoặc đang chuyển.
      </p>
    </>
  );
}

function QueueRow({ item, branchId, now }: { item: PaymentReviewItem; branchId: string; now: Date }) {
  const reported = reportedText(item);
  const refund = item.openRefund ? openRefundText(item.openRefund, now) : null;
  const due = dueText(item.paymentDueAt, now, item.labels.includes("STAFF_HOLD"));
  const otherDay = item.requestedDate !== todayInBranch(now);
  return (
    <Table.Row className="[&>td]:align-top">
      <Table.Cell>
        <Link
          to="/branches/$branchId/payments/$paymentId"
          params={{ branchId, paymentId: item.paymentId }}
          translate="no"
          className="font-semibold text-matcha-700 underline-offset-2 hover:underline"
        >
          {item.orderCode}
        </Link>
        {/* A cancelled Order stays here while its refund is open (BH1, BK10). */}
        {item.orderStatus === "CANCELLED" ? <span className="block text-caption text-ink-muted">Đơn đã huỷ</span> : null}
      </Table.Cell>
      <Table.Cell>
        <span className="flex flex-wrap gap-1">
          {item.labels.map((label) => {
            const { label: text, tone } = reviewLabel(label);
            return (
              <StatusBadge key={label} tone={tone} dot>
                {text}
              </StatusBadge>
            );
          })}
        </span>
      </Table.Cell>
      <Table.Cell>
        {refund ? (
          <span className="grid">
            <span>
              {formatVnd(refund.amount)} · {refund.who}
              {refund.more > 0 ? (
                <>
                  {" "}
                  <span className="text-caption font-medium text-ink-muted">+{refund.more}</span>
                  <span className="sr-only">hoàn tiền khác đang mở</span>
                </>
              ) : null}
            </span>
            <span className="text-caption text-ink-muted">{refund.meta}</span>
          </span>
        ) : (
          <span className="text-ink-muted">
            <span aria-hidden="true">—</span>
            <span className="sr-only">Không có hoàn tiền</span>
          </span>
        )}
      </Table.Cell>
      <Table.Cell>
        {reported ? (
          <span className="grid">
            <span>
              <span translate="no">{reported.code}</span> · {formatVnd(reported.amount)}
            </span>
            <span className="text-caption text-ink-muted">{reported.meta}</span>
            {reported.warning ? <span className="text-caption font-medium text-warning">{reported.warning}</span> : null}
          </span>
        ) : (
          <span className="text-ink-muted">Chưa báo chuyển</span>
        )}
      </Table.Cell>
      <Table.Cell numeric>{formatVnd(item.requiredPrepaymentAmount)}</Table.Cell>
      <Table.Cell numeric>{formatVnd(item.verifiedNetPaidAmount)}</Table.Cell>
      <Table.Cell>
        {due ? (
          <span className="whitespace-nowrap">
            <span>{due.time}</span> <span className={due.late ? "text-danger" : "text-ink-muted"}>{`· ${due.note}`}</span>
          </span>
        ) : (
          <span className="text-ink-muted">—</span>
        )}
      </Table.Cell>
      <Table.Cell>
        <span className="whitespace-nowrap">{item.slotStart}</span>
        {otherDay ? <span className="block text-caption text-ink-muted">{formatIsoDate(item.requestedDate)}</span> : null}
      </Table.Cell>
    </Table.Row>
  );
}
