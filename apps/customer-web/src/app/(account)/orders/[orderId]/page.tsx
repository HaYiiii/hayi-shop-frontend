import type { Metadata } from "next";
import { OrderScreen } from "../../../../features/order/components/order-screen";

export const metadata: Metadata = { title: "Đơn hàng · HaYi Shop" };

/** D3h screen 7b: one of the signed-in Customer's orders (`?placed=1` right after checkout). */
export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ orderId: string }>;
  searchParams?: Promise<{ placed?: string | string[] }>;
}) {
  const [{ orderId }, query] = await Promise.all([params, searchParams]);
  return <OrderScreen orderId={orderId} placed={query?.placed === "1"} />;
}
