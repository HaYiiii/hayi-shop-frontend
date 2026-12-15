import { StatusBadge } from "@hayi/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useApi } from "../../../lib/api";
import { useWorkspace } from "../../../lib/workspace";
import { branchesQuery } from "../api/branches";
import { statusLabel, statusTone } from "../branch-status";
import { tabClass } from "./branch-detail";

/**
 * The Branch's name, status and section tabs above a Branch setup screen that lives under `/branches/$branchId`
 * (D3j screen 36, as D3c screens 16–17). Each tab shows only when the user can open it: Thông tin / Giờ mở cửa need
 * BRANCH_MANAGE, pickup slots FULFILLMENT_CONFIG_MANAGE. The name comes from the list the shell already loaded.
 */
export function BranchSectionHeader({ branchId }: { branchId: string }) {
  const api = useApi();
  const { permissions } = useWorkspace();
  const { data: branches } = useQuery(branchesQuery(api));
  const branch = branches?.find((b) => b.branchId === branchId);
  const manage = permissions.has("BRANCH_MANAGE");
  const name = branch?.name ?? "Chi nhánh";

  return (
    <div className="grid gap-3">
      <nav aria-label="Vị trí" className="text-label font-normal text-ink-muted">
        {manage ? <Link to="/admin/branches">Chi nhánh</Link> : "Chi nhánh"} / {name}
      </nav>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-heading-lg text-balance">{name}</h1>
        {branch ? (
          <StatusBadge tone={statusTone[branch.status]} dot>
            {statusLabel[branch.status]}
          </StatusBadge>
        ) : null}
      </div>
      <nav aria-label="Phần chi nhánh" className="flex gap-1 border-b border-line">
        {manage ? (
          <>
            <Link to="/admin/branches/$id" params={{ id: branchId }} activeOptions={{ exact: true }} className={tabClass}>
              Thông tin
            </Link>
            <Link to="/admin/branches/$id/hours" params={{ id: branchId }} className={tabClass}>
              Giờ mở cửa
            </Link>
          </>
        ) : null}
        {permissions.has("FULFILLMENT_CONFIG_MANAGE") ? (
          <Link to="/branches/$branchId/slots" params={{ branchId }} className={tabClass}>
            Khung giờ nhận đơn
          </Link>
        ) : null}
        <Link to="/branches/$branchId/payment-methods" params={{ branchId }} className={tabClass}>
          Thanh toán
        </Link>
      </nav>
    </div>
  );
}
