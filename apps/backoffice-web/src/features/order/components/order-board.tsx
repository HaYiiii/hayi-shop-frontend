import { formatIsoDate, formatVnd, todayInBranch } from "@hayi/domain-utils";
import { Button, Card, Chip, ChipGroup, Field, Skeleton, StatusBadge, Table, Tabs } from "@hayi/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { PermissionGuard } from "../../../lib/permission-guard";
import { scopeLabel } from "../../../lib/scope";
import { useWorkspace } from "../../../lib/workspace";
import { Pager, SearchFilter } from "../../catalog/components/product-list";
import {
  type BoardFilters,
  type BulkAction,
  type BulkResult,
  ORDER_PAGE_SIZE,
  type OrderBoardItem,
  type OrderStatus,
  type StaffOrderAction,
  boardQuery,
} from "../api/orders";
import {
  actionLabel,
  doneLabel,
  failureReason,
  groupBySlot,
  groupByStatus,
  orderStatusLabel,
  paymentLabel,
  prepaymentState,
  slotCountdown,
  slotLabel,
} from "../order-board";
import { type PrepaymentShortfall, prepaymentShortfall } from "../../payment/payment-actions";
import { PrepaymentDialog } from "./prepayment-dialog";
import { pollInterval, useBranchEvents } from "../hooks/use-branch-events";
import { useBulkCommand, useOrderCommand } from "./order-commands";
import { LiveBadge } from "./live-badge";

interface OrderBoardProps {
  branchId: string;
  filters: BoardFilters;
  onFiltersChange: (filters: BoardFilters) => void;
}

/** Status filters the API can answer (API 04 §3.1 `status`). */
const statusChips: { status: OrderStatus | undefined; label: string }[] = [
  { status: undefined, label: "Tất cả" },
  { status: "PENDING", label: "Chờ xác nhận" },
  { status: "CONFIRMED", label: "Đã xác nhận" },
  { status: "PREPARING", label: "Đang pha" },
  { status: "READY", label: "Sẵn sàng lấy" },
  { status: "COMPLETED", label: "Hoàn tất" },
  { status: "CANCELLED", label: "Đã huỷ" },
];

/** Payment filters (`paymentState`, the Payment settlement status; sent with the day, BE #163). D3j screen 37. */
const payChips: { pay: BoardFilters["pay"]; label: string }[] = [
  { pay: undefined, label: "Tất cả" },
  { pay: "UNPAID", label: "Chưa trả" },
  { pay: "PARTIALLY_PAID", label: "Trả một phần" },
  { pay: "PAID", label: "Đã trả đủ" },
];

/** Commands the bulk bar offers (Staff Ops §16.9); cancelling needs a reason per order, so it stays per order. */
const bulkActions: BulkAction[] = ["CONFIRM", "START_PREPARING", "MARK_READY", "COMPLETE"];

const bulkVerb: Record<BulkAction, string> = {
  CONFIRM: "Xác nhận",
  START_PREPARING: "Bắt đầu pha",
  MARK_READY: "Báo sẵn sàng",
  COMPLETE: "Khách đã nhận",
};

/** The one forward command a row offers: the first allowed one that is not a cancel. */
function rowAction(item: OrderBoardItem): Exclude<StaffOrderAction, "CANCEL"> | undefined {
  return item.allowedActions.find((a): a is Exclude<StaffOrderAction, "CANCEL"> => a !== "CANCEL");
}

type Notice = { tone: "success" | "danger" | "warning"; text: string };

interface BulkOutcome {
  action: BulkAction;
  results: BulkResult[];
  codes: Map<string, string>;
}

/** D3i screens 8–9, 31: the Branch's Orders of one day, per slot or per status (API 04 §3.1), with commands. */
export function OrderBoard(props: OrderBoardProps) {
  const { scope, branches, permissions } = useWorkspace();
  const today = todayInBranch();
  const date = props.filters.date ?? today;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="font-display text-heading-lg text-balance">Bảng đơn</h1>
          <p className="text-label font-normal text-ink-muted">
            <span>{scopeLabel(scope, branches)}</span>
            {` · ${date === today ? `Hôm nay · ${formatIsoDate(date)}` : formatIsoDate(date)}`}
          </p>
        </div>
        {permissions.has("ORDER_CREATE_ON_BEHALF") ? (
          <Button asChild variant="outline">
            <Link to="/branches/$branchId/orders/new" params={{ branchId: props.branchId }}>
              + Tạo đơn hộ
            </Link>
          </Button>
        ) : null}
      </div>
      <PermissionGuard permission="ORDER_VIEW">
        <BoardScreen {...props} />
      </PermissionGuard>
    </>
  );
}

function BoardScreen({ branchId, filters, onFiltersChange }: OrderBoardProps) {
  const api = useApi();
  const today = todayInBranch();
  const date = filters.date ?? today;
  const stream = useBranchEvents(branchId);
  const { data, error, refetch, isFetching, isPlaceholderData } = useQuery(
    boardQuery(api, branchId, filters, date, pollInterval(stream, 60_000)),
  );
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState<Notice | null>(null);
  const [outcome, setOutcome] = useState<BulkOutcome | null>(null);
  const [refused, setRefused] = useState<{ item: OrderBoardItem; action: StaffOrderAction; shortfall: PrepaymentShortfall } | null>(null);
  const command = useOrderCommand(branchId);
  const bulk = useBulkCommand(branchId);

  // Every change but paging starts again from the first page, with nothing selected.
  const change = (next: Partial<BoardFilters>) => {
    setSelected(new Set());
    onFiltersChange({ ...filters, page: undefined, ...next });
  };
  const filtered = Boolean(filters.status || filters.q || filters.slot || filters.pay);

  // Only Orders still on this page count as selected.
  const onPage = data?.items.filter((i) => selected.has(i.orderId)) ?? [];

  function runRow(item: OrderBoardItem, action: StaffOrderAction) {
    if (command.isPending) return;
    setNotice(null);
    command.mutate(
      { orderId: item.orderId, action },
      {
        onSuccess: () => setNotice({ tone: "success", text: `${doneLabel(action)} đơn ${item.orderCode}.` }),
        onError: (e) => {
          const shortfall = prepaymentShortfall(e);
          if (shortfall) {
            setRefused({ item, action, shortfall });
            return;
          }
          setNotice({
            tone: errorCode(e) === "ORDER_INVALID_TRANSITION" ? "warning" : "danger",
            text:
              errorCode(e) === "CHECKLIST_INCOMPLETE"
                ? `${item.orderCode}: checklist pha chế chưa xong. Mở đơn để báo sẵn sàng có lý do, hoặc đánh dấu ly xong ở Màn pha chế.`
                : `${item.orderCode}: ${failureReason(errorCode(e))}.${errorCode(e) === "ORDER_INVALID_TRANSITION" ? " Bảng đã tải lại." : ""}`,
          });
        },
      },
    );
  }

  function runBulk(action: BulkAction) {
    if (bulk.isPending) return;
    const targets = onPage.filter((i) => i.allowedActions.includes(action));
    if (targets.length === 0) return;
    setNotice(null);
    setOutcome(null);
    bulk.mutate(
      { action, orderIds: targets.map((t) => t.orderId) },
      {
        onSuccess: ({ results }) => {
          setOutcome({ action, results, codes: new Map(targets.map((t) => [t.orderId, t.orderCode])) });
          setSelected(new Set());
        },
        // Request-level refusals (e.g. 403 PERMISSION_DENIED: the command's permission is checked once) say why.
        onError: (e) => setNotice({ tone: "danger", text: `Chưa thực hiện được thao tác hàng loạt: ${failureReason(errorCode(e))}.` }),
      },
    );
  }

  const toggle = (orderId: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(orderId);
      else next.delete(orderId);
      return next;
    });

  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <Field.Root className="w-[170px]">
          <Field.Label className="sr-only">Ngày lấy</Field.Label>
          <Field.Input
            type="date"
            name="date"
            value={date}
            onChange={(e) => {
              const value = e.currentTarget.value;
              change({ date: value && value !== today ? value : undefined, slot: undefined });
            }}
          />
        </Field.Root>
        <SearchFilter
          value={filters.q}
          onChange={(q) => change({ q })}
          label="Tìm đơn"
          placeholder="Mã đơn hoặc 4 số cuối SĐT…"
          maxLength={32}
        />
        <LiveBadge status={stream} />
      </div>

      <Tabs.Root value={filters.view ?? "SLOT"} onValueChange={(v) => change({ view: v === "STATUS" ? "STATUS" : undefined })}>
        <Tabs.List aria-label="Cách xem">
          <Tabs.Tab value="SLOT">Theo khung giờ</Tabs.Tab>
          <Tabs.Tab value="STATUS">Theo trạng thái</Tabs.Tab>
        </Tabs.List>
      </Tabs.Root>

      <div className="grid gap-2">
        <ChipGroup aria-label="Lọc theo trạng thái">
          {statusChips.map((chip) => (
            <Chip key={chip.label} pressed={filters.status === chip.status} onClick={() => change({ status: chip.status })}>
              {chip.label}
            </Chip>
          ))}
        </ChipGroup>
        <ChipGroup aria-label="Lọc theo thanh toán">
          <span className="text-label text-ink-muted">Thanh toán:</span>
          {payChips.map((chip) => (
            <Chip key={chip.label} pressed={filters.pay === chip.pay} onClick={() => change({ pay: chip.pay })}>
              {chip.label}
            </Chip>
          ))}
          {filters.slot ? (
            <Chip pressed onClick={() => change({ slot: undefined })} aria-label={`Bỏ lọc khung ${filters.slot}`}>
              {`Khung ${filters.slot} ×`}
            </Chip>
          ) : null}
        </ChipGroup>
      </div>

      {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}
      {outcome ? <BulkOutcomeNotice outcome={outcome} branchId={branchId} /> : null}
      {refused ? (
        <PrepaymentDialog
          orderCode={refused.item.orderCode}
          verb={refused.action === "START_PREPARING" ? "bắt đầu pha" : "xác nhận"}
          shortfall={refused.shortfall}
          onClose={() => setRefused(null)}
          // The Board item has no payment id: the Order detail links on to its payment.
          next={
            <Button asChild>
              <Link to="/branches/$branchId/orders/$orderId" params={{ branchId, orderId: refused.item.orderId }}>
                Mở đơn
              </Link>
            </Button>
          }
        />
      ) : null}

      {onPage.length > 0 ? (
        <div
          role="toolbar"
          aria-label="Thao tác hàng loạt"
          className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-paper px-4 py-2.5"
        >
          <span className="text-label font-semibold tabular-nums">{`Đã chọn ${onPage.length} đơn`}</span>
          {bulkActions.map((action) => {
            const count = onPage.filter((i) => i.allowedActions.includes(action)).length;
            return count > 0 ? (
              <Button
                key={action}
                density="compact"
                variant={action === "CONFIRM" ? "primary" : "outline"}
                busy={bulk.isPending && bulk.variables?.action === action}
                onClick={() => runBulk(action)}
              >
                {`${bulkVerb[action]} ${count} đơn`}
              </Button>
            ) : null;
          })}
          <Button density="compact" variant="outline" className="ml-auto" onClick={() => setSelected(new Set())}>
            Bỏ chọn
          </Button>
        </div>
      ) : null}

      {!data ? (
        error ? (
          <div className="grid justify-items-start gap-2">
            <FormAlert tone="danger">Chưa tải được bảng đơn. Kiểm tra mạng rồi thử lại.</FormAlert>
            <Button variant="outline" busy={isFetching} onClick={() => void refetch()}>
              Thử lại
            </Button>
          </div>
        ) : (
          <Skeleton className="h-80 w-full" />
        )
      ) : data.items.length === 0 ? (
        <Card className="grid justify-items-start gap-3 p-6 text-body text-ink-muted">
          <p>{filtered ? "Không có đơn nào khớp bộ lọc." : "Chưa có đơn nào lấy trong ngày này."}</p>
          {filtered ? (
            <Button
              variant="outline"
              density="compact"
              onClick={() => change({ status: undefined, q: undefined, slot: undefined, pay: undefined })}
            >
              Bỏ lọc
            </Button>
          ) : null}
        </Card>
      ) : (
        <div className="grid gap-4" aria-busy={isPlaceholderData || undefined}>
          {filters.view === "STATUS" ? (
            <StatusColumns items={data.items} branchId={branchId} onAction={runRow} pending={command.isPending ? command.variables : undefined} />
          ) : (
            <SlotSections
              items={data.items}
              branchId={branchId}
              selected={selected}
              onToggle={toggle}
              onAction={runRow}
              onOnlySlot={filters.slot ? undefined : (slot) => change({ slot })}
              pending={command.isPending ? command.variables : undefined}
            />
          )}
          {data.page.totalPages > 1 ? (
            <Pager
              page={data.page.number}
              totalItems={data.page.totalItems}
              totalPages={data.page.totalPages}
              pageSize={ORDER_PAGE_SIZE}
              unit="đơn"
              onPage={(page) => onFiltersChange({ ...filters, page: page || undefined })}
            />
          ) : null}
        </div>
      )}
    </>
  );
}

/** D3i screen 31: "Đã xác nhận 3/4 đơn", then each Order that failed with why and a link to it. */
function BulkOutcomeNotice({ outcome, branchId }: { outcome: BulkOutcome; branchId: string }) {
  const failed = outcome.results.filter((r) => r.status === "FAILED");
  const done = outcome.results.length - failed.length;
  return (
    <div
      role="status"
      className={`grid gap-1.5 rounded-md p-3 text-label font-medium ${failed.length ? "bg-warning-soft" : "bg-success-soft"}`}
    >
      <span className="tabular-nums">
        {`${doneLabel(outcome.action)} ${done}/${outcome.results.length} đơn.`}
        {failed.length ? ` ${failed.length} đơn chưa làm được:` : ""}
      </span>
      {failed.length ? (
        <ul className="grid gap-1">
          {failed.map((r) => (
            <li key={r.orderId}>
              <span className="tabular-nums">{outcome.codes.get(r.orderId) ?? r.orderId}</span>
              {` — ${failureReason(r.code)}. `}
              <Link
                to="/branches/$branchId/orders/$orderId"
                params={{ branchId, orderId: r.orderId }}
                className="text-matcha-700 underline underline-offset-2"
              >
                Mở đơn
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function OrderLink({ item, branchId }: { item: OrderBoardItem; branchId: string }) {
  return (
    <Link
      to="/branches/$branchId/orders/$orderId"
      params={{ branchId, orderId: item.orderId }}
      className="font-semibold tabular-nums text-matcha-700 underline-offset-2 hover:underline"
    >
      {item.orderCode}
    </Link>
  );
}

function StatusCell({ item }: { item: OrderBoardItem }) {
  const status = orderStatusLabel(item.status);
  return (
    <span className="flex flex-wrap items-center gap-1">
      <StatusBadge tone={item.isLate ? "danger" : status.tone} dot>
        {item.isLate ? `${status.label} · trễ` : status.label}
      </StatusBadge>
      {item.status === "PREPARING" ? (
        <span className="text-caption tabular-nums text-ink-muted">{`${item.checklistProgress.done}/${item.checklistProgress.total} ly xong`}</span>
      ) : null}
    </span>
  );
}

/** The payment, or for a QR Order not yet preparing, whether its prepayment allows the next step (D3j screen 37). */
function PaymentBadge({ item }: { item: OrderBoardItem }) {
  const prepayment = prepaymentState(item);
  const payment = prepayment ?? paymentLabel(item.payment.method, item.payment.settlementStatus);
  return (
    <span className="grid justify-items-start gap-0.5">
      <StatusBadge tone={payment.tone}>{payment.label}</StatusBadge>
      {prepayment?.hint ? <span className="text-caption text-ink-muted">{prepayment.hint}</span> : null}
    </span>
  );
}

interface RowActionProps {
  item: OrderBoardItem;
  onAction: (item: OrderBoardItem, action: StaffOrderAction) => void;
  pending: { orderId: string; action: StaffOrderAction } | undefined;
  block?: boolean;
}

function RowAction({ item, onAction, pending, block = false }: RowActionProps) {
  const action = rowAction(item);
  if (!action) return null;
  return (
    <Button
      density="compact"
      variant={action === "CONFIRM" ? "primary" : "outline"}
      className={block ? "w-full" : undefined}
      busy={pending?.orderId === item.orderId}
      aria-label={`${actionLabel(action)} ${item.orderCode}`}
      onClick={() => onAction(item, action)}
    >
      {actionLabel(action)}
    </Button>
  );
}

interface SlotSectionsProps {
  items: OrderBoardItem[];
  branchId: string;
  selected: ReadonlySet<string>;
  onToggle: (orderId: string, on: boolean) => void;
  onAction: RowActionProps["onAction"];
  /** Narrow the board to one slot; absent while a slot filter is on. */
  onOnlySlot: ((slotStart: string) => void) | undefined;
  pending: RowActionProps["pending"];
}

function SlotSections({ items, branchId, selected, onToggle, onAction, onOnlySlot, pending }: SlotSectionsProps) {
  return groupBySlot(items).map((group) => {
    const label = slotLabel(group.slotStart, group.slotEnd);
    const countdown = slotCountdown(group.minutesToSlot);
    const selectable = group.items.filter((i) => rowAction(i));
    const allSelected = selectable.length > 0 && selectable.every((i) => selected.has(i.orderId));
    return (
      <Card key={group.key} className="gap-0 overflow-hidden p-0">
        <section aria-label={`Khung ${label}`}>
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
            <h2 className="text-title tabular-nums">{label}</h2>
            {group.slotStart ? (
              <StatusBadge tone={countdown.tone} dot>
                {countdown.label}
              </StatusBadge>
            ) : null}
            <span className="ml-auto text-caption text-ink-muted tabular-nums">{`${group.items.length} đơn`}</span>
            {onOnlySlot && group.slotStart ? (
              <Button density="compact" variant="ghost" onClick={() => onOnlySlot(group.slotStart!)}>
                Chỉ xem khung này
              </Button>
            ) : null}
          </div>
          <Table.Root aria-label={`Đơn khung ${label}`}>
            <Table.Head>
              <Table.Row>
                <Table.HeaderCell className="w-10">
                  <input
                    type="checkbox"
                    aria-label={`Chọn mọi đơn khung ${label}`}
                    className="size-4 accent-matcha-700"
                    disabled={selectable.length === 0}
                    checked={allSelected}
                    onChange={(e) => {
                      const on = e.currentTarget.checked;
                      for (const i of selectable) onToggle(i.orderId, on);
                    }}
                  />
                </Table.HeaderCell>
                <Table.HeaderCell>Mã đơn</Table.HeaderCell>
                <Table.HeaderCell>Người nhận</Table.HeaderCell>
                <Table.HeaderCell>Món</Table.HeaderCell>
                <Table.HeaderCell>Tổng</Table.HeaderCell>
                <Table.HeaderCell>Thanh toán</Table.HeaderCell>
                <Table.HeaderCell>Trạng thái</Table.HeaderCell>
                <Table.HeaderCell>
                  <span className="sr-only">Thao tác</span>
                </Table.HeaderCell>
              </Table.Row>
            </Table.Head>
            <Table.Body>
              {group.items.map((item) => (
                <Table.Row key={item.orderId}>
                  <Table.Cell>
                    {rowAction(item) ? (
                      <input
                        type="checkbox"
                        aria-label={`Chọn ${item.orderCode}`}
                        className="size-4 accent-matcha-700"
                        checked={selected.has(item.orderId)}
                        onChange={(e) => onToggle(item.orderId, e.currentTarget.checked)}
                      />
                    ) : null}
                  </Table.Cell>
                  <Table.Cell>
                    <OrderLink item={item} branchId={branchId} />
                  </Table.Cell>
                  <Table.Cell>
                    {item.recipientName} · <span className="tabular-nums">{item.recipientPhoneMasked}</span>
                  </Table.Cell>
                  <Table.Cell className="tabular-nums">{`${item.checklistProgress.total} ly`}</Table.Cell>
                  <Table.Cell className="tabular-nums">{formatVnd(item.grandTotal)}</Table.Cell>
                  <Table.Cell>
                    <PaymentBadge item={item} />
                  </Table.Cell>
                  <Table.Cell>
                    <StatusCell item={item} />
                  </Table.Cell>
                  <Table.Cell className="text-right">
                    <RowAction item={item} onAction={onAction} pending={pending} />
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Root>
        </section>
      </Card>
    );
  });
}

interface StatusColumnsProps {
  items: OrderBoardItem[];
  branchId: string;
  onAction: RowActionProps["onAction"];
  pending: RowActionProps["pending"];
}

function StatusColumns({ items, branchId, onAction, pending }: StatusColumnsProps) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] items-start gap-3">
      {groupByStatus(items).map((column) => {
        const label = orderStatusLabel(column.status).label;
        return (
          <section key={column.status} aria-label={label} className="grid gap-2 rounded-lg bg-sunken p-3">
            <h2 className="flex items-center gap-2 text-label font-semibold">
              {label}
              <span className="rounded-pill bg-paper px-2 text-caption tabular-nums text-ink-muted">{column.items.length}</span>
            </h2>
            {column.items.length === 0 ? <p className="px-1 text-caption text-ink-muted">Không có đơn.</p> : null}
            {column.items.map((item) => (
              <article
                key={item.orderId}
                aria-label={item.orderCode}
                className={`grid gap-1.5 rounded-md border bg-paper p-3 text-body ${item.isLate ? "border-danger" : "border-line"}`}
              >
                <div className="flex items-center gap-2">
                  <OrderLink item={item} branchId={branchId} />
                  <span className="ml-auto text-caption tabular-nums text-ink-muted">
                    {item.slotStart ? `lấy ${item.slotStart}` : "lấy sớm nhất"}
                  </span>
                </div>
                <span>{`${item.recipientName} · ${item.checklistProgress.total} ly`}</span>
                <span className="flex flex-wrap gap-1">
                  <PaymentBadge item={item} />
                  {item.isLate ? (
                    <StatusBadge tone="danger" dot>
                      Trễ
                    </StatusBadge>
                  ) : null}
                </span>
                {item.status === "PREPARING" ? (
                  <span className="text-caption tabular-nums text-ink-muted">{`${item.checklistProgress.done}/${item.checklistProgress.total} ly xong`}</span>
                ) : null}
                <RowAction item={item} onAction={onAction} pending={pending} block />
              </article>
            ))}
          </section>
        );
      })}
    </div>
  );
}
