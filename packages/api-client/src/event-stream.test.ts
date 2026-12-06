import { afterEach, describe, expect, it, vi } from "vitest";
import { type StreamEvent, type StreamStatus, openEventStream } from "./event-stream.js";

/** A controllable EventSource: tests open it, fail it and push events. */
class FakeSource {
  static all: FakeSource[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  private listeners = new Map<string, ((e: MessageEvent) => void)[]>();
  constructor(
    readonly url: string,
    readonly init?: EventSourceInit,
  ) {
    FakeSource.all.push(this);
  }
  addEventListener(type: string, fn: (e: MessageEvent) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  close() {
    this.closed = true;
    this.readyState = 2;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  fail(closeForGood = false) {
    this.readyState = closeForGood ? 2 : 0;
    this.onerror?.();
  }
  emit(type: string, id: string, data: unknown) {
    for (const fn of this.listeners.get(type) ?? []) fn(new MessageEvent(type, { data: JSON.stringify(data), lastEventId: id }));
  }
}

function start(overrides: { longGapMs?: number; retryMs?: number } = {}) {
  FakeSource.all = [];
  const events: StreamEvent[] = [];
  const statuses: StreamStatus[] = [];
  const onResync = vi.fn();
  const close = openEventStream({
    url: "/api/backoffice/v1/branches/b1/events",
    events: ["order.changed", "checklist.changed"],
    onEvent: (e) => events.push(e),
    onStatus: (s) => statuses.push(s),
    onResync,
    EventSourceImpl: FakeSource as unknown as typeof EventSource,
    ...overrides,
  });
  return { events, statuses, onResync, close, source: () => FakeSource.all.at(-1)! };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("openEventStream (API 15 §4)", () => {
  it("opens the stream with cookies and passes each event once", () => {
    const s = start();
    expect(s.source().url).toBe("/api/backoffice/v1/branches/b1/events");
    expect(s.source().init).toEqual({ withCredentials: true });
    s.source().open();
    s.source().emit("order.changed", "01A", { orderId: "o1", status: "READY", version: 7 });
    s.source().emit("order.changed", "01A", { orderId: "o1", status: "READY", version: 7 });
    s.source().emit("checklist.changed", "01B", { orderId: "o1", status: "DONE" });
    expect(s.events).toEqual([
      { type: "order.changed", id: "01A", data: { orderId: "o1", status: "READY", version: 7 } },
      { type: "checklist.changed", id: "01B", data: { orderId: "o1", status: "DONE" } },
    ]);
    expect(s.statuses).toEqual(["connecting", "live"]);
  });

  it("goes down while the browser retries and asks for a reload only after a long gap", () => {
    vi.useFakeTimers();
    const s = start({ longGapMs: 30_000 });
    s.source().open();
    s.source().fail();
    expect(s.statuses.at(-1)).toBe("down");
    vi.advanceTimersByTime(5_000);
    s.source().open();
    expect(s.onResync).not.toHaveBeenCalled();

    s.source().fail();
    vi.advanceTimersByTime(31_000);
    s.source().open();
    expect(s.onResync).toHaveBeenCalledTimes(1);
    expect(s.statuses.at(-1)).toBe("live");
  });

  it("reopens a stream the browser closed after a pause, then reloads", () => {
    vi.useFakeTimers();
    const s = start({ retryMs: 5_000 });
    const first = s.source();
    first.open();
    first.fail(true);
    expect(first.closed).toBe(true);
    expect(FakeSource.all).toHaveLength(1);
    vi.advanceTimersByTime(5_000);
    expect(FakeSource.all).toHaveLength(2);
    s.source().open();
    expect(s.onResync).toHaveBeenCalledTimes(1);
  });

  it("closes the stream and stops retrying", () => {
    vi.useFakeTimers();
    const s = start();
    s.source().fail(true);
    s.close();
    vi.advanceTimersByTime(60_000);
    expect(FakeSource.all).toHaveLength(1);
  });

  it("stays down without EventSource, so the app polls", () => {
    const statuses: StreamStatus[] = [];
    const original = globalThis.EventSource;
    // @ts-expect-error -- simulate a runtime without EventSource
    delete globalThis.EventSource;
    openEventStream({ url: "/x", events: [], onEvent: () => {}, onStatus: (s) => statuses.push(s) });
    globalThis.EventSource = original;
    expect(statuses).toEqual(["down"]);
  });
});
