import { todayInBranch } from "@hayi/domain-utils";
import { Button, Chip, ChipGroup, Dialog, EmptyState, Skeleton, cn } from "@hayi/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { PermissionGuard } from "../../../lib/permission-guard";
import { scopeLabel } from "../../../lib/scope";
import { useWorkspace } from "../../../lib/workspace";
import {
  type PreparationItem,
  type PreparationLine,
  type PreparationQueue,
  type UnitRef,
  lateFirst,
  preparationKeys,
  preparationQueueQuery,
  progressOf,
  setUnit,
  withUnit,
} from "../api/preparation";
import { failureReason } from "../order-board";
import { pollInterval, useBranchEvents } from "../hooks/use-branch-events";
import { LiveBadge } from "./live-badge";
import { OverrideDialog, useOrderCommand } from "./order-commands";

type Notice = { tone: "danger" | "warning" | "success"; text: string };

/** D3b screen 10 (Barista): the preparation queue for a counter tablet (API 04 §3.4, Staff Ops §16.4–16.5). */
export function BaristaScreen({ branchId }: { branchId: string }) {
  const { scope, branches } = useWorkspace();
  return (
    <>
      <h1 className="font-display text-heading-lg">
        Màn pha chế <span className="text-title font-medium text-ink-muted">· {scopeLabel(scope, branches)}</span>
      </h1>
      <PermissionGuard permission="ORDER_PREPARE">
        <Queue branchId={branchId} />
      </PermissionGuard>
    </>
  );
}

function useUnitToggle(branchId: string, date: string, onNotice: (n: Notice | null) => void) {
  const api = useApi();
  const queryClient = useQueryClient();
  const key = preparationKeys.queue(branchId, date);
  return useMutation({
    mutationFn: ({ unit, done }: { unit: UnitRef; done: boolean; orderCode: string }) => setUnit(api, branchId, unit, done),
    // Optimistic: the cup flips at once and flips back if the server refuses (FE #106).
    onMutate: async ({ unit, done }) => {
      onNotice(null);
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<PreparationQueue>(key);
      if (before) queryClient.setQueryData(key, withUnit(before, unit, done ? "DONE" : "NOT_STARTED"));
      return { before };
    },
    onError: (error, { orderCode }, context) => {
      if (context?.before) queryClient.setQueryData(key, context.before);
      const changed = errorCode(error) === "ORDER_INVALID_TRANSITION";
      onNotice({
        tone: changed ? "warning" : "danger",
        text: changed
          ? `Đơn ${orderCode} vừa đổi trạng thái ở nơi khác. Màn đã tải lại.`
          : `Chưa lưu được ly vừa đánh dấu của đơn ${orderCode}. Bạn bấm lại nhé.`,
      });
    },
    // Reload once the tap is settled, so a refetch started meanwhile cannot bring back the old state for good.
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

function Queue({ branchId }: { branchId: string }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { permissions } = useWorkspace();
  const date = todayInBranch();
  const stream = useBranchEvents(branchId);
  const { data, error, refetch, isFetching } = useQuery(preparationQueueQuery(api, branchId, date, pollInterval(stream, 60_000)));
  const [slot, setSlot] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [override, setOverride] = useState<PreparationItem | null>(null);
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const toggle = useUnitToggle(branchId, date, setNotice);
  const command = useOrderCommand(branchId);
  const canOverride = permissions.has("ORDER_READY_OVERRIDE");

  const reloadQueue = () => queryClient.invalidateQueries({ queryKey: preparationKeys.queue(branchId, date) });

  function run(item: PreparationItem, action: "START_PREPARING" | "MARK_READY", reason?: string) {
    if (command.isPending) return;
    setNotice(null);
    setOverrideError(null);
    command.mutate(
      { orderId: item.orderId, action, ...(reason && { body: { reason, override: true } }) },
      {
        onSuccess: () => {
          setOverride(null);
          setNotice({
            tone: "success",
            text: action === "MARK_READY" ? `Đơn ${item.orderCode} đã sẵn sàng.` : `Bắt đầu pha đơn ${item.orderCode}.`,
          });
        },
        onError: (e) => {
          const code = errorCode(e);
          if (reason && code !== "ORDER_INVALID_TRANSITION") {
            setOverrideError(`Chưa thực hiện được: ${failureReason(code)}.`);
            return;
          }
          setOverride(null);
          setNotice({ tone: code === "ORDER_INVALID_TRANSITION" ? "warning" : "danger", text: `${item.orderCode}: ${failureReason(code)}.` });
        },
        onSettled: () => void reloadQueue(),
      },
    );
  }

  if (!data) {
    return error ? (
      <div className="grid justify-items-start gap-2">
        <FormAlert tone="danger">Chưa tải được danh sách cần pha. Kiểm tra mạng rồi thử lại.</FormAlert>
        <Button variant="outline" density="touch" busy={isFetching} onClick={() => void refetch()}>
          Thử lại
        </Button>
      </div>
    ) : (
      <Skeleton className="h-96 w-full" />
    );
  }

  const slots = [...new Set(data.items.map((i) => i.slotStart).filter((s): s is string => s !== null))].sort();
  const shown = lateFirst(data.items.filter((i) => slot === null || i.slotStart === slot));

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <ChipGroup aria-label="Lọc theo khung giờ">
          <Chip pressed={slot === null} className="h-12 text-body-lg" onClick={() => setSlot(null)}>
            {`Cần làm · ${data.items.length} đơn`}
          </Chip>
          {slots.map((s) => (
            <Chip key={s} pressed={slot === s} className="h-12 text-body-lg tabular-nums" onClick={() => setSlot(s)}>
              {s}
            </Chip>
          ))}
        </ChipGroup>
        <span className="ml-auto text-body text-ink-muted">Sắp theo giờ lấy, đơn trễ lên đầu</span>
        <LiveBadge status={stream} />
      </div>

      {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}

      {shown.length === 0 ? (
        <EmptyState.Root>
          <EmptyState.Title>Chưa có đơn cần pha</EmptyState.Title>
          <EmptyState.Body>Đơn đã xác nhận sẽ hiện ở đây theo giờ lấy.</EmptyState.Body>
        </EmptyState.Root>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] items-start gap-4">
          {shown.map((item) => (
            <Ticket
              key={item.orderId}
              item={item}
              busy={command.isPending && command.variables?.orderId === item.orderId}
              canOverride={canOverride}
              onUnit={(line, unitIndex, done) =>
                toggle.mutate({ unit: { orderId: item.orderId, orderItemId: line.orderItemId, unitIndex }, done, orderCode: item.orderCode })
              }
              onStart={() => run(item, "START_PREPARING")}
              onReady={() => run(item, "MARK_READY")}
              onOverride={() => {
                setOverrideError(null);
                setOverride(item);
              }}
            />
          ))}
        </div>
      )}

      <Dialog.Root open={override !== null} onOpenChange={(open) => !open && setOverride(null)}>
        {override ? (
          <OverrideDialog
            busy={command.isPending}
            error={overrideError}
            onConfirm={(reason) => run(override, "MARK_READY", reason)}
          />
        ) : null}
      </Dialog.Root>
    </>
  );
}

function timeNote(item: PreparationItem) {
  if (item.isLate || item.minutesToSlot < 0)
    return <span className="font-semibold text-danger">{`Trễ ${Math.abs(item.minutesToSlot)} phút`}</span>;
  return <span className="text-ink-muted">{`còn ${item.minutesToSlot} phút`}</span>;
}

interface TicketProps {
  item: PreparationItem;
  busy: boolean;
  canOverride: boolean;
  onUnit: (line: PreparationLine, unitIndex: number, done: boolean) => void;
  onStart: () => void;
  onReady: () => void;
  onOverride: () => void;
}

function Ticket({ item, busy, canOverride, onUnit, onStart, onReady, onOverride }: TicketProps) {
  const preparing = item.status === "PREPARING";
  const { done, total } = progressOf(item);
  const complete = done === total;
  return (
    <article
      aria-label={item.orderCode}
      className={cn("grid overflow-hidden rounded-lg border bg-paper", item.isLate ? "border-2 border-danger" : "border-line")}
    >
      <div className={cn("flex items-center gap-3 border-b border-line px-4 py-3.5", item.isLate && "bg-danger-soft")}>
        <span className="text-barista-item tabular-nums">{item.orderCode}</span>
        <div className="ml-auto text-right text-barista-meta tabular-nums">
          <div>{item.slotStart ? `Lấy ${item.slotStart}` : "Lấy sớm nhất"}</div>
          {timeNote(item)}
        </div>
      </div>
      <ul>
        {item.lines.map((line) => {
          const lineDone = line.units.every((u) => u.status === "DONE");
          return (
            <li key={line.orderItemId} className="grid gap-2 border-line px-4 py-3 not-first:border-t not-first:border-dashed">
              <div className={cn(preparing && lineDone && "text-ink-subtle line-through")}>
                <div className="text-barista-item">{`${line.quantity} × ${line.productName}`}</div>
                {line.variantName || line.options.length ? (
                  <div className="text-barista-meta text-ink-muted">
                    {[line.variantName && `Size ${line.variantName}`, ...line.options].filter(Boolean).join(" · ")}
                  </div>
                ) : null}
              </div>
              {line.note ? <div className="text-barista-meta text-houjicha-700">{`Ghi chú: ${line.note}`}</div> : null}
              {preparing ? (
                <div className="flex flex-wrap gap-2" role="group" aria-label={`Các ly ${line.productName}`}>
                  {line.units.map((unit) => {
                    const isDone = unit.status === "DONE";
                    return (
                      <button
                        key={unit.unitIndex}
                        type="button"
                        role="checkbox"
                        aria-checked={isDone}
                        aria-label={`Ly ${unit.unitIndex} ${line.productName}`}
                        onClick={() => onUnit(line, unit.unitIndex, !isDone)}
                        className={cn(
                          "grid size-14 cursor-pointer place-items-center rounded-md border-2 text-barista-meta tabular-nums",
                          "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-matcha-700",
                          isDone ? "border-matcha-700 bg-matcha-700 text-on-primary" : "border-line-strong bg-paper text-ink",
                        )}
                      >
                        {isDone ? (
                          <svg aria-hidden="true" viewBox="0 0 20 20" className="size-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M5 10.5l3 3 7-7" />
                          </svg>
                        ) : (
                          unit.unitIndex
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <div className="border-t border-line px-4 py-3">
        {!preparing ? (
          <Button density="barista" className="w-full" busy={busy} onClick={onStart}>
            Bắt đầu pha
          </Button>
        ) : complete ? (
          <Button density="barista" className="w-full" busy={busy} onClick={onReady}>
            Đã sẵn sàng
          </Button>
        ) : canOverride ? (
          <Button density="barista" variant="outline" className="w-full tabular-nums" busy={busy} onClick={onOverride}>
            {`Đã sẵn sàng · ${done}/${total}`}
          </Button>
        ) : (
          <>
            <Button
              density="barista"
              variant="outline"
              className="w-full tabular-nums"
              aria-disabled
              aria-describedby={`ready-hint-${item.orderId}`}
              onClick={() => {}}
            >
              {`Đã sẵn sàng · ${done}/${total}`}
            </Button>
            <p id={`ready-hint-${item.orderId}`} className="pt-2 text-body text-ink-muted">
              Đánh dấu xong mọi ly để báo sẵn sàng.
            </p>
          </>
        )}
      </div>
    </article>
  );
}
