import { describe, expect, it } from "vitest";
import { type BranchDirectory, type Me, initialScope, permissionsIn, scopeLabel, scopeOptions } from "./scope";

const owner: Me = {
  userId: "u-owner",
  email: "owner@hayi.vn", displayName: null, mfaEnrolled: true, storeRoles: ["OWNER"],
  storePermissions: ["ORDER_VIEW", "STAFF_VIEW", "AUDIT_VIEW"],
  branches: [],
};

const manager: Me = {
  userId: "u-manager",
  email: null, displayName: "Trần Minh", mfaEnrolled: false, storeRoles: [],
  storePermissions: [],
  branches: [
    { branchId: "b-q1", roles: ["MANAGER"], permissions: ["ORDER_VIEW", "STAFF_VIEW"] },
    { branchId: "b-q3", roles: ["BARISTA"], permissions: ["ORDER_PREPARE"] },
  ],
};

describe("workspace scope (Staff Operations §16.2, Decision M4)", () => {
  it("offers the whole store to STORE roles, then their branches", () => {
    const withBranch = { ...owner, branches: [{ branchId: "b-q1", roles: ["MANAGER"], permissions: ["ORDER_VIEW"] }] };
    expect(scopeOptions(withBranch)).toEqual([{ kind: "store" }, { kind: "branch", branchId: "b-q1" }]);
  });

  it("offers a Manager only the assigned branches", () => {
    expect(scopeOptions(manager)).toEqual([
      { kind: "branch", branchId: "b-q1" },
      { kind: "branch", branchId: "b-q3" },
    ]);
  });

  it("uses store permissions in the store scope and the branch's merged permissions in a branch", () => {
    expect([...permissionsIn(owner, { kind: "store" })]).toEqual(owner.storePermissions);
    expect([...permissionsIn(manager, { kind: "branch", branchId: "b-q3" })]).toEqual(["ORDER_PREPARE"]);
  });

  it("grants nothing for a branch the user is not assigned to", () => {
    expect(permissionsIn(manager, { kind: "branch", branchId: "b-other" }).size).toBe(0);
  });

  it("applies STORE permissions at a branch the STORE role is not listed for", () => {
    expect([...permissionsIn(owner, { kind: "branch", branchId: "b-any" })]).toEqual(owner.storePermissions);
  });

  it("starts in the last-used branch only while it is still an option (a preference, not a grant)", () => {
    expect(initialScope(manager, "b-q3")).toEqual({ kind: "branch", branchId: "b-q3" });
    expect(initialScope(manager, "b-gone")).toEqual({ kind: "branch", branchId: "b-q1" });
    expect(initialScope(owner, null)).toEqual({ kind: "store" });
  });

  describe("a STORE role picks any Branch of GET /branches (§16.2, #187)", () => {
    const all: BranchDirectory = new Map([
      ["b-q1", { name: "Quận 1 · Lê Lợi", status: null }],
      ["b-q7", { name: "Quận 7", status: { label: "Tạm ngưng", tone: "warning" } }],
    ]);

    it("lists the whole store, then every Branch, assigned ones first", () => {
      expect(scopeOptions(owner, all)).toEqual([{ kind: "store" }, { kind: "branch", branchId: "b-q1" }, { kind: "branch", branchId: "b-q7" }]);
      const withQ7 = { ...owner, branches: [{ branchId: "b-q7", roles: ["MANAGER"], permissions: ["ORDER_VIEW"] }] };
      expect(scopeOptions(withQ7, all)).toEqual([{ kind: "store" }, { kind: "branch", branchId: "b-q7" }, { kind: "branch", branchId: "b-q1" }]);
    });

    it("lists only the store scope until the directory has loaded", () => {
      expect(scopeOptions(owner, "loading")).toEqual([{ kind: "store" }]);
      expect(scopeOptions(owner, "failed")).toEqual([{ kind: "store" }]);
    });

    it("a Manager still gets only assigned Branches", () => {
      expect(scopeOptions(manager, all).map((s) => (s.kind === "branch" ? s.branchId : s.kind))).toEqual(["b-q1", "b-q3"]);
    });

    it("keeps the remembered Branch: while loading (STORE permissions apply anywhere), then while it is listed", () => {
      expect(initialScope(owner, "b-q7", "loading")).toEqual({ kind: "branch", branchId: "b-q7" });
      expect(initialScope(owner, "b-q7", "failed")).toEqual({ kind: "branch", branchId: "b-q7" });
      expect(initialScope(owner, "b-q7", all)).toEqual({ kind: "branch", branchId: "b-q7" });
      expect(initialScope(owner, "b-gone", all)).toEqual({ kind: "store" });
    });

    it("a Manager's remembered Branch is never kept on trust", () => {
      expect(initialScope(manager, "b-gone", "loading")).toEqual({ kind: "branch", branchId: "b-q1" });
    });
  });

  it("has no scope when the user has no role anywhere", () => {
    expect(initialScope({ ...manager, branches: [] }, null)).toBeNull();
  });
});

describe("scopeLabel — what the header calls the scope (GET /branches names, API 09 §1.1)", () => {
  const directory: BranchDirectory = new Map([["b-q1", { name: "Quận 1 · Lê Lợi", status: null }]]);

  it("names a Branch by its name and the store-wide scope as such", () => {
    expect(scopeLabel({ kind: "branch", branchId: "b-q1" }, directory)).toBe("Quận 1 · Lê Lợi");
    expect(scopeLabel({ kind: "store" }, directory)).toBe("Toàn hệ thống");
  });

  it("never shows an id for a Branch the list does not have (e.g. an id typed in the URL)", () => {
    expect(scopeLabel({ kind: "branch", branchId: "b-other" }, directory)).toBe("Chi nhánh không xác định");
  });

  it("says the name is loading, or could not be loaded, rather than guessing one", () => {
    expect(scopeLabel({ kind: "branch", branchId: "b-q1" }, "loading")).toBe("Đang tải…");
    expect(scopeLabel({ kind: "branch", branchId: "b-q1" }, "failed")).toBe("Chưa tải được tên chi nhánh");
  });
});
