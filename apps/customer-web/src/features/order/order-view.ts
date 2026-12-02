import { ApiError, type CustomerComponents } from "@hayi/api-client";
import { formatBranchTime } from "@hayi/domain-utils";
import type { StatusBadgeTone } from "@hayi/ui";
import type { CheckoutIssue, CheckoutPreview } from "../checkout/checkout-view";

type Schemas = CustomerComponents["schemas"];
export type OrderDetail = Schemas["OrderDetail"];
export type OrderStatus = Schemas["OrderStatus"];
export type OrderPlaced = Schemas["OrderPlaced"];

/** What a refused Create Order means for the customer (D3h screen 5b, API 03 §3). */
export type PlaceError =
  /** The slot filled up between pricing and claiming it: choose another time. */
  | { kind: "SLOT_FULL" }
  /** The cart changed since the preview (another tab/device): look at the order again. */
  | { kind: "CART_CHANGED" }
  /** Prices changed: the new preview comes in the error; agree again. */
  | { kind: "PRICING_ACK_REQUIRED"; pricing: CheckoutPreview }
  /** Something blocks the order now (sold out, slot full or past cutoff …). */
  | { kind: "CHECKOUT_BLOCKED"; issues: CheckoutIssue[]; pricing: CheckoutPreview | null }
  /** The service did not answer (or a twin request is still running): try again with the same key. */
  | { kind: "RETRY" }
  | { kind: "OTHER"; code: string };

export function placeError(error: unknown): PlaceError {
  if (!(error instanceof ApiError)) return { kind: "RETRY" };
  const pricing = (error.problem.pricing ?? null) as CheckoutPreview | null;
  switch (error.code) {
    case "SLOT_FULL":
      return { kind: "SLOT_FULL" };
    case "CART_CHANGED":
      return { kind: "CART_CHANGED" };
    case "PRICING_ACK_REQUIRED":
      return pricing ? { kind: "PRICING_ACK_REQUIRED", pricing } : { kind: "CART_CHANGED" };
    case "CHECKOUT_BLOCKED":
      return { kind: "CHECKOUT_BLOCKED", issues: Array.isArray(error.problem.issues) ? (error.problem.issues as CheckoutIssue[]) : [], pricing };
    case "IDEMPOTENCY_IN_PROGRESS":
      return { kind: "RETRY" };
    default:
      return error.status >= 500 ? { kind: "RETRY" } : { kind: "OTHER", code: error.code };
  }
}

const statuses: Record<OrderStatus, { label: string; tone: StatusBadgeTone }> = {
  PENDING: { label: "Chờ tiệm xác nhận", tone: "warning" },
  CONFIRMED: { label: "Đã xác nhận", tone: "info" },
  PREPARING: { label: "Đang pha", tone: "info" },
  READY: { label: "Sẵn sàng lấy", tone: "success" },
  DELIVERING: { label: "Đang giao", tone: "info" },
  COMPLETED: { label: "Đã nhận nước", tone: "neutral" },
  CANCELLED: { label: "Đã huỷ", tone: "neutral" },
};

export const statusText = (status: OrderStatus) => statuses[status];

/** The pickup progress (D3h screen 7b), in order. */
const STEPS: { status: OrderStatus; label: string }[] = [
  { status: "PENDING", label: "Đã đặt đơn" },
  { status: "CONFIRMED", label: "Tiệm đã xác nhận" },
  { status: "PREPARING", label: "Đang pha" },
  { status: "READY", label: "Sẵn sàng lấy" },
  { status: "COMPLETED", label: "Đã nhận nước" },
];

export interface OrderStep {
  label: string;
  state: "done" | "now" | "todo";
  /** When it happened (HH:mm, Branch time), from the timeline. */
  at: string | null;
}

/** Steps up to the current status are done; the next one is in progress (none after the last). */
export function orderSteps(status: OrderStatus, timeline: OrderDetail["timeline"]): OrderStep[] {
  const reached = STEPS.findIndex((s) => s.status === status);
  return STEPS.map((step, i) => {
    const entry = timeline.find((t) => t.status === step.status);
    const state = i <= reached ? "done" : i === reached + 1 ? "now" : "todo";
    return { label: step.label, state, at: state === "done" && entry ? formatBranchTime(entry.at) : null };
  });
}
