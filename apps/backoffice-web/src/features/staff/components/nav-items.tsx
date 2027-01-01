import type { ReactNode } from "react";
import type { Scope } from "../../../lib/scope";

interface NavItemBase {
  id: string;
  label: string;
  /** Shown when the current scope grants this permission (01-security.md §7); `null`: every signed-in user. */
  permission: string | null;
  /** Only a store-wide grant counts, whatever Branch is chosen (Sổ chi, Decision BP2). */
  storeGrantOnly?: true;
  icon: ReactNode;
}

/** A screen of one Branch: its URL carries the Branch (SOURCE-STRUCTURE §3.1). */
export interface BranchNavItem extends NavItemBase {
  level: "branch";
  to:
    | "/branches/$branchId/orders"
    | "/branches/$branchId/preparation"
    | "/branches/$branchId/payments"
    | "/branches/$branchId/sold-out"
    | "/branches/$branchId/slots"
    | "/branches/$branchId/listings";
}

/** A screen outside any one Branch. */
export interface StoreNavItem extends NavItemBase {
  level: "store";
  to: "/notifications" | "/staff" | "/admin/branches" | "/admin/products" | "/admin/categories" | "/admin/options" | "/admin/collections" | "/promotions" | "/expenses";
}

export type NavItem = BranchNavItem | StoreNavItem;

export interface NavGroup {
  label: string;
  items: NavItem[];
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className="size-5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

/** Backoffice screens (D3b) and the permission each needs. */
export const navGroups: NavGroup[] = [
  {
    label: "Vận hành",
    items: [
      {
        id: "orders",
        level: "branch",
        to: "/branches/$branchId/orders",
        label: "Bảng đơn",
        permission: "ORDER_VIEW",
        icon: (
          <Icon>
            <rect x="3" y="3" width="6" height="14" rx="1.5" />
            <rect x="11" y="3" width="6" height="9" rx="1.5" />
          </Icon>
        ),
      },
      {
        id: "preparation",
        level: "branch",
        to: "/branches/$branchId/preparation",
        label: "Màn pha chế",
        permission: "ORDER_PREPARE",
        icon: (
          <Icon>
            <path d="M4 7h10v5a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V7Z" />
            <path d="M14 8.5h1.5a2 2 0 0 1 0 4H14" />
          </Icon>
        ),
      },
      {
        id: "payments",
        level: "branch",
        to: "/branches/$branchId/payments",
        label: "Duyệt thanh toán",
        // The queue is read with PAYMENT_VIEW (API 05 §3.1); verifying needs PAYMENT_VERIFY on top.
        permission: "PAYMENT_VIEW",
        icon: (
          <Icon>
            <rect x="2.5" y="5" width="15" height="10" rx="1.5" />
            <path d="M2.5 8.5h15" />
          </Icon>
        ),
      },
      {
        id: "sold-out",
        level: "branch",
        to: "/branches/$branchId/sold-out",
        label: "Hết hàng",
        permission: "SOLD_OUT_MANAGE",
        icon: (
          <Icon>
            <circle cx="10" cy="10" r="7" />
            <path d="m5.5 14.5 9-9" />
          </Icon>
        ),
      },
      {
        // D3m screen 49: the caller's own notifications, in any scope; no permission (API 15 §1).
        id: "notifications",
        level: "store",
        to: "/notifications",
        label: "Thông báo",
        permission: null,
        icon: (
          <Icon>
            <path d="M5 13.5V9a5 5 0 0 1 10 0v4.5l1.5 2h-13l1.5-2ZM8.5 17.5h3" />
          </Icon>
        ),
      },
    ],
  },
  {
    label: "Quản lý chi nhánh",
    items: [
      {
        id: "slots",
        level: "branch",
        to: "/branches/$branchId/slots",
        label: "Cấu hình khung giờ",
        permission: "FULFILLMENT_CONFIG_MANAGE",
        icon: (
          <Icon>
            <circle cx="10" cy="10" r="7" />
            <path d="M10 6v4l2.5 2" />
          </Icon>
        ),
      },
      {
        id: "listings",
        level: "branch",
        to: "/branches/$branchId/listings",
        label: "Món bán tại chi nhánh",
        // Writes need BRANCH_LISTING_MANAGE (AD1); the screen is a manager's (D3d screen 29).
        permission: "BRANCH_LISTING_MANAGE",
        icon: (
          <Icon>
            <path d="M4 5h12M4 10h12M4 15h7" />
            <path d="m13.5 14.5 1.5 1.5 3-3" />
          </Icon>
        ),
      },
      {
        id: "staff",
        level: "store",
        to: "/staff",
        label: "Nhân sự",
        permission: "STAFF_VIEW",
        icon: (
          <Icon>
            <circle cx="8" cy="7" r="3" />
            <path d="M2.5 16.5a5.5 5.5 0 0 1 11 0M13.5 4.5a3 3 0 0 1 0 5.5M15.5 12a5 5 0 0 1 2 4.5" />
          </Icon>
        ),
      },
    ],
  },
  {
    label: "Quản trị",
    items: [
      {
        id: "branches",
        level: "store",
        to: "/admin/branches",
        label: "Chi nhánh",
        // D3c: the Quản trị group shows only with BRANCH_MANAGE (API 01-security §7).
        permission: "BRANCH_MANAGE",
        icon: (
          <Icon>
            <path d="M3 8.5 10 3l7 5.5V17H3V8.5Z" />
            <path d="M8 17v-5h4v5" />
          </Icon>
        ),
      },
      {
        // D3d screens 20–21: flat links under Quản trị: Chi nhánh · Món · Danh mục.
        id: "products",
        level: "store",
        to: "/admin/products",
        label: "Món",
        permission: "CATALOG_VIEW",
        icon: (
          <Icon>
            <path d="M5 6h10l-1 11H6L5 6Z" />
            <path d="M4 6h12M8 3h4" />
          </Icon>
        ),
      },
      {
        id: "categories",
        level: "store",
        to: "/admin/categories",
        label: "Danh mục",
        permission: "CATALOG_VIEW",
        icon: (
          <Icon>
            <path d="M3 5h5M3 10h5M3 15h5" />
            <path d="M11 5h6M13 10h4M13 15h4M11 5v10" />
          </Icon>
        ),
      },
      {
        // D3d screen 27: after Danh mục.
        id: "options",
        level: "store",
        to: "/admin/options",
        label: "Tuỳ chọn",
        permission: "CATALOG_VIEW",
        icon: (
          <Icon>
            <path d="M4 6h12M4 14h12" />
            <circle cx="8" cy="6" r="2" />
            <circle cx="13" cy="14" r="2" />
          </Icon>
        ),
      },
      {
        // D3d screen 28: after Tuỳ chọn.
        id: "collections",
        level: "store",
        to: "/admin/collections",
        label: "Bộ sưu tập & tag",
        permission: "CATALOG_VIEW",
        icon: (
          <Icon>
            <path d="M3.5 5.5h7l6 6-5 5-6-6v-5Z" />
            <circle cx="7" cy="9" r="1" />
          </Icon>
        ),
      },
    ],
  },
  {
    // D3o screen 60: between Quản trị and Tài chính.
    label: "Bán hàng",
    items: [
      {
        id: "promotions",
        level: "store",
        to: "/promotions",
        label: "Khuyến mãi",
        permission: "PROMOTION_VIEW",
        icon: (
          <Icon>
            <path d="M3 8.5V4h4.5l9.5 9.5-4.5 4.5L3 8.5Z" />
            <circle cx="6.5" cy="7" r="1" />
          </Icon>
        ),
      },
    ],
  },
  {
    label: "Tài chính",
    items: [
      {
        id: "expenses",
        level: "store",
        to: "/expenses",
        label: "Sổ chi",
        permission: "EXPENSE_VIEW",
        storeGrantOnly: true,
        icon: (
          <Icon>
            <path d="M5 3h10v14H5z" />
            <path d="M8 7h4M8 10h4M8 13h2" />
          </Icon>
        ),
      },
    ],
  },
];

export const navItems: NavItem[] = navGroups.flatMap((g) => g.items);

/** Branch screens need a Branch in scope; every screen needs its permission there. */
export function canOpen(
  item: NavItem,
  scope: Scope,
  permissions: ReadonlySet<string>,
  storePermissions: readonly string[],
): boolean {
  if (item.storeGrantOnly) return item.permission !== null && storePermissions.includes(item.permission);
  return (item.level === "store" || scope.kind === "branch") && (item.permission === null || permissions.has(item.permission));
}
