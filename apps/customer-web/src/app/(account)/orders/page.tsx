import type { Metadata } from "next";
import type { OrderFilter } from "../../../features/order/api/orders";
import { OrdersScreen } from "../../../features/order/components/orders-screen";
import { TabBar } from "../../../features/shell/tab-bar";

export const metadata: Metadata = { title: "Đơn của tôi · HaYi Shop" };

const FILTERS: OrderFilter[] = ["all", "active", "cancelled"];

/** D3h screen 9b: the signed-in Customer's orders; `?filter=active|cancelled` (FE #94). */
export default async function OrdersPage({ searchParams }: { searchParams?: Promise<{ filter?: string | string[] }> }) {
  const query = await searchParams;
  const filter = FILTERS.find((f) => f === query?.filter) ?? "all";
  return (
    <>
      <OrdersScreen filter={filter} />
      <TabBar current="orders" menuHref="/" />
    </>
  );
}
