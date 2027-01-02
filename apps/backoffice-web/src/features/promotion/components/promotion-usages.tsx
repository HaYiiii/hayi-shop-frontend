import { formatBranchDate, formatBranchTime, formatVnd } from "@hayi/domain-utils";
import { Button, Dialog, Field, Skeleton, StatusBadge, Table } from "@hayi/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type FormEvent, useRef, useState } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { useWorkspace } from "../../../lib/workspace";
import { type Promotion, type PromotionUsageEntry, promotionKeys, restoreUsage, usageKeys, usagesQuery } from "../api/promotions";
import { REASON_MAX, readReason, recipientText, usageEvent } from "../usages";
import { PromotionHeader, PromotionLoader } from "./promotion-header";
import { Pages } from "./promotion-list";

interface Props {
  promotionId: string;
  /** 0-based, as in the API. */
  page: number;
  onPage: (page: number) => void;
}

/** D3o screen 64: a Promotion's consume / restore log, and giving a use back by hand (API 11 §1.2). */
export function PromotionUsages({ promotionId, page, onPage }: Props) {
  return (
    <PromotionLoader promotionId={promotionId}>
      {(promotion) => (
        <div className="grid gap-4">
          <PromotionHeader promotion={promotion} current="usages" />
          <Usages promotion={promotion} page={page} onPage={onPage} />
        </div>
      )}
    </PromotionLoader>
  );
}

type Notice = { tone: "success" | "danger"; text: string } | null;

function Usages({ promotion, page, onPage }: { promotion: Promotion } & Omit<Props, "promotionId">) {
  const api = useApi();
  const { permissions } = useWorkspace();
  // UX only: the server checks PROMOTION_OVERRIDE and the step-up.
  const canRestore = permissions.has("PROMOTION_OVERRIDE");
  const { data, error, refetch, isFetching } = useQuery(usagesQuery(api, promotion.promotionId, page));
  const [restoring, setRestoring] = useState<PromotionUsageEntry | null>(null);
  const [notice, setNotice] = useState<Notice>(null);

  return (
    <>
      <p className="text-label font-normal text-ink-muted">
        {`Mỗi đơn đặt thành công dùng một lượt. Đơn huỷ ${
          promotion.cancellationUsagePolicy === "KEEP_USAGE" ? "vẫn giữ lượt đã dùng" : "được trả lại lượt"
        } theo chính sách của khuyến mãi này.`}
      </p>

      {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}

      {error ? (
        <div role="alert" className="grid justify-items-start gap-2">
          <p className="text-body">Chưa tải được nhật ký lượt dùng. Kiểm tra mạng rồi thử lại.</p>
          <Button variant="outline" density="compact" busy={isFetching} onClick={() => void refetch()}>
            Thử lại
          </Button>
        </div>
      ) : !data ? (
        <div role="status" aria-label="Đang tải nhật ký lượt dùng…">
          <Skeleton className="h-48 w-full" />
        </div>
      ) : data.items.length === 0 ? (
        <div className="grid justify-items-center gap-2 rounded-lg border border-dashed border-line-strong bg-paper p-8 text-center">
          <p className="text-body font-medium">{page > 0 ? "Trang này không còn dòng nào." : "Chưa có đơn nào dùng khuyến mãi này."}</p>
          {page > 0 ? (
            <Button variant="outline" density="compact" onClick={() => onPage(0)}>
              Về trang đầu
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          <UsageTable
            entries={data.items}
            canRestore={canRestore}
            onRestore={(entry) => {
              setNotice(null);
              setRestoring(entry);
            }}
          />
          <Pages
            noun="dòng"
            shown={data.items.length}
            page={data.page.number}
            totalItems={data.page.totalItems}
            totalPages={data.page.totalPages}
            onPage={onPage}
          />
        </>
      )}
      {canRestore ? (
        <p className="text-label font-normal text-ink-muted">“Trả lại lượt” cần xác thực lại, và ghi lý do vào nhật ký.</p>
      ) : null}

      <Dialog.Root open={restoring !== null} onOpenChange={(open) => !open && setRestoring(null)}>
        {restoring ? (
          <RestoreUsage
            promotionId={promotion.promotionId}
            entry={restoring}
            onDone={(next) => {
              setRestoring(null);
              setNotice(next);
            }}
          />
        ) : null}
      </Dialog.Root>
    </>
  );
}

function UsageTable({
  entries,
  canRestore,
  onRestore,
}: {
  entries: PromotionUsageEntry[];
  canRestore: boolean;
  onRestore: (entry: PromotionUsageEntry) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <Table.Root aria-label="Nhật ký dùng và trả lại lượt, mới nhất trước">
        <Table.Head>
          <Table.Row>
            <Table.HeaderCell>Lúc</Table.HeaderCell>
            <Table.HeaderCell>Đơn</Table.HeaderCell>
            <Table.HeaderCell>Khách</Table.HeaderCell>
            <Table.HeaderCell>Chi nhánh</Table.HeaderCell>
            <Table.HeaderCell>Mã</Table.HeaderCell>
            <Table.HeaderCell numeric>Đã giảm</Table.HeaderCell>
            <Table.HeaderCell>Sự kiện</Table.HeaderCell>
            {canRestore ? <Table.HeaderCell className="text-right">Thao tác</Table.HeaderCell> : null}
          </Table.Row>
        </Table.Head>
        <Table.Body>
          {entries.map((e) => {
            const event = usageEvent(e);
            const code = e.order.orderCode ?? "đơn";
            return (
              <Table.Row key={e.usageId}>
                <Table.Cell className="whitespace-nowrap tabular-nums">
                  {formatBranchDate(e.occurredAt)} {formatBranchTime(e.occurredAt)}
                </Table.Cell>
                <Table.Cell>
                  <Link
                    to="/branches/$branchId/orders/$orderId"
                    params={{ branchId: e.branch.branchId, orderId: e.order.orderId }}
                    className="font-semibold text-matcha-700 tabular-nums underline"
                  >
                    {e.order.orderCode ?? "Xem đơn"}
                  </Link>
                </Table.Cell>
                <Table.Cell className="tabular-nums">{recipientText(e)}</Table.Cell>
                <Table.Cell>{e.branch.name ?? "—"}</Table.Cell>
                <Table.Cell translate="no" className="font-mono font-semibold">
                  {e.couponCode ?? "—"}
                </Table.Cell>
                <Table.Cell numeric>{formatVnd(e.discountAmount)}</Table.Cell>
                <Table.Cell>
                  <StatusBadge tone={event.tone}>{event.label}</StatusBadge>
                  {event.detail ? <div className="text-label font-normal break-words text-ink-muted">{event.detail}</div> : null}
                </Table.Cell>
                {canRestore ? (
                  <Table.Cell className="text-right">
                    {e.restorable ? (
                      <Button variant="ghost" density="compact" aria-label={`Trả lại lượt của đơn ${code}`} onClick={() => onRestore(e)}>
                        Trả lại lượt…
                      </Button>
                    ) : null}
                  </Table.Cell>
                ) : null}
              </Table.Row>
            );
          })}
        </Table.Body>
      </Table.Root>
    </div>
  );
}

/** Why a restore failed when no field explains it (Problem `code`). */
function restoreProblem(error: unknown): string {
  switch (errorCode(error)) {
    case "STEP_UP_REQUIRED":
      return "Cần xác thực lại để trả lại lượt. Bấm “Trả lại lượt” để thử lại.";
    case "PERMISSION_DENIED":
      return "Bạn không có quyền trả lại lượt khuyến mãi.";
    default:
      return "Chưa trả lại được lượt. Kiểm tra mạng rồi thử lại.";
  }
}

function RestoreUsage({
  promotionId,
  entry,
  onDone,
}: {
  promotionId: string;
  entry: PromotionUsageEntry;
  onDone: (notice: Notice) => void;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const field = useRef<HTMLTextAreaElement>(null);
  const [local, setLocal] = useState<string | null>(null);
  const code = entry.order.orderCode ?? "này";
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: usageKeys.all(promotionId) }),
      // The totals on the overview count uses.
      queryClient.invalidateQueries({ queryKey: promotionKeys.detail(promotionId) }),
    ]);
  const restore = useMutation({
    mutationFn: (reason: string) => restoreUsage(api, promotionId, entry.order.orderId, reason),
    onSuccess: () => {
      void refresh();
      onDone({
        tone: "success",
        text: `Đã trả lại lượt của đơn ${code}. Khách dùng lại được ${entry.couponCode ? "mã" : "khuyến mãi"}; đơn giữ nguyên mức giảm.`,
      });
    },
    onError: (error) => {
      if (errorCode(error) === "PROMOTION_USAGE_NOT_FOUND") {
        void refresh();
        onDone({ tone: "danger", text: "Đơn này không còn lượt nào để trả lại (có thể vừa được trả ở nơi khác). Đã tải lại nhật ký." });
      } else if (errorCode(error) === "PROMOTION_REASON_REQUIRED") {
        setLocal("Ghi lý do trả lại lượt.");
        field.current?.focus();
      }
    },
  });
  const fieldError = local;
  const problem = restore.isError && !["PROMOTION_REASON_REQUIRED", "PROMOTION_USAGE_NOT_FOUND"].includes(errorCode(restore.error) ?? "")
    ? restoreProblem(restore.error)
    : null;

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const { reason, error } = readReason(field.current?.value ?? "");
    setLocal(error);
    if (error) {
      field.current?.focus();
      return;
    }
    restore.mutate(reason);
  };

  return (
    <Dialog.Content className="w-[min(calc(100%-32px),520px)] p-6">
      <Dialog.Title>{`Trả lại lượt cho đơn ${code}?`}</Dialog.Title>
      <Dialog.Description className="sr-only">Ghi lý do rồi xác nhận.</Dialog.Description>
      <form className="grid gap-4" onSubmit={submit} noValidate>
        <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-body">
          <dt className="text-ink-muted">Khách</dt>
          <dd>{entry.recipientName ?? "—"}</dd>
          <dt className="text-ink-muted">Đã giảm</dt>
          <dd className="tabular-nums">
            {formatVnd(entry.discountAmount)}
            {entry.couponCode ? (
              <>
                {" · mã "}
                <span translate="no" className="font-mono font-semibold">
                  {entry.couponCode}
                </span>
              </>
            ) : null}
          </dd>
        </dl>
        <p className="rounded-md bg-sunken px-3 py-2 text-label font-normal">
          Khách sẽ dùng lại được khuyến mãi này (tính lại giới hạn mỗi khách và tổng). Đơn giữ nguyên mức giảm, không đổi tiền.
        </p>
        {problem ? <FormAlert tone="danger">{problem}</FormAlert> : null}
        <Field.Root>
          <Field.Label>Lý do (bắt buộc)</Field.Label>
          <Field.Textarea ref={field} name="reason" rows={3} maxLength={REASON_MAX} onChange={() => local && setLocal(null)} />
          {fieldError ? <Field.Error>{fieldError}</Field.Error> : <Field.Hint>{`Ghi vào nhật ký, tối đa ${REASON_MAX} ký tự.`}</Field.Hint>}
        </Field.Root>
        <Dialog.Actions>
          <Dialog.Close asChild>
            <Button variant="outline">Quay lại</Button>
          </Dialog.Close>
          <Button type="submit" busy={restore.isPending}>
            Trả lại lượt
          </Button>
        </Dialog.Actions>
      </form>
    </Dialog.Content>
  );
}
