import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useWorkspace } from "../../../lib/workspace";

/** Only store-wide permissions count, whatever scope is chosen (Decision BP2). UX only; the API enforces. */
export function ExpenseGuard({ children }: { children: ReactNode }) {
  const { me } = useWorkspace();
  if (me.storePermissions.includes("EXPENSE_VIEW")) return children;
  return (
    <div role="status" className="grid min-h-[480px] flex-1 place-content-center gap-2 rounded-lg border border-dashed border-line-strong bg-paper p-6 text-center">
      <h1 className="font-display text-heading-md">Bạn không có quyền xem Sổ chi</h1>
      <p className="text-body text-ink-muted">Chỉ Owner hoặc Admin cấp toàn quán xem được.</p>
      <Link to="/" className="justify-self-center text-body font-medium text-matcha-700 underline">
        Về trang chính
      </Link>
    </div>
  );
}
