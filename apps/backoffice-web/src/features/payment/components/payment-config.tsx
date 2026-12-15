import { ApiError } from "@hayi/api-client";
import { Button, Card, Field, Skeleton } from "@hayi/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { errorCode, useApi } from "../../../lib/api";
import { FormAlert } from "../../../lib/form-alert";
import { PermissionGuard } from "../../../lib/permission-guard";
import { useWorkspace } from "../../../lib/workspace";
import { BranchSectionHeader } from "../../branch/components/branch-section-header";
import { paymentConfigsQuery, paymentKeys, replacePaymentConfig } from "../api/payment-config";
import {
  type PaymentMethod,
  type PaymentMethodConfig,
  type PaymentMethodConfigInput,
  type PrepaymentRequirement,
  type QrDraft,
  type QrErrors,
  banks,
  payAtStoreRequest,
  qrDraftOf,
  qrRequest,
  qrServerErrors,
} from "../payment-config-form";

/** D3j screen 36: which payment methods a Branch offers and the QR transfer rules (API 05 §3.5, Payment §9.5–9.8). */
export function PaymentConfigScreen({ branchId }: { branchId: string }) {
  return (
    <PermissionGuard permission="PAYMENT_VIEW">
      <PaymentConfigLoader branchId={branchId} />
    </PermissionGuard>
  );
}

function PaymentConfigLoader({ branchId }: { branchId: string }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const configs = useQuery(paymentConfigsQuery(api, branchId));
  // Only "Tải lại" after a 412 throws the edits away: the editor starts again from the fetched data.
  const [round, setRound] = useState(0);

  const payAtStore = configs.data?.find((c) => c.method === "PAY_AT_STORE");
  const qr = configs.data?.find((c) => c.method === "MANUAL_QR_TRANSFER");
  if (!payAtStore || !qr) {
    if (configs.isError) {
      return (
        <div className="grid justify-items-start gap-2">
          <FormAlert tone="danger">Chưa tải được cấu hình thanh toán. Kiểm tra mạng rồi thử lại.</FormAlert>
          <Button variant="outline" onClick={() => void configs.refetch()}>
            Thử lại
          </Button>
        </div>
      );
    }
    return <Skeleton className="h-96 w-full max-w-form" />;
  }

  async function reload() {
    await queryClient.refetchQueries({ queryKey: paymentKeys.configs(branchId) });
    setRound((n) => n + 1);
  }

  return <PaymentConfigEditor key={round} branchId={branchId} payAtStore={payAtStore} qr={qr} onReload={() => void reload()} />;
}

/** Pay at store was saved, the QR transfer was not. */
class PartlySaved extends Error {
  constructor(
    readonly cause: unknown,
    readonly saved: PaymentMethodConfig[],
  ) {
    super("Save failed");
  }
}

type Change = { method: PaymentMethod; version: number; body: PaymentMethodConfigInput };

const prepaymentOptions: { value: PrepaymentRequirement; label: string; hint: string }[] = [
  { value: "FULL_PREPAYMENT_REQUIRED", label: "Toàn bộ", hint: "Khách chuyển đủ tổng đơn." },
  { value: "PARTIAL_PREPAYMENT_REQUIRED", label: "Đặt cọc", hint: "Phần còn lại trả tại quầy." },
  { value: "NOT_REQUIRED", label: "Không bắt buộc", hint: "Chuyển khoản là tuỳ chọn." },
];

interface EditorProps {
  branchId: string;
  payAtStore: PaymentMethodConfig;
  qr: PaymentMethodConfig;
  onReload: () => void;
}

function PaymentConfigEditor({ branchId, payAtStore, qr, onReload }: EditorProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const canEdit = useWorkspace().permissions.has("PAYMENT_CONFIG_MANAGE");
  const formRef = useRef<HTMLFormElement>(null);
  const qrTitleId = useId();
  const storeTitleId = useId();
  const receiverTitleId = useId();

  // What the editor started from; drafts are compared with it and saved over its versions.
  const [basis, setBasis] = useState({ payAtStore, qr });
  const [storeEnabled, setStoreEnabled] = useState(payAtStore.isEnabled);
  const [draft, setDraft] = useState<QrDraft>(() => qrDraftOf(qr));
  const [clientErrors, setClientErrors] = useState<QrErrors | null>(null);
  const [notice, setNotice] = useState<{ tone: "success"; text: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Fields changed since the last save: their marks are gone, the others stay until the next save.
  const [edited, setEdited] = useState<ReadonlySet<string>>(new Set());

  const storeDirty = storeEnabled !== basis.payAtStore.isEnabled;
  const qrDirty = JSON.stringify(draft) !== JSON.stringify(qrDraftOf(basis.qr));

  const save = useMutation({
    mutationFn: async (changes: Change[]) => {
      const saved: PaymentMethodConfig[] = [];
      try {
        for (const change of changes) saved.push(await replacePaymentConfig(api, branchId, change.method, change.version, change.body));
      } catch (cause) {
        throw new PartlySaved(cause, saved);
      }
      return saved;
    },
  });

  function remember(saved: PaymentMethodConfig[]) {
    if (saved.length === 0) return;
    queryClient.setQueryData<PaymentMethodConfig[]>(paymentKeys.configs(branchId), (old) =>
      old?.map((c) => saved.find((s) => s.method === c.method) ?? c),
    );
    setBasis((b) => ({
      payAtStore: saved.find((s) => s.method === "PAY_AT_STORE") ?? b.payAtStore,
      qr: saved.find((s) => s.method === "MANUAL_QR_TRANSFER") ?? b.qr,
    }));
  }

  const cause = save.error instanceof PartlySaved ? save.error.cause : save.error;
  const partlySaved = save.error instanceof PartlySaved && save.error.saved.length > 0;
  const code = errorCode(cause);
  const refused = cause instanceof ApiError && cause.status === 422 ? qrServerErrors(cause.problem.errors ?? [], draft.depositType) : null;
  const marked: QrErrors = clientErrors ?? refused?.fields ?? {};
  const rest = clientErrors ? 0 : (refused?.rest ?? 0);
  const refusedCount = Object.keys(marked).length + rest;
  const errors = Object.fromEntries(Object.entries(marked).filter(([field]) => !edited.has(field))) as QrErrors;
  const badCount = Object.keys(errors).length + rest;

  useEffect(() => {
    if (refusedCount === 0) return;
    // After a refused save, the keyboard goes to the first marked field (not again while the user fixes them).
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [refusedCount, attempt, save.error]);

  function change(next: Partial<QrDraft>) {
    setNotice(null);
    // A new deposit type empties the amount: its mark goes with it.
    const fields = Object.keys(next).map((key) => (key === "depositType" ? "depositValue" : key));
    setEdited((current) => new Set([...current, ...fields]));
    setDraft((d) => ({ ...d, ...next }));
  }

  function undo() {
    save.reset();
    setEdited(new Set());
    setClientErrors(null);
    setNotice(null);
    setStoreEnabled(basis.payAtStore.isEnabled);
    setDraft(qrDraftOf(basis.qr));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setAttempt((n) => n + 1);
    setNotice(null);
    setEdited(new Set());
    if (!storeDirty && !qrDirty) {
      setNotice({ tone: "success", text: "Không có thay đổi nào cần lưu." });
      return;
    }
    const changes: Change[] = [];
    if (storeDirty) changes.push({ method: "PAY_AT_STORE", version: basis.payAtStore.version, body: payAtStoreRequest(storeEnabled) });
    if (qrDirty) {
      const request = qrRequest(draft);
      if (request.errors) {
        save.reset();
        setClientErrors(request.errors);
        return;
      }
      changes.push({ method: "MANUAL_QR_TRANSFER", version: basis.qr.version, body: request.body });
    }
    setClientErrors(null);
    save.mutate(changes, {
      onSuccess: (saved) => {
        remember(saved);
        const qrSaved = saved.find((s) => s.method === "MANUAL_QR_TRANSFER");
        if (qrSaved) setDraft(qrDraftOf(qrSaved));
        setNotice({ tone: "success", text: "Đã lưu cấu hình thanh toán." });
      },
      onError: (error) => {
        if (error instanceof PartlySaved) remember(error.saved);
      },
    });
  }

  const partial = draft.prepaymentRequirement === "PARTIAL_PREPAYMENT_REQUIRED";
  const savedBank = basis.qr.qrReceiver?.bankCode;
  const bankOptions = savedBank && !banks.some((b) => b.code === savedBank) ? [...banks, { code: savedBank, name: savedBank }] : banks;

  return (
    <form ref={formRef} noValidate onSubmit={submit} className="grid max-w-form gap-4">
      <BranchSectionHeader branchId={branchId} />

      {canEdit ? null : (
        <p className="rounded-md bg-sunken px-3 py-2.5 text-label text-ink-muted">
          Bạn chỉ xem được cấu hình này. Cần quyền quản lý cấu hình thanh toán để sửa.
        </p>
      )}
      {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}
      <SaveAlert
        code={code}
        failed={save.isError}
        partlySaved={partlySaved}
        invalid={badCount > 0}
        refused={refused !== null}
        onReload={() => {
          save.reset();
          onReload();
        }}
      />

      {/* Read-only without PAYMENT_CONFIG_MANAGE: the fieldset disables every control at once. */}
      <fieldset disabled={!canEdit} className="m-0 grid min-w-0 gap-4 border-0 p-0">
        <Card role="region" aria-labelledby={storeTitleId} className="gap-1 px-6 py-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 id={storeTitleId} className="text-title">
              Trả tại quầy
            </h2>
            <Switch checked={storeEnabled} onChange={(on) => (setNotice(null), setStoreEnabled(on))} titleId={storeTitleId} />
          </div>
          <p className="text-label font-normal text-ink-muted">Khách trả tiền mặt hoặc thẻ khi lấy nước. Không cần trả trước.</p>
        </Card>

        <Card role="region" aria-labelledby={qrTitleId} className="gap-5 px-6 py-5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 id={qrTitleId} className="text-title">
              Chuyển khoản QR
            </h2>
            <Switch checked={draft.isEnabled} onChange={(on) => change({ isEnabled: on })} titleId={qrTitleId} />
          </div>

          <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0">
            <legend className="pb-2 text-label font-semibold">Yêu cầu trả trước</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {prepaymentOptions.map((option) => (
                <label
                  key={option.value}
                  className="flex cursor-pointer items-start gap-2.5 rounded-md border border-line p-3 text-body font-medium has-checked:border-matcha-700 has-checked:bg-matcha-50"
                >
                  <input
                    type="radio"
                    name="prepaymentRequirement"
                    value={option.value}
                    className="mt-0.5 size-[18px] shrink-0 accent-matcha-700"
                    checked={draft.prepaymentRequirement === option.value}
                    onChange={() => change({ prepaymentRequirement: option.value })}
                  />
                  <span className="grid">
                    {option.label}
                    <span className="text-caption font-normal text-ink-muted">{option.hint}</span>
                  </span>
                </label>
              ))}
            </div>
            {errors.prepaymentRequirement ? <p className="text-caption text-danger">{errors.prepaymentRequirement}</p> : null}
          </fieldset>

          <Field.Group columns={3}>
            {partial ? (
              <>
                <Field.Root>
                  <Field.Label>Kiểu cọc</Field.Label>
                  <Field.Select
                    name="deposit.type"
                    value={draft.depositType}
                    onChange={(e) => change({ depositType: e.target.value as QrDraft["depositType"], depositValue: "" })}
                  >
                    <option value="PERCENTAGE">Phần trăm tổng đơn</option>
                    <option value="FIXED">Số tiền cố định</option>
                  </Field.Select>
                </Field.Root>
                <Field.Root>
                  <Field.Label>Mức cọc</Field.Label>
                  <Field.Control>
                    <Field.Input
                      name="deposit.value"
                      inputMode={draft.depositType === "PERCENTAGE" ? "decimal" : "numeric"}
                      autoComplete="off"
                      className="w-32 tabular-nums"
                      aria-invalid={errors.depositValue ? true : undefined}
                      value={draft.depositValue}
                      onChange={(e) => change({ depositValue: e.target.value })}
                    />
                    <span className="text-label font-normal text-ink-muted">{draft.depositType === "PERCENTAGE" ? "%" : "₫"}</span>
                  </Field.Control>
                  <Field.Hint>{draft.depositType === "PERCENTAGE" ? "Từ 0,01 đến 100%." : "Từ 1 ₫ trở lên."}</Field.Hint>
                  {errors.depositValue ? <Field.Error>{errors.depositValue}</Field.Error> : null}
                </Field.Root>
              </>
            ) : null}
            <Minutes
              name="dueMinutes"
              label="Hạn trả trước"
              unit="phút sau khi đặt"
              hint="Quá hạn chưa đủ, đơn vào “Cần xem lại”."
              draft={draft}
              errors={errors}
              onChange={change}
            />
            <Minutes
              name="transactionTtlMinutes"
              label="Mã QR dùng được"
              unit="phút"
              hint="Hết hạn, khách tạo mã mới."
              draft={draft}
              errors={errors}
              onChange={change}
            />
            <Minutes
              name="reviewGraceMinutes"
              label="Thời gian xem lại"
              unit="phút"
              hint="Hết giờ mà không giữ, đơn tự huỷ."
              draft={draft}
              errors={errors}
              onChange={change}
            />
          </Field.Group>

          <section aria-labelledby={receiverTitleId} className="grid gap-3 border-t border-line pt-4">
            <h3 id={receiverTitleId} className="text-label font-semibold">
              Tài khoản nhận tiền
            </h3>
            <Field.Group columns={3}>
              <Field.Root>
                <Field.Label>Ngân hàng</Field.Label>
                <Field.Select
                  name="qrReceiver.bankCode"
                  aria-invalid={errors.bankCode ? true : undefined}
                  value={draft.bankCode}
                  onChange={(e) => change({ bankCode: e.target.value })}
                >
                  <option value="">Chọn ngân hàng</option>
                  {bankOptions.map((bank) => (
                    <option key={bank.code} value={bank.code}>
                      {bank.name === bank.code ? bank.code : `${bank.name} (${bank.code})`}
                    </option>
                  ))}
                </Field.Select>
                {errors.bankCode ? <Field.Error>{errors.bankCode}</Field.Error> : null}
              </Field.Root>
              <Field.Root>
                <Field.Label>Số tài khoản</Field.Label>
                <Field.Input
                  name="qrReceiver.accountNo"
                  inputMode="numeric"
                  autoComplete="off"
                  spellCheck={false}
                  translate="no"
                  className="tabular-nums"
                  aria-invalid={errors.accountNo ? true : undefined}
                  value={draft.accountNo}
                  onChange={(e) => change({ accountNo: e.target.value })}
                />
                <Field.Hint>Khách thấy số này trên màn QR.</Field.Hint>
                {errors.accountNo ? <Field.Error>{errors.accountNo}</Field.Error> : null}
              </Field.Root>
              <Field.Root>
                <Field.Label>Tên chủ tài khoản</Field.Label>
                <Field.Input
                  name="qrReceiver.accountName"
                  autoComplete="off"
                  spellCheck={false}
                  translate="no"
                  className="uppercase"
                  aria-invalid={errors.accountName ? true : undefined}
                  value={draft.accountName}
                  onChange={(e) => change({ accountName: e.target.value })}
                />
                <Field.Hint>Đúng như ngân hàng in, không dấu.</Field.Hint>
                {errors.accountName ? <Field.Error>{errors.accountName}</Field.Error> : null}
              </Field.Root>
            </Field.Group>
          </section>

          {canEdit ? (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
              <p className="mr-auto max-w-prose text-caption text-ink-muted">
                Áp dụng cho đơn đặt sau khi lưu. Đơn đã đặt giữ cấu hình cũ. Lưu cần xác thực lại và được ghi nhật ký.
              </p>
              <Button type="button" variant="ghost" disabled={!storeDirty && !qrDirty} onClick={undo}>
                Bỏ thay đổi
              </Button>
              <Button type="submit" busy={save.isPending}>
                Lưu cấu hình
              </Button>
            </div>
          ) : null}
        </Card>
      </fieldset>
    </form>
  );
}

/** On/off of one method; named by its card title plus the visible state ("Trả tại quầy Đang bật"). */
function Switch({ checked, onChange, titleId }: { checked: boolean; onChange: (on: boolean) => void; titleId: string }) {
  const stateId = useId();
  return (
    <label className="ml-auto flex min-h-11 cursor-pointer items-center gap-2.5 text-body font-medium">
      <input
        type="checkbox"
        aria-labelledby={`${titleId} ${stateId}`}
        className="size-5 shrink-0 accent-matcha-700"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span id={stateId}>{checked ? "Đang bật" : "Đang tắt"}</span>
    </label>
  );
}

type MinuteField = "dueMinutes" | "transactionTtlMinutes" | "reviewGraceMinutes";

function Minutes({ name, label, unit, hint, draft, errors, onChange }: {
  name: MinuteField;
  label: string;
  unit: string;
  hint: string;
  draft: QrDraft;
  errors: QrErrors;
  onChange: (next: Partial<QrDraft>) => void;
}) {
  return (
    <Field.Root>
      <Field.Label>{label}</Field.Label>
      <Field.Control>
        <Field.Input
          name={name}
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          autoComplete="off"
          className="w-24 tabular-nums"
          aria-invalid={errors[name] ? true : undefined}
          value={draft[name]}
          onChange={(e) => onChange({ [name]: e.target.value })}
        />
        <span className="text-label font-normal text-ink-muted">{unit}</span>
      </Field.Control>
      <Field.Hint>{hint}</Field.Hint>
      {errors[name] ? <Field.Error>{errors[name]}</Field.Error> : null}
    </Field.Root>
  );
}

interface SaveAlertProps {
  code: string | undefined;
  failed: boolean;
  partlySaved: boolean;
  invalid: boolean;
  /** The save was refused with 422: its marks are the whole reason, even once they are all fixed. */
  refused: boolean;
  onReload: () => void;
}

/** Why the last save did not (fully) go through, by Problem `code`. */
function SaveAlert({ code, failed, partlySaved, invalid, refused, onReload }: SaveAlertProps): ReactNode {
  const prefix = partlySaved ? "Đã lưu Trả tại quầy, nhưng Chuyển khoản QR chưa lưu. " : "";
  if (invalid) return <FormAlert tone="danger">{prefix}Có ô chưa hợp lệ, được đánh dấu bên dưới. Bạn sửa lại trước khi lưu nhé.</FormAlert>;
  if (!failed) return null;
  if (refused) return partlySaved ? <FormAlert tone="warning">{prefix}Bấm Lưu cấu hình để lưu phần còn lại.</FormAlert> : null;
  if (code === "VERSION_CONFLICT") {
    return (
      <div className="grid justify-items-start gap-2">
        <FormAlert tone="warning">
          {prefix}Cấu hình thanh toán vừa được người khác lưu. Thay đổi của bạn chưa được lưu. Tải lại để xem bản mới rồi sửa tiếp.
        </FormAlert>
        <Button type="button" variant="outline" density="compact" onClick={onReload}>
          Tải lại
        </Button>
      </div>
    );
  }
  if (code === "STEP_UP_REQUIRED") {
    // The step-up dialog was closed without a code: the edits are still here.
    return <FormAlert tone="warning">{prefix}Cần xác thực lại để lưu cấu hình thanh toán. Thay đổi của bạn vẫn còn, bấm Lưu cấu hình để thử lại.</FormAlert>;
  }
  if (code === "BRANCH_INVALID_TRANSITION") {
    return <FormAlert tone="danger">{prefix}Chi nhánh đã đóng nên không sửa được cấu hình thanh toán nữa.</FormAlert>;
  }
  return <FormAlert tone="danger">{prefix}Chưa lưu được. Bạn thử lại sau ít phút nhé.</FormAlert>;
}
