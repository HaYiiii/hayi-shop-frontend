import { createFileRoute } from "@tanstack/react-router";
import type { SoldOutTargetType } from "../../../../features/catalog/api/sold-out";
import { SoldOutScreen } from "../../../../features/catalog/components/sold-out-workspace";
import { isSoldOutLevel } from "../../../../features/catalog/sold-out";

interface SoldOutSearch {
  level?: SoldOutTargetType | undefined;
}

/** The sold-out workspace (D3l screens 44, 47); the level filter lives in the URL, left out by default. */
export const Route = createFileRoute("/_app/branches/$branchId/sold-out")({
  // Every key is set, `undefined` when invalid: the router merges the raw search under this (see payments/index).
  validateSearch: (search: Record<string, unknown>): SoldOutSearch => ({ level: isSoldOutLevel(search.level) ? search.level : undefined }),
  component: SoldOutRoute,
});

function SoldOutRoute() {
  const { branchId } = Route.useParams();
  const { level } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <SoldOutScreen
      key={branchId}
      branchId={branchId}
      level={level}
      onLevelChange={(next) => void navigate({ search: next ? { level: next } : {}, replace: true })}
    />
  );
}
