import { ApiError } from "@hayi/api-client";
import { describe, expect, it } from "vitest";
import { exampleCode, readCodes, readGenerate, takenCodes } from "./coupons";

const problem = (status: number, code: string, errors: { field: string; code: string }[] = []) =>
  new ApiError({ type: "about:blank", title: code, status, code, errors });

describe("readCodes", () => {
  it("takes one code per line, in upper case, skipping blank lines", () => {
    expect(readCodes(" banmoi2 \n\nhayi10\n")).toEqual({ codes: ["BANMOI2", "HAYI10"] });
  });

  it("asks for at least one code", () => {
    expect(readCodes(" \n ")).toEqual({ codes: [], error: "Nhập ít nhất một mã." });
  });

  it("checks each code's characters and length, as the server does", () => {
    expect(readCodes("OK10\nAB\nGIẢM10").error).toBe(
      "Mã AB, GIẢM10 không hợp lệ: 3–64 ký tự, chỉ chữ không dấu, số, gạch ngang hoặc gạch dưới.",
    );
  });

  it("refuses the same code twice, case ignored", () => {
    expect(readCodes("HAYI10\nhayi10").error).toBe("Mã HAYI10 nhập hai lần. Bỏ bớt một dòng.");
  });

  it("takes at most 500 codes at once", () => {
    const many = Array.from({ length: 501 }, (_, i) => `CODE${i}`).join("\n");
    expect(readCodes(many).error).toBe("Mỗi lần thêm tối đa 500 mã (đang có 501).");
  });
});

describe("takenCodes", () => {
  it("names the codes the server says are taken", () => {
    const error = problem(409, "COUPON_CODE_TAKEN", [{ field: "codes[1]", code: "TAKEN" }]);
    expect(takenCodes(error, ["BANMOI2", "HAYI10"])).toEqual(["HAYI10"]);
  });

  it("is empty for any other error", () => {
    expect(takenCodes(problem(409, "CONCURRENT_MODIFICATION"), ["A1B"])).toEqual([]);
    expect(takenCodes(new Error("offline"), ["A1B"])).toEqual([]);
  });
});

describe("readGenerate", () => {
  it("reads count, prefix and length", () => {
    expect(readGenerate({ count: "500", prefix: "hy", length: "8" })).toEqual({
      body: { count: 500, prefix: "HY", length: 8 },
      errors: {},
    });
  });

  it("checks each field against the server's limits", () => {
    expect(readGenerate({ count: "0", prefix: "HY-", length: "20" }).errors).toEqual({
      count: "Nhập số từ 1 đến 5.000.",
      prefix: "Tối đa 16 ký tự, chỉ chữ không dấu và số.",
      length: "Nhập số từ 6 đến 16.",
    });
    expect(readGenerate({ count: "", prefix: "", length: "" }).errors).toEqual({
      count: "Nhập số từ 1 đến 5.000.",
      length: "Nhập số từ 6 đến 16.",
    });
  });

  it("takes an empty prefix", () => {
    expect(readGenerate({ count: "10", prefix: "", length: "6" }).body).toEqual({ count: 10, prefix: "", length: 6 });
  });
});

describe("exampleCode", () => {
  it("shows the prefix and as many random-looking characters as asked", () => {
    expect(exampleCode("hy", 8)).toBe("HY7K2M9QXA");
    expect(exampleCode("", 6)).toBe("7K2M9Q");
  });
});
