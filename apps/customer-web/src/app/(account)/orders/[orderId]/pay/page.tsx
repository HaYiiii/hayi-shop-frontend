import type { Metadata } from "next";
import { PayQrScreen } from "../../../../../features/payment/components/pay-qr-screen";
import { PublicApiProvider } from "../../../../../lib/public-query";

export const metadata: Metadata = { title: "Thanh toán QR · HaYi Shop" };

/** D3j screens 6b / 6d: the QR of a signed-in Customer's order (API 05 §2). */
export default async function PayPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  return (
    <PublicApiProvider>
      <PayQrScreen orderId={orderId} />
    </PublicApiProvider>
  );
}
