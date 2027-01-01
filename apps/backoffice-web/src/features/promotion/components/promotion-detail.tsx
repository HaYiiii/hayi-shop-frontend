import { Button, Dialog, Skeleton, StatusBadge } from "@hayi/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { useWorkspace } from "../../../lib/workspace";
import { type LifecycleCommand, type Promotion, changeLifecycle, promotionKeys, promotionQuery } from "../api/promotions";
import { canEdit, describeRules, statusLabel, statusTone } from "../promotion";

const verb: Record<LifecycleCommand, string> = {
  schedule: "lên lịch",
  pause: "tạm dừng",
  resume: "chạy tiếp",
  archive: "lưu trữ",
};

/** D3o screen 62: the rules, the usage and the lifecycle of one Promotion. */
export function PromotionDetail({ promotionId }: { promotionId: string }) {
  const api = useApi();
  const { data: promotion, error, refetch, isFetching } = useQuery(promotionQuery(api, promotionId));

  if (errorCode(error) === "PROMOTION_NOT_FOUND" || errorCode(error) === "NOT_FOUND") {
    return (
      <div role="status" className="grid justify-items-center gap-3 rounded-lg border border-dashed border-line-strong bg-paper p-8 text-center">
        <h1 className="font-display text-heading-md">Không tìm thấy khuyến mãi</h1>
        <Link to="/promotions" className="text-body font-medium text-matcha-700 underline">
          Về danh sách khuyến mãi
        </Link>
      </div>
    );
  }
  if (error) {
    return (
      <div className="grid justify-items-start gap-2">
        <FormAlert tone="danger">Chưa tải được khuyến mãi. Kiểm tra mạng rồi thử lại.</FormAlert>
        <Button variant="outline" busy={isFetching} onClick={() => void refetch()}>
          Thử lại
        </Button>
      </div>
    );
  }
  if (!promotion) {
    return (
      <div role="status" aria-label="Đang tải khuyến mãi…">
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }
  return <Loaded promotion={promotion} />;
}

function Loaded({ promotion }: { promotion: Promotion }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { permissions, branches } = useWorkspace();
  const canManage = permissions.has("PROMOTION_MANAGE");
  const [confirm, setConfirm] = useState<"pause" | "archive" | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const run = useMutation({
    mutationFn: (command: LifecycleCommand) => changeLifecycle(api, promotion, command),
    onMutate: () => setDone(null),
    onSuccess: (moved, command) => {
      queryClient.setQueryData(promotionKeys.detail(moved.promotionId), moved);
      void queryClient.invalidateQueries({ queryKey: [...promotionKeys.all, "list"] });
      setConfirm(null);
      setDone(
        command === "schedule"
          ? moved.status === "ACTIVE"
            ? "Khuyến mãi đã chạy."
            : "Đã lên lịch. Khuyến mãi tự chạy khi tới giờ bắt đầu."
          : command === "pause"
            ? "Đã tạm dừng. Giỏ hàng mới không còn được giảm."
            : command === "resume"
              ? moved.status === "SCHEDULED"
                ? "Đã chạy tiếp: khuyến mãi tự chạy khi tới giờ bắt đầu mới."
                : "Khuyến mãi chạy lại."
              : "Đã lưu trữ khuyến mãi.",
      );
    },
    onError: (error) => {
      setConfirm(null);
      // Someone else moved it: show the state it is in now.
      const code = errorCode(error);
      if (code === "PROMOTION_INVALID_TRANSITION" || code === "VERSION_CONFLICT") {
        void queryClient.invalidateQueries({ queryKey: promotionKeys.detail(promotion.promotionId) });
      }
    },
  });

  const code = errorCode(run.error);
  const failed = run.variables ? verb[run.variables] : "";
  const problem = !run.isError
    ? null
    : code === "PROMOTION_INVALID_TRANSITION" || code === "VERSION_CONFLICT"
      ? `Khuyến mãi vừa đổi ở nơi khác nên không ${failed} được. Đã tải lại trạng thái mới.`
      : code === "PROMOTION_INVALID_CONFIG"
        ? "Ngày kết thúc đã qua. Sửa ngày kết thúc rồi lên lịch lại."
        : code === "PERMISSION_DENIED"
          ? "Bạn không có quyền đổi trạng thái khuyến mãi."
          : `Chưa ${failed} được. Kiểm tra mạng rồi thử lại.`;

  const status = promotion.status;
  const branchName = (branchId: string) => (typeof branches === "object" ? branches.get(branchId)?.name : undefined) ?? "Chi nhánh";
  const button = (command: "schedule" | "resume", label: string) => (
    <Button busy={run.isPending && run.variables === command} onClick={() => run.mutate(command)}>
      {label}
    </Button>
  );

  return (
    <div className="grid gap-4">
      <Link to="/promotions" className="justify-self-start text-body text-matcha-700 underline">
        ← Khuyến mãi
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 font-display text-heading-lg text-balance break-words">{promotion.name}</h1>
        <span translate="no" className="font-mono text-body text-ink-muted">
          {promotion.code}
        </span>
        <StatusBadge tone={statusTone[status]} dot>
          {statusLabel[status]}
        </StatusBadge>
        {canManage ? (
          <div className="ml-auto flex flex-wrap gap-2">
            {canEdit(promotion) ? (
              <Button asChild variant="outline">
                <Link to="/promotions/$promotionId/edit" params={{ promotionId: promotion.promotionId }}>
                  Sửa
                </Link>
              </Button>
            ) : null}
            {status === "DRAFT" ? button("schedule", "Lên lịch chạy") : null}
            {status === "ACTIVE" ? (
              <Button variant="outline" onClick={() => setConfirm("pause")}>
                Tạm dừng…
              </Button>
            ) : null}
            {status === "PAUSED" ? button("resume", "Chạy tiếp") : null}
            {status !== "ARCHIVED" ? (
              <Button variant="ghost" onClick={() => setConfirm("archive")}>
                Lưu trữ…
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {problem ? <FormAlert tone="danger">{problem}</FormAlert> : null}
      {done ? <FormAlert tone="success">{done}</FormAlert> : null}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section aria-labelledby="promotion-rules" className="grid gap-3 rounded-lg border border-line bg-paper p-4">
          <h2 id="promotion-rules" className="text-heading-sm font-semibold">
            Quy tắc
          </h2>
          <dl className="grid gap-x-6 gap-y-2 text-body sm:grid-cols-[max-content_1fr]">
            {describeRules(promotion, branchName).map((line) => (
              <div key={line.term} className="contents">
                <dt className="text-ink-muted">{line.term}</dt>
                <dd className="m-0 min-w-0 break-words">{line.text}</dd>
              </div>
            ))}
          </dl>
          {promotion.description ? <p className="text-body text-pretty break-words text-ink-muted">{promotion.description}</p> : null}
        </section>
        <Usage promotion={promotion} />
      </div>

      <p className="text-caption text-ink-muted">
        Nháp → Lên lịch (tự chạy khi tới giờ bắt đầu) → Đang chạy ⇄ Tạm dừng → Hết hạn khi qua giờ kết thúc. Lưu trữ từ bất kỳ trạng thái nào,
        không mở lại được.
      </p>

      <Dialog.Root open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        {confirm ? (
          <Dialog.Content className="w-[min(calc(100%-32px),440px)] p-6">
            <Dialog.Title>{`${confirm === "pause" ? "Tạm dừng" : "Lưu trữ"} “${promotion.name}”?`}</Dialog.Title>
            <Dialog.Description className="text-ink">
              {confirm === "pause"
                ? "Giỏ hàng mới sẽ không còn được giảm. Đơn đã đặt giữ nguyên mức giảm. Bạn có thể chạy tiếp bất cứ lúc nào."
                : "Khuyến mãi dừng hẳn và không mở lại được; mọi mã coupon của nó thôi dùng được. Lịch sử lượt dùng vẫn giữ."}
            </Dialog.Description>
            <Dialog.Actions>
              <Dialog.Close asChild>
                <Button variant="ghost">Quay lại</Button>
              </Dialog.Close>
              <Button
                variant={confirm === "archive" ? "danger" : "primary"}
                busy={run.isPending}
                onClick={() => run.mutate(confirm)}
              >
                {confirm === "pause" ? "Tạm dừng" : "Lưu trữ"}
              </Button>
            </Dialog.Actions>
          </Dialog.Content>
        ) : null}
      </Dialog.Root>
    </div>
  );
}

function Usage({ promotion }: { promotion: Promotion }) {
  const { usedCount } = promotion.usage;
  const total = promotion.limits.total;
  const share = total ? Math.min(100, Math.round((usedCount / total) * 100)) : null;
  return (
    <section aria-labelledby="promotion-usage" className="grid gap-3 rounded-lg border border-line bg-paper p-4">
      <h2 id="promotion-usage" className="text-heading-sm font-semibold">
        Lượt dùng
      </h2>
      <div className="grid gap-1">
        <span className="text-caption text-ink-muted">{total ? "Đã dùng / tổng" : "Đã dùng"}</span>
        <b className="text-heading-md tabular-nums">
          {usedCount.toLocaleString("vi-VN")}
          {total ? ` / ${total.toLocaleString("vi-VN")}` : ""}
        </b>
        {share !== null ? (
          <div aria-hidden="true" className="h-2 overflow-hidden rounded-pill bg-sunken">
            <span className="block h-full bg-matcha-700" style={{ width: `${share}%` }} />
          </div>
        ) : null}
      </div>
      {promotion.usage.lockedByUsage ? (
        <p className="text-caption text-ink-muted">Đã có lượt dùng: chỉ sửa được tên, mô tả và kéo dài ngày kết thúc.</p>
      ) : null}
    </section>
  );
}
