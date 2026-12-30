/** A `payment.changed` for p-1 (API 15 §4). */
export const paymentChanged = (version: number) => ({
  orderId: "o-1",
  paymentId: "p-1",
  settlementStatus: "PAID",
  workflowState: "NONE",
  version,
});
