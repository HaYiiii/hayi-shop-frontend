import { formatVnd } from "@hayi/domain-utils";
import { Button, Card, Field, Table } from "@hayi/ui";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type FormEvent, useRef, useState } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { useWorkspace } from "../../../lib/workspace";
import { findCustomers } from "../../order/api/on-behalf";
import { ItemsSection } from "../../order/components/order-on-behalf";
import { type DraftLine, lineLabel } from "../../order/on-behalf";
import { simulatePromotions } from "../api/promotions";
import {
  type PromotionSimulateRequest,
  type PromotionSimulation,
  appliedSource,
  readCoupon,
  readPhone,
  readPickup,
  simulatedCouponNote,
} from "../usages";

type FieldName = "branch" | "pickup" | "lines" | "phone" | "coupon";
type Errors = Partial<Record<FieldName, string>>;

/** What was priced: the result and the names of its lines, so a later edit of the form does not rename them. */
type Result = { simulation: PromotionSimulation; lines: DraftLine[] };

/** Why a simulation failed when no field explains it (Problem `code`). */
function simulateProblem(error: unknown): string {
  switch (errorCode(error)) {
    case "BRANCH_SCOPE_DENIED":
    case "PERMISSION_DENIED":
      return "Bạn không xem được khuyến mãi ở chi nhánh này.";
    case "BRANCH_NOT_FOUND":
      return "Không tìm thấy chi nhánh. Chọn chi nhánh khác.";
    case "PROMOTION_INVALID_CONFIG":
      return "Có khuyến mãi đang chạy bị cấu hình sai nên chưa tính được. Kiểm tra các khuyến mãi đang chạy.";
    case "VALIDATION_FAILED":
      return "Giỏ hàng chưa hợp lệ. Kiểm tra món, giờ lấy và mã rồi tính lại.";
    default:
      return "Chưa tính thử được. Kiểm tra mạng rồi thử lại.";
  }
}

/**
 * D3o screen 65: prices a made-up basket with the Promotions running at a Branch, as checkout would (API 11 §1.1).
 * Creates no Order and uses no turn (BT4).
 */
export function PromotionSimulate() {
  const api = useApi();
  const { branches, scope } = useWorkspace();
  const options = typeof branches === "object" ? [...branches].map(([branchId, b]) => ({ branchId, name: b.name })) : [];
  const [branchId, setBranchId] = useState(scope.kind === "branch" ? scope.branchId : "");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [phone, setPhone] = useState("");
  const [coupon, setCoupon] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [result, setResult] = useState<Result | null>(null);
  const branchRef = useRef<HTMLSelectElement>(null);
  const pickupRef = useRef<HTMLInputElement>(null);
  const linesRef = useRef<HTMLParagraphElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const couponRef = useRef<HTMLInputElement>(null);

  const simulate = useMutation({
    mutationFn: async ({ body, phone, lines }: { body: PromotionSimulateRequest; phone: string | null; lines: DraftLine[] }) => {
      if (phone) {
        const [customer] = await findCustomers(api, phone);
        if (!customer) return { noCustomer: true as const };
        body = { ...body, customerId: customer.customerId };
      }
      return { simulation: await simulatePromotions(api, body), lines };
    },
    onSuccess: (answer) => {
      if ("noCustomer" in answer) {
        setErrors({ phone: "Không có khách nào với số này. Để trống để tính như khách mới chưa đăng nhập." });
        return;
      }
      setResult(answer);
    },
  });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const pickup = readPickup(date, time);
    const customerPhone = phone.trim() ? readPhone(phone) : null;
    const code = readCoupon(coupon);
    const next: Errors = {
      branch: branchId ? undefined : "Chọn chi nhánh.",
      pickup: pickup ? undefined : "Chọn ngày và giờ lấy.",
      lines: lines.length > 0 ? undefined : "Thêm ít nhất một món.",
      phone: phone.trim() && !customerPhone ? "Số điện thoại gồm 10 số, bắt đầu bằng 0." : undefined,
      coupon: code.error ?? undefined,
    };
    setErrors(next);
    const first = (["branch", "pickup", "lines", "phone", "coupon"] as const).find((f) => next[f]);
    if (first) {
      ({ branch: branchRef, pickup: pickupRef, lines: linesRef, phone: phoneRef, coupon: couponRef })[first].current?.focus();
      return;
    }
    if (!pickup) return;
    simulate.mutate({
      phone: customerPhone,
      lines,
      body: {
        branchId,
        lines: lines.map((l) => ({ productId: l.productId, variantId: l.variantId, optionItemIds: l.optionItemIds, quantity: l.quantity })),
        fulfillment: { type: "PICKUP", ...pickup },
        orderType: "INDIVIDUAL",
        couponCode: code.code,
      },
    });
  };

  return (
    <div className="grid gap-4">
      <Link to="/promotions" className="justify-self-start text-body text-matcha-700 underline">
        ← Khuyến mãi
      </Link>
      <div className="grid gap-1">
        <h1 className="font-display text-heading-lg text-balance">Thử áp giỏ hàng</h1>
        <p className="text-body text-ink-muted">Xem giỏ hàng giả định được giảm thế nào. Không tạo đơn, không trừ lượt.</p>
      </div>
      <div className="grid items-start gap-4 min-[1400px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card aria-labelledby="sim-form-title" role="region">
          <h2 id="sim-form-title" className="text-heading-sm">
            Giỏ hàng giả định
          </h2>
          <Field.Group columns={3}>
            <Field.Root>
              <Field.Label>Chi nhánh</Field.Label>
              <Field.Select
                ref={branchRef}
                name="branchId"
                value={branchId}
                aria-invalid={errors.branch ? true : undefined}
                onChange={(e) => {
                  setBranchId(e.target.value);
                  // Another Branch has another menu.
                  setLines([]);
                  setResult(null);
                }}
              >
                <option value="">Chọn chi nhánh…</option>
                {options.map((b) => (
                  <option key={b.branchId} value={b.branchId}>
                    {b.name}
                  </option>
                ))}
              </Field.Select>
              {errors.branch ? <Field.Error>{errors.branch}</Field.Error> : null}
            </Field.Root>
            <Field.Root>
              <Field.Label>Ngày lấy</Field.Label>
              <Field.Input
                ref={pickupRef}
                type="date"
                name="requestedDate"
                value={date}
                aria-invalid={errors.pickup ? true : undefined}
                onChange={(e) => setDate(e.target.value)}
              />
              {errors.pickup ? <Field.Error>{errors.pickup}</Field.Error> : null}
            </Field.Root>
            <Field.Root>
              <Field.Label>Giờ lấy</Field.Label>
              <Field.Input type="time" name="slotStart" value={time} onChange={(e) => setTime(e.target.value)} />
              <Field.Hint>Giờ bắt đầu khung lấy, giờ chi nhánh.</Field.Hint>
            </Field.Root>
          </Field.Group>

          {branchId ? (
            <ItemsSection
              title="Món"
              branchId={branchId}
              lines={lines}
              onAdd={(line) => setLines((ls) => (ls.length < 50 ? [...ls, line] : ls))}
              onRemove={(key) => setLines((ls) => ls.filter((l) => l.key !== key))}
            />
          ) : (
            <p className="text-label font-normal text-ink-muted">Chọn chi nhánh để chọn món từ menu của chi nhánh đó.</p>
          )}
          {/* Always there, so the submit can focus it in the same event that sets the message. */}
          <p ref={linesRef} tabIndex={-1} className="text-label text-danger empty:hidden">
            {errors.lines}
          </p>

          <form className="grid gap-4" onSubmit={submit} noValidate aria-label="Tính thử">
            <Field.Group columns={2}>
              <Field.Root>
                <Field.Label>Khách (tuỳ chọn)</Field.Label>
                <Field.Input
                  ref={phoneRef}
                  type="tel"
                  inputMode="tel"
                  name="customerPhone"
                  autoComplete="off"
                  placeholder="Số điện thoại…"
                  value={phone}
                  aria-invalid={errors.phone ? true : undefined}
                  onChange={(e) => setPhone(e.target.value)}
                />
                {errors.phone ? <Field.Error>{errors.phone}</Field.Error> : <Field.Hint>Để xét “đơn đầu tiên” và lượt mỗi khách.</Field.Hint>}
              </Field.Root>
              <Field.Root>
                <Field.Label>Mã coupon (tuỳ chọn)</Field.Label>
                <Field.Input
                  ref={couponRef}
                  name="couponCode"
                  autoComplete="off"
                  spellCheck={false}
                  translate="no"
                  className="font-mono uppercase"
                  placeholder="FIRST10…"
                  maxLength={64}
                  value={coupon}
                  aria-invalid={errors.coupon ? true : undefined}
                  onChange={(e) => setCoupon(e.target.value)}
                />
                {errors.coupon ? <Field.Error>{errors.coupon}</Field.Error> : null}
              </Field.Root>
            </Field.Group>
            {simulate.isError ? <FormAlert tone="danger">{simulateProblem(simulate.error)}</FormAlert> : null}
            <Button type="submit" busy={simulate.isPending} className="justify-self-start">
              Tính thử
            </Button>
          </form>
        </Card>

        <Card aria-labelledby="sim-result-title" role="region">
          <h2 id="sim-result-title" className="text-heading-sm">
            Kết quả
          </h2>
          <div aria-live="polite" className="grid gap-4">
            {result ? (
              <SimulationResult result={result} />
            ) : (
              <p className="text-body text-ink-muted">Nhập giỏ hàng rồi bấm “Tính thử”.</p>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

const labelOf = (line: DraftLine | undefined, quantity: number) => (line ? lineLabel(line) : `${quantity} món`);
const money = (value: number | null) => (value == null ? "—" : formatVnd(value));
const minus = (value: number | null) => (value ? `−${formatVnd(value)}` : "—");

function SimulationResult({ result: { simulation, lines } }: { result: Result }) {
  const couponNote = simulatedCouponNote(simulation.coupon);
  const { totals } = simulation;
  const unpriced = simulation.lines.some((l) => l.unitPrice == null || l.issues.length > 0);
  return (
    <>
      {couponNote ? <FormAlert tone="warning">{couponNote}</FormAlert> : null}
      {unpriced ? <FormAlert tone="warning">Có món chưa tính được giá (hết, tạm ngưng hoặc không bán giờ này) nên không được giảm.</FormAlert> : null}

      <section aria-labelledby="sim-applied" className="grid gap-2">
        <h3 id="sim-applied" className="text-body font-semibold">
          Khuyến mãi được áp
        </h3>
        {simulation.appliedPromotions.length === 0 ? (
          <p className="text-body text-ink-muted">Không có khuyến mãi nào áp được cho giỏ hàng này.</p>
        ) : (
          <ul className="grid gap-1.5">
            {simulation.appliedPromotions.map((p) => (
              <li key={p.promotionId} className="flex items-baseline justify-between gap-3 text-body">
                <span className="min-w-0">
                  <Link to="/promotions/$promotionId" params={{ promotionId: p.promotionId }} className="font-medium text-matcha-700 underline">
                    {p.name}
                  </Link>
                  <span className="text-label font-normal text-ink-muted">{` · ${appliedSource(p, simulation.coupon)}`}</span>
                </span>
                <span className="font-semibold text-success tabular-nums">{`−${formatVnd(p.amount)}`}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="overflow-x-auto">
        <Table.Root aria-label="Từng món sau giảm">
          <Table.Head>
            <Table.Row>
              <Table.HeaderCell>Món</Table.HeaderCell>
              <Table.HeaderCell numeric>Tiền món</Table.HeaderCell>
              <Table.HeaderCell numeric>Giảm theo món</Table.HeaderCell>
              <Table.HeaderCell numeric>Phần giảm đơn</Table.HeaderCell>
              <Table.HeaderCell numeric>Còn</Table.HeaderCell>
            </Table.Row>
          </Table.Head>
          <Table.Body>
            {simulation.lines.map((l) => (
              <Table.Row key={l.index}>
                <Table.Cell>{labelOf(lines[l.index], l.quantity)}</Table.Cell>
                <Table.Cell numeric>{money(l.grossLineTotal)}</Table.Cell>
                <Table.Cell numeric>{minus(l.productDiscountAmount)}</Table.Cell>
                <Table.Cell numeric>{minus(l.orderDiscountAllocated)}</Table.Cell>
                <Table.Cell numeric className="font-semibold">
                  {money(l.netLineTotal)}
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Root>
      </div>

      <dl className="grid gap-1.5 text-body">
        <div className="flex justify-between gap-3">
          <dt>Tiền món</dt>
          <dd className="tabular-nums">{formatVnd(totals.grossProductSubtotal)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>Giảm theo món</dt>
          <dd className="tabular-nums">{minus(totals.productDiscountTotal)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>Giảm cả đơn</dt>
          <dd className="tabular-nums">{minus(totals.orderDiscountTotal)}</dd>
        </div>
        <div className="flex justify-between gap-3 border-t border-line pt-2 text-heading-sm font-semibold">
          <dt>Tổng</dt>
          <dd className="tabular-nums">{formatVnd(totals.total)}</dd>
        </div>
      </dl>
      <p className="rounded-md bg-sunken px-3 py-2 text-label font-normal">
        Giảm theo món tính trước, giảm cả đơn tính trên phần còn lại rồi chia cho từng món. Kết quả giống lúc khách xem giỏ hàng.
      </p>
    </>
  );
}
