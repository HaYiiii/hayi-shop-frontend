import { describe, expect, it } from "vitest";
import {
  type PaymentMethodConfig,
  type QrDraft,
  basisPointsOf,
  payAtStoreRequest,
  percentOf,
  qrDraftOf,
  qrRequest,
  qrServerErrors,
  vndOf,
} from "./payment-config-form";

const qrDefault: PaymentMethodConfig = {
  method: "MANUAL_QR_TRANSFER",
  orderType: null,
  isEnabled: false,
  prepaymentRequirement: "FULL_PREPAYMENT_REQUIRED",
  deposit: null,
  dueMinutes: 15,
  reviewGraceMinutes: 60,
  transactionTtlMinutes: 30,
  qrReceiver: null,
  version: 0,
};

function draft(overrides: Partial<QrDraft> = {}): QrDraft {
  return {
    ...qrDraftOf(qrDefault),
    isEnabled: true,
    bankCode: "VCB",
    accountNo: "0123456789",
    accountName: "cong ty hayi",
    ...overrides,
  };
}

describe("percent ↔ basis points", () => {
  it.each([
    [5000, "50"],
    [1, "0,01"],
    [1250, "12,5"],
    [10_000, "100"],
  ])("%i bp reads as %s%%", (bp, percent) => {
    expect(percentOf(bp)).toBe(percent);
    expect(basisPointsOf(percent)).toBe(bp);
  });

  it("takes a decimal point too, and refuses more than 2 decimals or text", () => {
    expect(basisPointsOf("12.5")).toBe(1250);
    expect(basisPointsOf("0,005")).toBeNull();
    expect(basisPointsOf("năm mươi")).toBeNull();
    expect(basisPointsOf("")).toBeNull();
  });
});

describe("VND", () => {
  it("reads thousands separators", () => {
    expect(vndOf("20.000")).toBe(20_000);
    expect(vndOf("20 000")).toBe(20_000);
    expect(vndOf("20000")).toBe(20_000);
    expect(vndOf("20,5")).toBeNull();
  });
});

describe("QR transfer request", () => {
  it("reads the defaults (never saved) as a draft", () => {
    expect(qrDraftOf(qrDefault)).toEqual({
      isEnabled: false,
      prepaymentRequirement: "FULL_PREPAYMENT_REQUIRED",
      depositType: "PERCENTAGE",
      depositValue: "",
      dueMinutes: "15",
      transactionTtlMinutes: "30",
      reviewGraceMinutes: "60",
      bankCode: "",
      accountNo: "",
      accountName: "",
    });
  });

  it("sends a full prepayment with the receiver, upper-cased name, no deposit", () => {
    expect(qrRequest(draft()).body).toEqual({
      orderType: null,
      isEnabled: true,
      prepaymentRequirement: "FULL_PREPAYMENT_REQUIRED",
      deposit: null,
      dueMinutes: 15,
      transactionTtlMinutes: 30,
      reviewGraceMinutes: 60,
      qrReceiver: { bankCode: "VCB", accountNo: "0123456789", accountName: "CONG TY HAYI" },
    });
  });

  it("sends a percentage deposit in basis points and a fixed one in VND", () => {
    const partial = { prepaymentRequirement: "PARTIAL_PREPAYMENT_REQUIRED" } as const;
    expect(qrRequest(draft({ ...partial, depositValue: "50" })).body?.deposit).toEqual({ type: "PERCENTAGE", value: 5000 });
    expect(qrRequest(draft({ ...partial, depositType: "FIXED", depositValue: "20.000" })).body?.deposit).toEqual({ type: "FIXED", value: 20_000 });
  });

  it("drops a typed deposit when the requirement is not partial", () => {
    expect(qrRequest(draft({ depositValue: "50" })).body?.deposit).toBeNull();
  });

  it.each([
    ["PERCENTAGE", "0", "Nhập từ 0,01 đến 100%."],
    ["PERCENTAGE", "100,01", "Nhập từ 0,01 đến 100%."],
    ["PERCENTAGE", "", "Nhập từ 0,01 đến 100%."],
    ["FIXED", "0", "Nhập số tiền từ 1 ₫ trở lên."],
  ] as const)("refuses a %s deposit of %j", (depositType, depositValue, message) => {
    expect(qrRequest(draft({ prepaymentRequirement: "PARTIAL_PREPAYMENT_REQUIRED", depositType, depositValue })).errors).toEqual({
      depositValue: message,
    });
  });

  it("needs the receiver and all three deadlines once QR is offered", () => {
    expect(
      qrRequest(draft({ bankCode: "", accountNo: "", accountName: "", dueMinutes: "", reviewGraceMinutes: "0", transactionTtlMinutes: "1,5" })).errors,
    ).toEqual({
      bankCode: "Chọn ngân hàng nhận tiền.",
      accountNo: "Bật chuyển khoản QR cần tài khoản nhận tiền.",
      accountName: "Nhập tên chủ tài khoản.",
      dueMinutes: "Nhập số phút từ 1 trở lên.",
      reviewGraceMinutes: "Nhập số phút từ 1 trở lên.",
      transactionTtlMinutes: "Nhập số phút từ 1 trở lên.",
    });
  });

  it("saves an unoffered QR without receiver or deadlines", () => {
    expect(qrRequest(draft({ isEnabled: false, bankCode: "", accountNo: "", accountName: "", dueMinutes: "" })).body).toMatchObject({
      isEnabled: false,
      dueMinutes: null,
      qrReceiver: null,
    });
  });

  it("refuses a half-filled receiver even when QR is off", () => {
    expect(qrRequest(draft({ isEnabled: false, accountName: " " })).errors).toEqual({ accountName: "Nhập tên chủ tài khoản." });
  });
});

describe("pay at store request", () => {
  it("sends only the switch", () => {
    expect(payAtStoreRequest(false)).toEqual({ orderType: null, isEnabled: false, prepaymentRequirement: "NOT_REQUIRED" });
  });
});

describe("server errors (422 PAYMENT_CONFIG_INVALID)", () => {
  it("maps each errors[] field to its input, and counts the rest", () => {
    expect(
      qrServerErrors(
        [
          { field: "deposit.value", code: "OUT_OF_RANGE" },
          { field: "dueMinutes", code: "BELOW_ONE" },
          { field: "qrReceiver", code: "REQUIRED" },
          { field: "qrReceiver.accountName", code: "BLANK" },
          { field: "orderType", code: "NOT_SUPPORTED" },
        ],
        "FIXED",
      ),
    ).toEqual({
      fields: {
        depositValue: "Nhập số tiền từ 1 ₫ trở lên.",
        dueMinutes: "Nhập số phút từ 1 trở lên.",
        accountNo: "Bật chuyển khoản QR cần tài khoản nhận tiền.",
        accountName: "Nhập tên chủ tài khoản.",
      },
      rest: 1,
    });
  });
});
