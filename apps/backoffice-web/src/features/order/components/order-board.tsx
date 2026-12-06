import { formatIsoDate, formatVnd, todayInBranch } from "@hayi/domain-utils";
import { Button, Card, Chip, ChipGroup, Field, Skeleton, StatusBadge, Table, Tabs } from "@hayi/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { PermissionGuard } from "../../../lib/permission-guard";
import { scopeLabel } from "../../../lib/scope";
import { useWorkspace } from "../../../lib/workspace";
import { Pager, SearchFilter } from "../../catalog/components/product-list";
import { type BoardFilters, ORDER_PAGE_SIZE, type OrderBoardItem, type OrderStatus, boardQuery } from "../api/orders";
import { groupBySlot, groupByStatus, orderStatusLabel, paymentLabel, slotCountdown, slotLabel } from "../order-board";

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

/** D3i screens 8–9: the Branch's Orders of one day, per slot or per status (API 04 §3.1). */
export function OrderBoard(props: OrderBoardProps) {
  const { scope, branches } = useWorkspace();
  const today = todayInBranch();
  const date = props.filters.date ?? today;
  return (
    <>
      <div className="grid gap-1">
        <h1 className="font-display text-heading-lg text-balance">Bảng đơn</h1>
        <p className="text-label font-normal text-ink-muted">
          <span>{scopeLabel(scope, branches)}</span>
          {` · ${date === today ? `Hôm nay · ${formatIsoDate(date)}` : formatIsoDate(date)}`}
        </p>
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
  const { data, error, refetch, isFetching, isPlaceholderData } = useQuery(boardQuery(api, branchId, filters, date));
  // Every change but paging starts again from the first page.
  const change = (next: Partial<BoardFilters>) => onFiltersChange({ ...filters, page: undefined, ...next });
  const filtered = Boolean(filters.status || filters.q);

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
                change({ date: value && value !== today ? value : undefined });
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
      </div>

      <Tabs.Root value={filters.view ?? "SLOT"} onValueChange={(v) => change({ view: v === "STATUS" ? "STATUS" : undefined })}>
        <Tabs.List aria-label="Cách xem">
          <Tabs.Tab value="SLOT">Theo khung giờ</Tabs.Tab>
          <Tabs.Tab value="STATUS">Theo trạng thái</Tabs.Tab>
        </Tabs.List>
      </Tabs.Root>

      <ChipGroup aria-label="Lọc theo trạng thái">
        {statusChips.map((chip) => (
          <Chip key={chip.label} pressed={filters.status === chip.status} onClick={() => change({ status: chip.status })}>
            {chip.label}
          </Chip>
        ))}
      </ChipGroup>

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
            <Button variant="outline" density="compact" onClick={() => change({ status: undefined, q: undefined })}>
              Bỏ lọc
            </Button>
          ) : null}
        </Card>
      ) : (
        <div className="grid gap-4" aria-busy={isPlaceholderData || undefined}>
          {filters.view === "STATUS" ? (
            <StatusColumns items={data.items} branchId={branchId} />
          ) : (
            <SlotSections items={data.items} branchId={branchId} />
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

function PaymentBadge({ item }: { item: OrderBoardItem }) {
  const payment = paymentLabel(item.payment.method, item.payment.settlementStatus);
  return <StatusBadge tone={payment.tone}>{payment.label}</StatusBadge>;
}

function SlotSections({ items, branchId }: { items: OrderBoardItem[]; branchId: string }) {
  return groupBySlot(items).map((group) => {
    const label = slotLabel(group.slotStart, group.slotEnd);
    const countdown = slotCountdown(group.minutesToSlot);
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
          </div>
          <Table.Root aria-label={`Đơn khung ${label}`}>
            <Table.Head>
              <Table.Row>
                <Table.HeaderCell>Mã đơn</Table.HeaderCell>
                <Table.HeaderCell>Người nhận</Table.HeaderCell>
                <Table.HeaderCell>Món</Table.HeaderCell>
                <Table.HeaderCell>Tổng</Table.HeaderCell>
                <Table.HeaderCell>Thanh toán</Table.HeaderCell>
                <Table.HeaderCell>Trạng thái</Table.HeaderCell>
              </Table.Row>
            </Table.Head>
            <Table.Body>
              {group.items.map((item) => (
                <Table.Row key={item.orderId}>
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
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Root>
        </section>
      </Card>
    );
  });
}

function StatusColumns({ items, branchId }: { items: OrderBoardItem[]; branchId: string }) {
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
              </article>
            ))}
          </section>
        );
      })}
    </div>
  );
}
