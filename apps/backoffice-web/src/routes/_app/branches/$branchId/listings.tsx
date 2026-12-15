import { createFileRoute } from "@tanstack/react-router";
import type { ListingFilters } from "../../../../features/catalog/api/listings";
import { BranchListings } from "../../../../features/catalog/components/branch-listings";

/** D3d screen 29: the Branch is in the URL and follows the switcher (SOURCE-STRUCTURE §3.1, API 08 §2). */
export const Route = createFileRoute("/_app/branches/$branchId/listings")({
  // Every key is set (undefined when invalid): the router keeps raw values for keys left out (FE #140).
  validateSearch: (search: Record<string, unknown>): ListingFilters => {
    const page = Number(search.page);
    return {
      q: typeof search.q === "string" && search.q.trim() ? search.q.trim().slice(0, 100) : undefined,
      page: Number.isInteger(page) && page > 0 ? page : undefined,
    };
  },
  component: ListingsRoute,
});

function ListingsRoute() {
  const { branchId } = Route.useParams();
  const filters = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <BranchListings
      // Another Branch from the switcher starts with nothing expanded and no message.
      key={branchId}
      branchId={branchId}
      filters={filters}
      onFiltersChange={(next) =>
        void navigate({
          search: Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as ListingFilters,
          replace: true,
        })
      }
    />
  );
}
