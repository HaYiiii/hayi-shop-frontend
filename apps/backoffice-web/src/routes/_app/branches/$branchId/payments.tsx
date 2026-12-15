import { Outlet, createFileRoute } from "@tanstack/react-router";

/** Payment Review (D3j screens 33–34): the queue and one Payment. */
export const Route = createFileRoute("/_app/branches/$branchId/payments")({ component: Outlet });
