"use client";

import { formatBranchTime, formatVnd } from "@hayi/domain-utils";
import { Button, Card, Skeleton, SkeletonGroup, StatusBadge, buttonVariants, cn, focusRing } from "@hayi/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { errorCode, useCustomerApi } from "../../../lib/customer-api";
import { usePublicApi } from "../../../lib/public-query";
import { dayPhrase } from "../../fulfillment/pickup-choice";
import { meQuery } from "../../identity/api/session";
import { newIdempotencyKey, orderQuery } from "../../order/api/orders";
import type { OrderDetail, OrderStatus } from "../../order/order-view";
import { FALLBACK_POLL_MS, useOrderEvents } from "../../order/use-order-events";
import { createQr, paymentKey, paymentQuery, reportTransferred } from "../api/payment";
import { EVIDENCE_ACCEPT, fileSize } from "../evidence";
import { type Evidence, useEvidenceUpload } from "../use-evidence-upload";
import { type CustomerPayment, type QrTransaction, type QrView, countdown, qrNow, qrRefusal, qrStart, requiredNow } from "../payment-view";

/** The clock, once a second: deadlines count down and the QR runs out on screen. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/**
 * D3j screens 6b and 6d: the QR of a Customer's order (API 05 §2). It asks the server for the open QR on arrival (the
 * one still valid, or a new one: BF2); a new one only when the customer asks after it ran out or was not found. Past
 * the deadline or under review there is no new QR, only a call to the shop (BD2, BF3). Reporting the transfer is FE #123.
 */
export function PayQrScreen({ orderId }: { orderId: string }) {
  const api = useCustomerApi();
  const me = useQuery(meQuery(api));
  const signedIn = Boolean(me.data);
  // The shop verifies, rejects or cancels while the QR is on screen: follow the order's stream, poll while it is down.
  const stream = useOrderEvents(signedIn);
  const poll = stream === "live" ? false : FALLBACK_POLL_MS;
  const order = useQuery({ ...orderQuery(api, orderId, poll), enabled: signedIn });
  const payment = useQuery({ ...paymentQuery(api, orderId, poll), enabled: signedIn });
  const orderHref = `/orders/${encodeURIComponent(orderId)}`;

  return (
    <div className="mx-auto grid min-h-dvh w-full max-w-content grid-rows-[auto_1fr] bg-cream">
      <header className="flex items-center gap-2 border-b border-line bg-paper py-2 pr-4 pl-1">
        <Link href={orderHref} aria-label="Về đơn" className={cn("grid size-11 place-items-center rounded-full text-ink", focusRing)}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20">
            <path d="M12.5 4.5 7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </Link>
        <h1 className="text-title">
          {order.data ? (
            <>
              Thanh toán đơn <span className="tabular-nums">{order.data.orderCode}</span>
            </>
          ) : (
            "Thanh toán"
          )}
        </h1>
      </header>
      {me.isSuccess && me.data === null ? (
        <main className="grid content-start justify-items-start gap-3 p-4">
          <p className="text-body">Bạn cần đăng nhập để thanh toán đơn.</p>
          <Link href={`/login?next=${encodeURIComponent(`${orderHref}/pay`)}`} className={cn(buttonVariants({ density: "touch" }), "no-underline")}>
            Đăng nhập
          </Link>
        </main>
      ) : me.isError || order.isError || payment.isError ? (
        <main className="grid content-start p-4">
          <div role="alert" className="grid justify-items-start gap-2">
            <p className="text-body">
              {errorCode(order.error ?? payment.error) === "ORDER_NOT_FOUND" ? "Không tìm thấy đơn này trong tài khoản của bạn." : "Chưa tải được đơn. Kiểm tra kết nối rồi thử lại."}
            </p>
            <Button variant="outline" density="compact" onClick={() => void Promise.all([me.refetch(), order.refetch(), payment.refetch()])}>
              Thử lại
            </Button>
          </div>
        </main>
      ) : order.data && payment.data ? (
        <PayQr order={order.data} payment={payment.data} orderHref={orderHref} />
      ) : (
        <Loading />
      )}
    </div>
  );
}

function Loading() {
  return (
    <SkeletonGroup label="Đang tải…" className="grid content-start gap-3.5 p-4">
      <Skeleton className="h-12 rounded-md" />
      <Skeleton className="h-72 rounded-lg" />
      <Skeleton className="h-40 rounded-lg" />
    </SkeletonGroup>
  );
}

function PayQr({ order, payment, orderHref }: { order: OrderDetail; payment: CustomerPayment; orderHref: string }) {
  const api = useCustomerApi();
  const publicApi = usePublicApi();
  const queryClient = useQueryClient();
  const now = useNow();
  const tz = order.branch.timezone;
  // The shop's phone for "Gọi tiệm" (public Branch, API 02 §1).
  const branch = useQuery({
    queryKey: ["branch", order.branch.branchId],
    queryFn: async () => (await publicApi.GET("/branches/{branchId}", { params: { path: { branchId: order.branch.branchId } } })).data ?? null,
    staleTime: 300_000,
  });
  const phone = branch.data?.phone ?? null;

  // One key per request asked for: "Tạo mã QR mới" is a new request, the server keeps one open QR (BF2).
  const qr = useMutation({
    mutationFn: () => createQr(api, order.orderId, newIdempotencyKey()),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: paymentKey(order.orderId) }),
  });
  const start = qrStart(payment, now);
  const asked = useRef(false);
  const { mutate } = qr;
  useEffect(() => {
    if (start.kind !== "create" || asked.current) return;
    asked.current = true;
    mutate();
  }, [start.kind, mutate]);

  // "Tôi đã chuyển khoản" (FE #123, API 05 §2): one key per report sent, so "bấm lại" after a failure is the same one.
  const evidence = useEvidenceUpload();
  const [sentWithEvidence, setSentWithEvidence] = useState<boolean | null>(null);
  // The server refused the report because this QR is closed (409): it cannot be paid any more.
  const [closed, setClosed] = useState(false);
  const reportKey = useRef<{ request: string; key: string } | null>(null);
  const report = useMutation({
    mutationFn: ({ transactionId, evidenceObjectId }: { transactionId: string; evidenceObjectId: string | null }) => {
      const request = `${transactionId}:${evidenceObjectId ?? ""}`;
      if (reportKey.current?.request !== request) reportKey.current = { request, key: newIdempotencyKey() };
      return reportTransferred(api, order.orderId, transactionId, evidenceObjectId, reportKey.current.key);
    },
    onSuccess: (answer, { evidenceObjectId }) => {
      setSentWithEvidence(evidenceObjectId !== null);
      queryClient.setQueryData(paymentKey(order.orderId), answer);
    },
    onError: (error) => {
      if (errorCode(error) !== "PAYMENT_TRANSACTION_INVALID_STATE") return;
      setClosed(true);
      void queryClient.invalidateQueries({ queryKey: paymentKey(order.orderId) });
    },
  });

  // The Payment decides first (paid, reported, cancelled, past due or under review); a QR shows only while it is unpaid.
  const unpaid = start.kind === "create" || start.kind === "rejected";
  const view: QrView | { kind: "error" } | { kind: "loading" } = !unpaid
    ? start
    : qr.data
      ? closed
        ? { kind: "expired", code: qr.data.transactionCode, at: null }
        : qrNow(qr.data, payment.paymentDueAt, now)
      : qr.error
        ? (qrRefusal(errorCode(qr.error)) ?? { kind: "error" })
        : start.kind === "create"
          ? { kind: "loading" }
          : start;

  const due = payment.paymentDueAt ? formatBranchTime(payment.paymentDueAt, tz) : null;
  const newQr = (
    <Button
      block
      density="touch"
      busy={qr.isPending}
      onClick={() => {
        setClosed(false);
        report.reset();
        qr.mutate();
      }}
    >
      Tạo mã QR mới
    </Button>
  );
  const reportCode = report.error ? errorCode(report.error) : undefined;
  const reportError = !report.error
    ? null
    : reportCode === "PAYMENT_TRANSACTION_INVALID_STATE"
      ? null
      : reportCode === "VALIDATION_FAILED"
        ? "Ảnh này chưa dùng được. Bỏ ảnh rồi bấm lại, hoặc chọn ảnh khác."
        : "Chưa báo được cho tiệm. Kiểm tra kết nối rồi bấm lại.";
  const phoneLink = phone ? (
    <a href={`tel:${phone}`} className="font-medium text-matcha-700 tabular-nums">
      {phone}
    </a>
  ) : null;
  const call = phone ? (
    <a href={`tel:${phone}`} className={cn(buttonVariants({ density: "touch", block: true }), "no-underline")}>
      Gọi tiệm
    </a>
  ) : null;
  const viewOrder = (variant: "ghost" | "outline" | "primary") => (
    <Link href={orderHref} className={cn(buttonVariants({ variant, block: true, ...(variant !== "ghost" && { density: "touch" }) }), "no-underline")}>
      Xem đơn
    </Link>
  );
  const back = viewOrder("ghost");
  const backOutline = viewOrder("outline");
  const backPrimary = viewOrder("primary");

  switch (view.kind) {
    case "loading":
      return <Loading />;
    case "active": {
      const { qr: open } = view;
      const file = evidence.evidence;
      return (
        <ActiveQr
          qr={open}
          order={order}
          due={due}
          dueAt={payment.paymentDueAt}
          now={now}
          evidence={
            <EvidencePicker
              evidence={file}
              // A refused report blamed the old picture: forget that once it is gone or replaced.
              onPick={(f) => {
                report.reset();
                void evidence.pick(f);
              }}
              onRemove={() => {
                report.reset();
                evidence.remove();
              }}
            />
          }
          report={
            <>
              {reportError ? (
                <p role="alert" className="text-body text-danger">
                  {reportError}
                </p>
              ) : null}
              <Button
                block
                density="touch"
                disabled={file.state === "uploading"}
                busy={report.isPending}
                onClick={() => report.mutate({ transactionId: open.transactionId, evidenceObjectId: file.state === "ready" ? file.storedObjectId : null })}
              >
                Tôi đã chuyển khoản
              </Button>
              <span className="text-center text-caption text-ink-muted">Chỉ bấm sau khi app ngân hàng báo chuyển thành công.</span>
            </>
          }
        />
      );
    }
    case "expired":
    case "rejected":
    case "dueMissed": {
      const missed = view.kind === "dueMissed";
      const [title, body] =
        view.kind === "expired"
          ? [
              "Mã QR đã hết hạn",
              `${view.at ? `Mã ${view.code} hết hạn lúc ${formatBranchTime(view.at, tz)} mà bạn chưa báo đã chuyển.` : `Mã ${view.code} không còn dùng được nên chưa báo được.`} Tạo mã mới và chuyển trước ${due ?? "hạn"} để giữ khung giờ.`,
            ]
          : view.kind === "rejected"
            ? ["Tiệm chưa thấy khoản chuyển", `Tiệm không tìm thấy khoản chuyển với nội dung ${view.code}. Kiểm tra lại app ngân hàng, rồi tạo mã mới và chuyển lại.`]
            : ["Đã quá hạn trả trước", `Tiệm chưa nhận đủ tiền${due ? ` trước ${due}` : ""}. Tiệm đang xem lại đơn và có thể huỷ nếu không nhận được tiền.`];
      const left = payment.paymentDueAt ? Math.ceil((Date.parse(payment.paymentDueAt) - now.getTime()) / 60_000) : null;
      return (
        <Problem
          tone={missed ? "danger" : "warning"}
          title={title}
          body={body}
          actions={
            <>
              {missed ? call : newQr}
              {back}
            </>
          }
        >
          <OrderFacts order={order} payment={payment}>
            {due ? (
              <Fact label={missed ? "Hạn trả trước" : "Chuyển trước"}>{missed || left === null || left <= 0 ? `${due} · đã qua` : `${due} · còn ${left} phút`}</Fact>
            ) : null}
          </OrderFacts>
          <p className="text-body text-ink-muted">
            Đã chuyển bằng mã cũ? Đừng chuyển lại. Gọi tiệm {phoneLink} và đọc mã đơn để được kiểm tra.
          </p>
        </Problem>
      );
    }
    case "reported": {
      // D3j screen 6c: waiting for the shop. Reporting is not payment (Payment §9.7): nothing here says paid.
      const sent = payment.transactions.find((t) => t.status === "CUSTOMER_REPORTED");
      const at = sent?.customerReportedAt ? ` lúc ${formatBranchTime(sent.customerReportedAt, tz)}` : "";
      return (
        <Done
          tone="info"
          title="Tiệm đang kiểm tra khoản chuyển"
          body={`Bạn báo đã chuyển${at}. Thường mất vài phút. Bạn có thể rời màn này, trạng thái đơn tự cập nhật.`}
          back={backOutline}
        >
          {sent ? <Transfer amount={sent.amount} code={sent.transactionCode} evidence={sentWithEvidence} badge={{ tone: "info", label: "Chờ tiệm kiểm tra" }} /> : null}
          <p className="text-body text-ink-muted">Chuyển nhầm số tiền? Đừng chuyển thêm. Gọi tiệm {phoneLink} để được hỗ trợ.</p>
        </Done>
      );
    }
    case "settled": {
      const verified = payment.transactions.filter((t) => t.status === "SUCCEEDED").at(-1);
      if (!verified) return <Problem tone="success" title="Đơn đã trả trước đủ" body="Tiệm đã nhận đủ tiền trả trước. Không cần chuyển thêm." actions={back} />;
      const at = verified.verifiedAt ? ` lúc ${formatBranchTime(verified.verifiedAt, tz)}` : "";
      return (
        <Done
          tone="success"
          title="Tiệm đã nhận tiền"
          body={`Đã nhận ${formatVnd(payment.verifiedNetPaidAmount)}${at}. ${afterPaid[order.status]}`}
          back={backPrimary}
        >
          <Transfer amount={verified.amount} code={verified.transactionCode} evidence={sentWithEvidence} badge={{ tone: "success", label: "Đã nhận" }} />
        </Done>
      );
    }
    case "cancelled":
      return <Problem tone="info" title="Đơn đã huỷ" body="Đơn đã huỷ, không cần chuyển khoản." actions={back} />;
    case "unavailable":
      return (
        <Problem
          tone="warning"
          title="Chưa trả được bằng QR"
          body="Chi nhánh chưa nhận chuyển khoản qua app. Gọi tiệm hoặc trả tại quầy khi lấy nước."
          actions={
            <>
              {call}
              {back}
            </>
          }
        />
      );
    case "error":
      return (
        <main className="grid content-start p-4">
          <div role="alert" className="grid justify-items-start gap-2">
            <p className="text-body">Chưa tạo được mã QR. Kiểm tra kết nối rồi thử lại.</p>
            <Button variant="outline" density="compact" busy={qr.isPending} onClick={() => qr.mutate()}>
              Thử lại
            </Button>
          </div>
        </main>
      );
  }
}

interface ActiveQrProps {
  qr: QrTransaction;
  order: OrderDetail;
  due: string | null;
  dueAt: string | null;
  now: Date;
  /** The transfer screenshot (FE #123). */
  evidence: ReactNode;
  /** "Tôi đã chuyển khoản" and its hint. */
  report: ReactNode;
}

/** D3j screen 6b: the QR, what it transfers, the time left, and the report of the transfer. */
function ActiveQr({ qr, order, due, dueAt, now, evidence, report }: ActiveQrProps) {
  const tz = order.branch.timezone;
  const [copied, setCopied] = useState<string | null>(null);
  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(`Đã sao chép ${what}.`);
    } catch {
      setCopied(`Chưa sao chép được ${what}. Bấm giữ để chép tay.`);
    }
  }
  const slot = order.fulfillment.slotStart;
  return (
    <>
      <main className="grid content-start gap-3.5 p-4 pb-48">
        <div role="timer" aria-live="off" className="grid gap-0.5 rounded-md bg-warning-soft px-3 py-2.5 text-body">
          {due && dueAt ? (
            <span>
              Chuyển trước <strong className="tabular-nums">{due}</strong>
              {slot ? ` để giữ khung ${slot}` : " để giữ khung giờ"}. Còn <strong className="tabular-nums">{countdown(Date.parse(dueAt) - now.getTime())}</strong>.
            </span>
          ) : null}
          <span className="text-ink-muted">
            Mã QR này dùng được đến <span className="tabular-nums">{formatBranchTime(qr.expiresAt, tz)}</span>.
          </span>
        </div>

        <Card role="region" aria-label="Mã QR" className="justify-items-center gap-2">
          {/* The PNG comes from the API on this origin, with the Customer's cookies (Decision AU1): not a static asset. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={qr.qrImageUrl}
            alt={`Mã QR VietQR cho ${formatVnd(qr.amount)}, nội dung ${qr.transferContent}`}
            width={240}
            height={240}
            className="size-60 rounded-md bg-paper [image-rendering:pixelated]"
          />
          <p className="text-center text-body text-ink-muted">Mở app ngân hàng, quét mã. Số tiền và nội dung đã điền sẵn.</p>
        </Card>

        <Card role="region" aria-label="Thông tin chuyển khoản">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-body">
            <dt className="text-ink-muted">Số tiền</dt>
            <dd className="font-semibold tabular-nums">{formatVnd(qr.amount)}</dd>
            <span />
            <dt className="text-ink-muted">Nội dung</dt>
            <dd translate="no" className="font-semibold break-all tabular-nums">
              {qr.transferContent}
            </dd>
            <CopyButton label="Sao chép nội dung chuyển khoản" onClick={() => void copy(qr.transferContent, "nội dung chuyển khoản")} />
            <dt className="text-ink-muted">Ngân hàng</dt>
            <dd className="font-semibold break-words">{qr.receiver.bankName}</dd>
            <span />
            <dt className="text-ink-muted">Số tài khoản</dt>
            <dd translate="no" className="font-semibold break-all tabular-nums">
              {qr.receiver.accountNo}
            </dd>
            <CopyButton label="Sao chép số tài khoản" onClick={() => void copy(qr.receiver.accountNo, "số tài khoản")} />
            <dt className="text-ink-muted">Chủ tài khoản</dt>
            <dd translate="no" className="font-semibold break-words">
              {qr.receiver.accountName}
            </dd>
            <span />
          </dl>
          <p role="status" className="text-caption text-ink-muted empty:hidden">
            {copied}
          </p>
        </Card>
        {evidence}
      </main>
      <Footer>{report}</Footer>
    </>
  );
}

/** "Tiệm đã nhận tiền": what comes next for the Order (D3j 6c has the PENDING one; FE #135). */
const afterPaid: Record<OrderStatus, string> = {
  PENDING: "Tiệm sẽ xác nhận đơn và pha đúng giờ lấy.",
  CONFIRMED: "Đơn đã được xác nhận, tiệm sẽ pha đúng giờ lấy.",
  PREPARING: "Tiệm đang pha đơn của bạn.",
  READY: "Đơn đã sẵn sàng, mời bạn đến lấy.",
  DELIVERING: "Đơn đang được giao đến bạn.",
  COMPLETED: "Bạn đã nhận đơn.",
  // A cancelled Order shows its own view before this one; kept for completeness.
  CANCELLED: "Đơn đã huỷ.",
};

const fileIcon = (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20">
    <rect x="3" y="4" width="14" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
    <path d="M3.5 13.5l4-4 3 3 2-2 4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
  </svg>
);

/** D3j screen 6b "Ảnh chuyển khoản (không bắt buộc)": pick, upload with progress, remove; errors under it. */
function EvidencePicker({ evidence, onPick, onRemove }: { evidence: Evidence; onPick: (file: File) => void; onRemove: () => void }) {
  const box = "flex min-h-14 items-center gap-3 rounded-md border border-dashed border-line-strong px-3 py-2 text-body font-medium";
  const thumb = <span className="grid size-11 shrink-0 place-items-center rounded-md bg-sunken text-ink-muted">{fileIcon}</span>;
  return (
    <section aria-labelledby="h-ev" className="grid gap-2">
      <h2 id="h-ev" className="text-body-lg font-semibold">
        Ảnh chuyển khoản <span className="font-normal text-ink-muted">(không bắt buộc)</span>
      </h2>
      {evidence.state === "uploading" || evidence.state === "ready" ? (
        <div className={box}>
          {thumb}
          <span className="grid min-w-0 flex-1">
            <span className="truncate">{evidence.name}</span>
            <span className="text-caption font-normal text-ink-muted tabular-nums">
              {evidence.state === "uploading" ? `Đang tải lên… ${Math.round(evidence.progress * 100)}%` : `${fileSize(evidence.size)} · đã tải lên`}
            </span>
          </span>
          <Button variant="ghost" aria-label={`Bỏ ảnh ${evidence.name}`} onClick={onRemove} className="size-11 shrink-0 p-0">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20">
              <path d="M5 5l10 10M15 5L5 15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </Button>
        </div>
      ) : (
        <label className={cn(box, "cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-matcha-700")}>
          {thumb}
          <span className="grid">
            Chọn ảnh chụp màn hình
            <span className="text-caption font-normal text-ink-muted">JPG, PNG, WEBP hoặc PDF, tối đa 5&nbsp;MB</span>
          </span>
          <input
            type="file"
            name="evidence"
            accept={EVIDENCE_ACCEPT}
            className="sr-only"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) onPick(file);
            }}
          />
        </label>
      )}
      {evidence.state === "failed" ? (
        <p role="alert" className="text-body text-danger">
          {evidence.message}
        </p>
      ) : null}
    </section>
  );
}

/** D3j screen 6c: reported (waiting) or received. */
function Done({ tone, title, body, back, children }: { tone: "info" | "success"; title: string; body: string; back: ReactNode; children?: ReactNode }) {
  return (
    <>
      <main className="grid content-start gap-3.5 p-4 pb-32">
        <Card aria-live="polite" className="justify-items-center gap-2 text-center">
          <span aria-hidden="true" className={cn("grid size-16 place-items-center rounded-full", toneClass[tone])}>
            <svg width="28" height="28" viewBox="0 0 20 20">
              {tone === "success" ? (
                <path d="M4.5 10.5l3.5 3.5 7.5-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              ) : (
                <>
                  <circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" strokeWidth="1.8" />
                  <path d="M10 6.5V10l2.5 1.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </>
              )}
            </svg>
          </span>
          <h2 className="text-body-lg font-semibold">{title}</h2>
          <p className="text-body text-ink-muted">{body}</p>
        </Card>
        {children}
      </main>
      <Footer>{back}</Footer>
    </>
  );
}

interface TransferProps {
  amount: number;
  code: string;
  /** Sent with a screenshot from this screen; `null` when not known here (the customer API does not say). */
  evidence: boolean | null;
  badge: { tone: "info" | "success"; label: string };
}

/** D3j screen 6c "Khoản chuyển". */
function Transfer({ amount, code, evidence, badge }: TransferProps) {
  return (
    <Card role="region" aria-labelledby="h-tx" className="gap-1">
      <h2 id="h-tx" className="text-body-lg font-semibold">
        Khoản chuyển
      </h2>
      <Fact label="Số tiền">{formatVnd(amount)}</Fact>
      <p className="flex justify-between gap-3 text-body">
        <span className="text-ink-muted">Nội dung</span>
        <b translate="no" className="font-semibold tabular-nums">
          {code}
        </b>
      </p>
      {evidence !== null ? <Fact label="Ảnh chuyển khoản">{evidence ? "Đã gửi 1 ảnh" : "Không gửi ảnh"}</Fact> : null}
      <p className="flex items-center justify-between gap-3 text-body">
        <span className="text-ink-muted">Trạng thái</span>
        <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
      </p>
    </Card>
  );
}

function CopyButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="ghost" aria-label={label} onClick={onClick} className="size-11 p-0">
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20">
        <rect x="7" y="7" width="9.5" height="9.5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M13 4.5V4a1.5 1.5 0 0 0-1.5-1.5H5A1.5 1.5 0 0 0 3.5 4v6.5A1.5 1.5 0 0 0 5 12h.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    </Button>
  );
}

const toneClass = { danger: "bg-danger-soft text-danger", warning: "bg-warning-soft text-warning", info: "bg-info-soft text-info", success: "bg-success-soft text-success" };

interface ProblemProps {
  tone: keyof typeof toneClass;
  title: string;
  body: string;
  actions: ReactNode;
  children?: ReactNode;
}

/** D3j screen 6d: why there is no QR to scan now, and what to do. */
function Problem({ tone, title, body, actions, children }: ProblemProps) {
  return (
    <>
      <main className="grid content-start gap-3.5 p-4 pb-40">
        <Card role="alert" className="justify-items-center gap-2 text-center">
          <span aria-hidden="true" className={cn("grid size-16 place-items-center rounded-full", toneClass[tone])}>
            <svg width="28" height="28" viewBox="0 0 20 20">
              {tone === "success" ? (
                <path d="M4.5 10.5l3.5 3.5 7.5-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              ) : (
                <path d="M10 5.5v5.5M10 14v.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              )}
            </svg>
          </span>
          <h2 className="text-body-lg font-semibold">{title}</h2>
          <p className="text-body text-ink-muted">{body}</p>
        </Card>
        {children}
      </main>
      <Footer>{actions}</Footer>
    </>
  );
}

function OrderFacts({ order, payment, children }: { order: OrderDetail; payment: CustomerPayment; children?: ReactNode }) {
  const { fulfillment } = order;
  const slot = fulfillment.slotStart ? [fulfillment.slotStart, fulfillment.slotEnd].filter(Boolean).join(" – ") : "Sớm nhất";
  return (
    <Card role="region" aria-labelledby="h-mine" className="gap-1">
      <h2 id="h-mine" className="text-body-lg font-semibold">
        Đơn của bạn
      </h2>
      <Fact label="Giờ lấy">{`${slot} ${dayPhrase(fulfillment.requestedDate)}`}</Fact>
      <Fact label="Cần trả trước">{formatVnd(requiredNow(payment))}</Fact>
      <Fact label="Tiệm đã nhận">{formatVnd(payment.verifiedNetPaidAmount)}</Fact>
      {children}
    </Card>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="flex justify-between gap-3 text-body">
      <span className="text-ink-muted">{label}</span>
      <b className="font-semibold tabular-nums">{children}</b>
    </p>
  );
}

function Footer({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 border-t border-line bg-paper px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto grid max-w-content gap-2">{children}</div>
    </div>
  );
}
