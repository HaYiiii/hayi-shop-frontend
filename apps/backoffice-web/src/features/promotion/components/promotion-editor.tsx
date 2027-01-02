import { Button, Field, StatusBadge, cn } from "@hayi/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { useWorkspace } from "../../../lib/workspace";
import {
  type Promotion,
  type PromotionCreateRequest,
  createPromotion,
  promotionKeys,
  promotionQuery,
  updatePromotion,
} from "../api/promotions";
import {
  type PromotionErrors,
  describeRules,
  fieldOrder,
  groupLabel,
  groups,
  patchOf,
  readPromotion,
  serverErrors,
  statusLabel,
  statusTone,
  toLocalInput,
  valueInput,
} from "../promotion";
import { type PromotionTarget, type ScopeType, scopeTypeOf, shownTargets } from "../scope";
import { TargetPicker, useTargetCatalog } from "./promotion-targets";

const weekdays = [
  { value: 1, label: "T2" },
  { value: 2, label: "T3" },
  { value: 3, label: "T4" },
  { value: 4, label: "T5" },
  { value: 5, label: "T6" },
  { value: 6, label: "T7" },
  { value: 7, label: "CN" },
];

/** A new Promotion starts as a DRAFT with these rules (API 11 §1). */
const blank: PromotionCreateRequest = {
  code: "",
  name: "",
  description: null,
  activationType: "AUTOMATIC",
  priority: 0,
  startsAt: null,
  endsAt: null,
  benefit: { type: "PERCENTAGE", value: 0, maxDiscountAmount: null },
  scope: { type: "ORDER", targets: [] },
  stacking: { mode: "EXCLUSIVE", group: "ORDER_DISCOUNT", compatibleGroups: [] },
  eligibility: { branchIds: [], weekdays: [], timeWindows: [], minEligibleSubtotal: null, firstOrderOnly: false },
  limits: { total: null, perCustomer: null, daily: null, perBranch: null },
  cancellationUsagePolicy: "RESTORE_USAGE",
  riskPolicy: "NONE",
};

interface PromotionEditorProps {
  /** The Promotion being edited; absent when creating one. */
  promotion?: Promotion;
}

/** D3o screen 61: create a DRAFT, or edit a DRAFT, SCHEDULED or PAUSED Promotion. */
export function PromotionEditor({ promotion: initial }: PromotionEditorProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { branches } = useWorkspace();
  const formRef = useRef<HTMLFormElement>(null);
  const [promotion, setPromotion] = useState(initial);
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [localErrors, setLocalErrors] = useState<PromotionErrors>({});
  const [attempt, setAttempt] = useState(0);
  const start = promotion ?? blank;
  const [rules, setRules] = useState<PromotionCreateRequest>(start);
  const locked = promotion?.usage.lockedByUsage ?? false;
  const [targets, setTargets] = useState<PromotionTarget[]>(start.scope.targets ?? []);
  const scopeType = scopeTypeOf((locked && promotion ? promotion : rules).scope.type);
  const catalog = useTargetCatalog(scopeType !== "ORDER");

  const branchName = (branchId: string) => (typeof branches === "object" ? branches.get(branchId)?.name : undefined) ?? "Chi nhánh";

  const save = useMutation({
    mutationFn: (form: HTMLFormElement): Promise<Promotion> => {
      if (promotion) return updatePromotion(api, promotion, patchOf(promotion, form).body);
      return createPromotion(api, readPromotion(form).body, idempotencyKey);
    },
    onSuccess: async (saved) => {
      queryClient.setQueryData(promotionKeys.detail(saved.promotionId), saved);
      await queryClient.invalidateQueries({ queryKey: [...promotionKeys.all, "list"] });
      await navigate({ to: "/promotions/$promotionId", params: { promotionId: saved.promotionId } });
    },
    onError: (error) => {
      // It was used meanwhile: show it as it is now, with the locked fields read-only.
      if (errorCode(error) === "PROMOTION_LOCKED_BY_USAGE") reload.mutate({ keepNotice: true });
    },
  });

  // `keepNotice`: the reload follows a save error that should stay on screen to say why the fields locked.
  const reload = useMutation({
    mutationFn: (_: { keepNotice: boolean }) =>
      queryClient.fetchQuery({ ...promotionQuery(api, initial!.promotionId), staleTime: 0 }),
    onSuccess: (latest, { keepNotice }) => {
      setPromotion(latest);
      setRules(latest);
      setTargets(latest.scope.targets ?? []);
      setLocalErrors({});
      if (!keepNotice) save.reset();
    },
  });

  const code = errorCode(save.error);
  const fromServer = serverErrors(save.error);
  const errors = { ...fromServer, ...localErrors };
  const count = Object.keys(errors).length;
  useFocusFirstError(formRef, errors, attempt);

  const notice =
    code === "VERSION_CONFLICT"
      ? "Khuyến mãi vừa được sửa ở nơi khác. Tải bản mới rồi sửa lại."
      : code === "PROMOTION_INVALID_TRANSITION"
        ? "Khuyến mãi đang chạy hoặc đã kết thúc nên không sửa được. Tạm dừng nó trước rồi sửa."
        : code === "PROMOTION_LOCKED_BY_USAGE"
          ? "Khuyến mãi vừa có lượt dùng nên chỉ còn sửa được tên, mô tả và kéo dài ngày kết thúc."
          : count > 0
            ? `Khuyến mãi chưa lưu được: kiểm tra ${count} ô được đánh dấu bên dưới.`
            : code === "PERMISSION_DENIED"
              ? "Bạn không có quyền sửa khuyến mãi."
              : code === "PROMOTION_INVALID_CONFIG"
                ? "Cấu hình này chưa chạy được ở bản hiện tại. Kiểm tra lại ưu đãi và phạm vi."
                : save.isError
                  ? "Chưa lưu được. Kiểm tra mạng rồi bấm Lưu lại."
                  : null;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    const form = event.currentTarget;
    const read = promotion ? patchOf(promotion, form) : readPromotion(form);
    setAttempt((n) => n + 1);
    save.reset();
    setLocalErrors(read.errors);
    if (Object.keys(read.errors).length === 0) save.mutate(form);
  }

  // The summary follows what is typed; once used, only the end may change, so it shows the stored rules.
  function follow(event: FormEvent<HTMLFormElement>) {
    const form = event.currentTarget;
    const read = promotion ? patchOf(promotion, form) : readPromotion(form);
    if (!locked) setRules(readPromotion(form).body);
    // A field fixed since the last submit loses its message; new ones wait for the next submit.
    if (Object.keys(localErrors).length > 0) {
      const still = Object.fromEntries(Object.entries(localErrors).filter(([field]) => field in read.errors));
      if (Object.keys(still).length !== Object.keys(localErrors).length) setLocalErrors(still);
    }
  }

  function changeTargets(next: PromotionTarget[]) {
    setTargets(next);
    // A list fixed since the last submit loses its message, as a typed field does.
    if (localErrors.targets && shownTargets(scopeType, next).length > 0) {
      const { targets: _fixed, ...rest } = localErrors;
      setLocalErrors(rest);
    }
  }

  // The summary names what is picked now: the pickers change no form field, so `rules` does not have it yet.
  const summary = locked && promotion ? promotion : { ...rules, scope: { type: scopeType, targets: shownTargets(scopeType, targets) } };

  const back = promotion ? (
    <Link to="/promotions/$promotionId" params={{ promotionId: promotion.promotionId }} className="justify-self-start text-body text-matcha-700 underline">
      ← {promotion.name}
    </Link>
  ) : (
    <Link to="/promotions" className="justify-self-start text-body text-matcha-700 underline">
      ← Khuyến mãi
    </Link>
  );

  return (
    <div className="grid gap-4">
      {back}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-heading-lg text-balance">{promotion ? "Sửa khuyến mãi" : "Tạo khuyến mãi"}</h1>
        <StatusBadge tone={statusTone[promotion?.status ?? "DRAFT"]} dot>
          {statusLabel[promotion?.status ?? "DRAFT"]}
        </StatusBadge>
      </div>

      {notice ? (
        <div className="grid justify-items-start gap-2">
          <FormAlert tone="danger">{notice}</FormAlert>
          {code === "VERSION_CONFLICT" ? (
            <Button variant="outline" busy={reload.isPending} onClick={() => reload.mutate({ keepNotice: false })}>
              Tải bản mới
            </Button>
          ) : null}
        </div>
      ) : null}
      {locked ? (
        <FormAlert tone="warning">
          {`Khuyến mãi đã có ${promotion!.usage.usedCount.toLocaleString("vi-VN")} lượt dùng, nên chỉ sửa được tên, mô tả và kéo dài ngày kết thúc. Muốn đổi mức giảm hay điều kiện, hãy tạo khuyến mãi mới.`}
        </FormAlert>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* Keyed by version: "Tải bản mới" refills the fields with what is stored now. */}
        <form
          key={promotion?.version ?? "new"}
          ref={formRef}
          noValidate
          aria-label={promotion ? "Sửa khuyến mãi" : "Tạo khuyến mãi"}
          className="grid gap-4"
          onSubmit={submit}
          onChange={follow}
        >
          <Info start={start} locked={locked} errors={errors} />
          <Activation start={start} locked={locked} />
          <Benefit start={start} locked={locked} errors={errors} scopeType={scopeType} />
          <Scope start={start} locked={locked} errors={errors} scopeType={scopeType}>
            {scopeType === "ORDER" ? null : (
              <TargetPicker
                scopeType={scopeType}
                targets={targets}
                onTargets={changeTargets}
                catalog={catalog}
                locked={locked}
                error={errors.targets}
              />
            )}
          </Scope>
          <Eligibility start={start} locked={locked} errors={errors} branches={branches} scopeType={scopeType} />
          <Limits start={start} locked={locked} errors={errors} />
          <Stacking start={start} locked={locked} errors={errors} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button asChild variant="outline">
              {promotion ? (
                <Link to="/promotions/$promotionId" params={{ promotionId: promotion.promotionId }}>
                  Huỷ
                </Link>
              ) : (
                <Link to="/promotions">Huỷ</Link>
              )}
            </Button>
            <Button type="submit" busy={save.isPending} disabled={code === "VERSION_CONFLICT"}>
              {promotion ? "Lưu thay đổi" : "Lưu nháp"}
            </Button>
          </div>
        </form>

        <aside aria-labelledby="promotion-summary" className="grid gap-3 rounded-lg border border-line bg-paper p-4 lg:sticky lg:top-4">
          <h2 id="promotion-summary" className="text-heading-sm font-semibold">
            Khách sẽ được
          </h2>
          <dl className="grid gap-2 text-body">
            {describeRules(summary, branchName, catalog.nameOf).map((line) => (
              <div key={line.term} className="grid gap-0.5">
                <dt className="text-caption text-ink-muted">{line.term}</dt>
                <dd className="m-0 min-w-0 break-words">{line.text}</dd>
              </div>
            ))}
          </dl>
        </aside>
      </div>
    </div>
  );
}

/** After a failed submit, the keyboard goes to the first field to fix, in form order. */
function useFocusFirstError(form: React.RefObject<HTMLFormElement | null>, errors: PromotionErrors, attempt: number) {
  const first = fieldOrder.find((name) => errors[name]);
  useEffect(() => {
    if (!first) return;
    const control = form.current?.querySelector<HTMLElement>(`[data-field="${first}"]`);
    control?.focus();
  }, [form, first, attempt]);
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`promotion-${id}`} className="grid gap-3 rounded-lg border border-line bg-paper p-4">
      <h2 id={`promotion-${id}`} className="text-heading-sm font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function ErrorText({ id, children }: { id: string; children: string | undefined }) {
  return children ? (
    <p id={id} className="m-0 text-caption font-medium text-danger">
      {children}
    </p>
  ) : null;
}

interface Choice {
  value: string;
  label: string;
  hint?: string;
}

/** Radio cards (D3o screen 61): the label says it all, the hint below it is optional. */
function Choices({
  legend,
  name,
  choices,
  value,
  onChange,
  disabled,
}: {
  legend: string;
  name: string;
  choices: Choice[];
  value: string;
  onChange?: (value: string) => void;
  disabled: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="m-0 min-w-0 border-0 p-0">
      <legend className="mb-2 text-label text-ink">{legend}</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {choices.map((c) => (
          <label
            key={c.value}
            className="flex min-h-control-touch cursor-pointer items-start gap-2 rounded-md border border-line p-3 text-body font-medium has-checked:border-matcha-700 has-checked:bg-matcha-50 has-disabled:cursor-not-allowed has-disabled:opacity-70"
          >
            <input
              type="radio"
              name={name}
              value={c.value}
              defaultChecked={c.value === value}
              onChange={() => onChange?.(c.value)}
              className="m-0 mt-0.5 size-5 shrink-0 accent-matcha-700"
            />
            <span className="grid gap-0.5">
              {c.label}
              {c.hint ? <span className="text-caption font-normal text-ink-muted">{c.hint}</span> : null}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

type Part = { start: PromotionCreateRequest; locked: boolean; errors: PromotionErrors };

function Info({ start, locked, errors }: Part) {
  return (
    <Section id="info" title="Thông tin">
      <Field.Group>
        <Field.Root>
          <Field.Label>Tên hiển thị cho khách</Field.Label>
          <Field.Input name="name" data-field="name" maxLength={160} autoComplete="off" defaultValue={start.name} />
          {errors.name ? <Field.Error>{errors.name}</Field.Error> : null}
        </Field.Root>
        <Field.Root>
          <Field.Label>Mã nội bộ</Field.Label>
          <Field.Input
            name="code"
            data-field="code"
            maxLength={64}
            autoComplete="off"
            spellCheck={false}
            translate="no"
            className="font-mono"
            disabled={locked}
            defaultValue={start.code}
          />
          {errors.code ? <Field.Error>{errors.code}</Field.Error> : <Field.Hint>Chỉ để nhận biết trong Backoffice, khách không nhập mã này.</Field.Hint>}
        </Field.Root>
      </Field.Group>
      <Field.Root>
        <Field.Label>Mô tả (tuỳ chọn)</Field.Label>
        <Field.Textarea name="description" data-field="description" rows={2} maxLength={1000} defaultValue={start.description ?? ""} />
        {errors.description ? <Field.Error>{errors.description}</Field.Error> : null}
      </Field.Root>
    </Section>
  );
}

function Activation({ start, locked }: Omit<Part, "errors">) {
  return (
    <Section id="activation" title="Cách áp">
      <Choices
        legend="Cách áp"
        name="activationType"
        value={start.activationType}
        disabled={locked}
        choices={[
          { value: "AUTOMATIC", label: "Tự động", hint: "Áp cho mọi giỏ đủ điều kiện" },
          { value: "COUPON", label: "Mã coupon", hint: "Khách nhập mã ở giỏ hàng; tạo mã sau khi lưu" },
        ]}
      />
    </Section>
  );
}

/** D3o screen 61 "Áp cho": the whole order, chosen Products or chosen Categories (Decision BU4). */
function Scope({ start, locked, scopeType, children }: Part & { scopeType: ScopeType; children: ReactNode }) {
  return (
    <Section id="scope" title="Áp cho">
      <Choices
        legend="Phạm vi"
        name="scopeType"
        value={scopeTypeOf(start.scope.type)}
        disabled={locked}
        choices={[
          { value: "ORDER", label: "Cả đơn", hint: "Giảm trên tiền món của cả đơn" },
          { value: "PRODUCT", label: "Món chọn", hint: "Chỉ các món bạn chọn" },
          { value: "CATEGORY", label: "Danh mục chọn", hint: "Mọi món trong danh mục" },
        ]}
      />
      {children}
      {scopeType === "CATEGORY" ? (
        <p className="m-0 text-caption text-ink-muted">Chọn danh mục cha là gồm cả các danh mục con của nó.</p>
      ) : null}
      {scopeType === "ORDER" ? null : (
        <p className="m-0 text-caption text-ink-muted">
          Món hay danh mục trừ ra không bao giờ được giảm. Chỉ chọn phần trừ ra thì mọi món còn lại đều được giảm.
        </p>
      )}
      <p className="m-0 text-caption text-ink-muted">Giảm theo món tính trước, rồi mới tới giảm cả đơn.</p>
    </Section>
  );
}

function Benefit({ start, locked, errors, scopeType }: Part & { scopeType: ScopeType }) {
  const [type, setType] = useState(start.benefit.type);
  const percent = type === "PERCENTAGE";
  // A cap also bounds a fixed amount taken off each unit (Decision BU3).
  const capped = percent || scopeType !== "ORDER";
  return (
    <Section id="benefit" title="Ưu đãi">
      <Choices
        legend="Kiểu giảm"
        name="benefitType"
        value={start.benefit.type}
        disabled={locked}
        onChange={(v) => setType(v === "FIXED_AMOUNT" ? "FIXED_AMOUNT" : "PERCENTAGE")}
        choices={[
          { value: "PERCENTAGE", label: "Giảm theo %" },
          { value: "FIXED_AMOUNT", label: "Giảm số tiền" },
        ]}
      />
      <Field.Group>
        <Field.Root>
          <Field.Label>{percent ? "Mức giảm (%)" : "Số tiền giảm (₫)"}</Field.Label>
          <Field.Input
            name="value"
            data-field="value"
            inputMode={percent ? "decimal" : "numeric"}
            autoComplete="off"
            className="tabular-nums"
            disabled={locked}
            defaultValue={start.benefit.value ? valueInput(start) : ""}
          />
          {errors.value ? <Field.Error>{errors.value}</Field.Error> : null}
        </Field.Root>
        {capped ? (
          <Field.Root>
            <Field.Label>{percent ? "Giảm tối đa (₫, tuỳ chọn)" : "Tổng giảm tối đa mỗi đơn (₫, tuỳ chọn)"}</Field.Label>
            <Field.Input
              name="maxDiscountAmount"
              data-field="maxDiscountAmount"
              inputMode="numeric"
              autoComplete="off"
              className="tabular-nums"
              disabled={locked}
              defaultValue={start.benefit.maxDiscountAmount?.toLocaleString("vi-VN") ?? ""}
            />
            {errors.maxDiscountAmount ? <Field.Error>{errors.maxDiscountAmount}</Field.Error> : null}
          </Field.Root>
        ) : null}
      </Field.Group>
      {!percent && scopeType !== "ORDER" ? (
        <p className="m-0 text-caption text-ink-muted">Số tiền này trừ trên từng phần món được giảm, không quá giá của phần đó.</p>
      ) : null}
      <p className="text-caption text-ink-muted">Giảm không bao giờ làm tiền món hay tiền đơn xuống dưới 0.</p>
    </Section>
  );
}

function Eligibility({
  start,
  locked,
  errors,
  branches,
  scopeType,
}: Part & { branches: ReturnType<typeof useWorkspace>["branches"]; scopeType: ScopeType }) {
  const e = start.eligibility;
  const chosen = e?.branchIds ?? [];
  const [mode, setMode] = useState(chosen.length ? "SELECTED" : "ALL");
  const options = typeof branches === "object" ? [...branches].map(([branchId, b]) => ({ branchId, name: b.name })) : [];
  // A chosen Branch stays listed even when its name did not load, so saving does not drop it.
  for (const branchId of chosen) if (!options.some((o) => o.branchId === branchId)) options.push({ branchId, name: "Chi nhánh đã chọn" });
  const days = e?.weekdays?.length ? e.weekdays : weekdays.map((d) => d.value);
  const window = e?.timeWindows?.[0];

  return (
    <Section id="eligibility" title="Điều kiện">
      {/* Decision BU1: every time rule goes by when the order is placed. */}
      <p className="m-0 text-caption text-ink-muted">
        Bắt đầu, kết thúc, ngày trong tuần và khung giờ đều tính theo lúc khách đặt đơn, không theo giờ lấy món.
      </p>
      <Field.Group>
        <Field.Root>
          <Field.Label>Bắt đầu (tuỳ chọn)</Field.Label>
          <Field.Input type="datetime-local" name="startsAt" data-field="startsAt" disabled={locked} defaultValue={toLocalInput(start.startsAt ?? null)} />
          {errors.startsAt ? <Field.Error>{errors.startsAt}</Field.Error> : <Field.Hint>Để trống: chạy ngay khi lên lịch.</Field.Hint>}
        </Field.Root>
        <Field.Root>
          <Field.Label>Kết thúc (tuỳ chọn)</Field.Label>
          {/* Once used, an end can only move later; with none stored it cannot be set (API 11 §1). */}
          <Field.Input
            type="datetime-local"
            name="endsAt"
            data-field="endsAt"
            disabled={locked && !start.endsAt}
            defaultValue={toLocalInput(start.endsAt ?? null)}
          />
          {errors.endsAt ? (
            <Field.Error>{errors.endsAt}</Field.Error>
          ) : (
            <Field.Hint>
              {locked
                ? start.endsAt
                  ? "Chỉ được kéo dài, không rút ngắn."
                  : "Không có ngày kết thúc: chạy tới khi tạm dừng hoặc lưu trữ."
                : "Để trống là chạy tới khi tạm dừng hoặc lưu trữ."}
            </Field.Hint>
          )}
        </Field.Root>
      </Field.Group>

      <fieldset disabled={locked} className="m-0 min-w-0 border-0 p-0" aria-describedby={errors.weekdays ? "promotion-weekdays-error" : undefined}>
        <legend className="mb-2 text-label text-ink">Ngày trong tuần</legend>
        <div className="flex flex-wrap gap-2">
          {weekdays.map((d, i) => (
            <label
              key={d.value}
              className="flex min-h-control-touch min-w-14 cursor-pointer items-center justify-center gap-2 rounded-md border border-line px-3 text-body font-medium has-checked:border-matcha-700 has-checked:bg-matcha-50"
            >
              <input
                type="checkbox"
                name="weekday"
                value={d.value}
                data-field={i === 0 ? "weekdays" : undefined}
                defaultChecked={days.includes(d.value)}
                className="m-0 size-4 accent-matcha-700"
              />
              {d.label}
            </label>
          ))}
        </div>
        <ErrorText id="promotion-weekdays-error">{errors.weekdays}</ErrorText>
      </fieldset>

      <Field.Group columns={3}>
        <Field.Root>
          <Field.Label>Khung giờ đặt đơn từ (tuỳ chọn)</Field.Label>
          <Field.Input type="time" name="timeStart" disabled={locked} defaultValue={window?.start ?? ""} />
        </Field.Root>
        <Field.Root>
          <Field.Label>đến</Field.Label>
          <Field.Input type="time" name="timeEnd" data-field="timeEnd" disabled={locked} defaultValue={window?.end ?? ""} />
          {errors.timeEnd ? <Field.Error>{errors.timeEnd}</Field.Error> : null}
        </Field.Root>
        <Field.Root>
          <Field.Label>Đơn tối thiểu (₫, tuỳ chọn)</Field.Label>
          <Field.Input
            name="minEligibleSubtotal"
            data-field="minEligibleSubtotal"
            inputMode="numeric"
            autoComplete="off"
            className="tabular-nums"
            disabled={locked}
            defaultValue={e?.minEligibleSubtotal?.toLocaleString("vi-VN") ?? ""}
          />
          {errors.minEligibleSubtotal ? (
            <Field.Error>{errors.minEligibleSubtotal}</Field.Error>
          ) : (
            <Field.Hint>
              {scopeType === "ORDER" ? "Tính trên tiền món trước giảm" : "Chỉ tính tiền các món được giảm, trước giảm, không gồm phí giao"}
            </Field.Hint>
          )}
        </Field.Root>
      </Field.Group>

      <Field.Root>
        <Field.Label>Chi nhánh</Field.Label>
        <Field.Select name="branchMode" disabled={locked} value={mode} onChange={(ev) => setMode(ev.target.value)}>
          <option value="ALL">Mọi chi nhánh</option>
          <option value="SELECTED">Chỉ chi nhánh chọn…</option>
        </Field.Select>
      </Field.Root>
      {mode === "SELECTED" ? (
        <fieldset disabled={locked} className="m-0 min-w-0 border-0 p-0">
          <legend className="sr-only">Chi nhánh áp dụng</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {options.map((b, i) => (
              <label key={b.branchId} className="flex min-h-control-touch cursor-pointer items-center gap-2 rounded-md border border-line px-3 text-body">
                <input
                  type="checkbox"
                  name="branchId"
                  value={b.branchId}
                  data-field={i === 0 ? "branchIds" : undefined}
                  defaultChecked={chosen.includes(b.branchId)}
                  className="m-0 size-4 accent-matcha-700"
                />
                {b.name}
              </label>
            ))}
          </div>
          {branches === "failed" ? <p className="m-0 text-caption text-ink-muted">Chưa tải được danh sách chi nhánh.</p> : null}
          <ErrorText id="promotion-branches-error">{errors.branchIds}</ErrorText>
        </fieldset>
      ) : (
        <ErrorText id="promotion-branches-error">{errors.branchIds}</ErrorText>
      )}

      <label className="flex min-h-control-touch cursor-pointer items-center gap-2 text-body has-disabled:cursor-not-allowed">
        <input type="checkbox" name="firstOrderOnly" disabled={locked} defaultChecked={e?.firstOrderOnly ?? false} className="m-0 size-5 accent-matcha-700" />
        Chỉ đơn đầu tiên của khách
      </label>
    </Section>
  );
}

function Limits({ start, locked, errors }: Part) {
  const l = start.limits;
  const limit = (name: "total" | "perCustomer" | "daily", label: string) => (
    <Field.Root>
      <Field.Label>{label}</Field.Label>
      <Field.Input
        name={name}
        data-field={name}
        inputMode="numeric"
        autoComplete="off"
        className="tabular-nums"
        disabled={locked}
        defaultValue={l?.[name]?.toLocaleString("vi-VN") ?? ""}
      />
      {errors[name] ? <Field.Error>{errors[name]}</Field.Error> : null}
    </Field.Root>
  );
  return (
    <Section id="limits" title="Giới hạn lượt dùng">
      <Field.Group columns={3}>
        {limit("total", "Tổng (tuỳ chọn)")}
        {limit("perCustomer", "Mỗi khách (tuỳ chọn)")}
        {limit("daily", "Mỗi ngày (tuỳ chọn)")}
      </Field.Group>
      <p className="text-caption text-ink-muted">Để trống là không giới hạn. Lượt chỉ bị trừ khi đặt đơn thành công.</p>
      <Choices
        legend="Khi đơn bị huỷ"
        name="cancellationUsagePolicy"
        value={start.cancellationUsagePolicy}
        disabled={locked}
        choices={[
          { value: "RESTORE_USAGE", label: "Trả lại lượt", hint: "Khách dùng lại được" },
          { value: "KEEP_USAGE", label: "Giữ lượt đã dùng" },
        ]}
      />
    </Section>
  );
}

function Stacking({ start, locked, errors }: Part) {
  const s = start.stacking;
  const [mode, setMode] = useState<string>(s.mode);
  const selected = mode === "STACKABLE_WITH_SELECTED_GROUPS";
  return (
    <Section id="stacking" title="Cộng dồn với khuyến mãi khác">
      <Choices
        legend="Cộng dồn"
        name="stackingMode"
        value={s.mode}
        disabled={locked}
        onChange={setMode}
        choices={[
          { value: "EXCLUSIVE", label: "Không cộng dồn", hint: "Chỉ áp riêng khuyến mãi này" },
          { value: "STACKABLE", label: "Cộng dồn với tất cả" },
          { value: "STACKABLE_WITH_SELECTED_GROUPS", label: "Chỉ với nhóm chọn" },
        ]}
      />
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field.Root>
          <Field.Label>Nhóm của khuyến mãi này</Field.Label>
          <Field.Select name="stackingGroup" disabled={locked} defaultValue={s.group}>
            {groups.map((g) => (
              <option key={g} value={g}>
                {groupLabel[g]}
              </option>
            ))}
          </Field.Select>
        </Field.Root>
        <fieldset
          disabled={locked || !selected}
          className={cn("m-0 min-w-0 border-0 p-0", !selected && "opacity-60")}
          aria-describedby={errors.compatibleGroups ? "promotion-groups-error" : undefined}
        >
          <legend className="mb-2 text-label text-ink">Cộng dồn được với</legend>
          <div className="flex flex-wrap gap-3">
            {groups.map((g, i) => (
              <label key={g} className="flex min-h-control-touch cursor-pointer items-center gap-2 text-body">
                <input
                  type="checkbox"
                  name="compatibleGroup"
                  value={g}
                  data-field={i === 0 ? "compatibleGroups" : undefined}
                  defaultChecked={s.compatibleGroups?.includes(g)}
                  className="m-0 size-4 accent-matcha-700"
                />
                {groupLabel[g]}
              </label>
            ))}
          </div>
          <ErrorText id="promotion-groups-error">{errors.compatibleGroups}</ErrorText>
        </fieldset>
      </div>
    </Section>
  );
}
