/** EventSource a test drives: open, emit (same shape as the one in live-updates.test.tsx). */
export class FakeSource {
  static last: FakeSource | undefined;
  readyState = 0;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private listeners = new Map<string, ((e: MessageEvent) => void)[]>();
  constructor(readonly url: string) {
    FakeSource.last = this;
  }
  addEventListener(type: string, fn: (e: MessageEvent) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  close() {
    this.readyState = 2;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  emit(type: string, id: string, data: unknown) {
    for (const fn of this.listeners.get(type) ?? []) fn(new MessageEvent(type, { data: JSON.stringify(data), lastEventId: id }));
  }
}

/** A `payment.changed` for p-1 (API 15 §4). */
export const paymentChanged = (version: number) => ({
  orderId: "o-1",
  paymentId: "p-1",
  settlementStatus: "PAID",
  workflowState: "NONE",
  version,
});
