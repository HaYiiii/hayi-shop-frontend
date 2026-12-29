import type { BackofficeComponents } from "@hayi/api-client";
import { queryOptions } from "@tanstack/react-query";
import { type BackofficeClient, unwrap } from "../../../lib/api";

type Schemas = BackofficeComponents["schemas"];
export type SoldOutWorkspace = Schemas["SoldOutWorkspace"];
export type SoldOutProduct = Schemas["SoldOutWorkspaceProduct"];
export type SoldOutVariant = Schemas["SoldOutWorkspaceVariant"];
export type SoldOutOptionItem = Schemas["SoldOutWorkspaceOptionItem"];
export type SoldOutAffectedProduct = Schemas["SoldOutAffectedProduct"];
export type SoldOutTargetType = Schemas["SoldOutTargetType"];
export type SoldOutTarget = Schemas["SoldOutTarget"];
export type SoldOutActionInput = Schemas["SoldOutActionInput"];
export type SoldOutAction = SoldOutActionInput["action"];
export type SoldOutActionResult = Schemas["SoldOutActionResult"];

/** Under its own root: the Branch stream reloads it on `soldout.changed` only (`useBranchEvents`). */
export const soldOutKeys = {
  all: (branchId: string) => ["sold-out", branchId] as const,
  workspace: (branchId: string) => [...soldOutKeys.all(branchId), "workspace"] as const,
};

/** `POST /branches/{branchId}/sold-out/actions` (API 08 §3, BE #215): no `If-Match`, sending it twice gives the same state. */
export function applySoldOutAction(api: BackofficeClient, branchId: string, body: SoldOutActionInput) {
  return unwrap(api.POST("/branches/{branchId}/sold-out/actions", { params: { path: { branchId } }, body }));
}

/** `GET /branches/{branchId}/sold-out` (API 08 §3, BE #216): what is off sale at the Branch, at each level. */
export function soldOutQuery(api: BackofficeClient, branchId: string, refetchInterval: number) {
  return queryOptions({
    queryKey: soldOutKeys.workspace(branchId),
    queryFn: () => unwrap(api.GET("/branches/{branchId}/sold-out", { params: { path: { branchId } } })),
    refetchInterval,
  });
}
