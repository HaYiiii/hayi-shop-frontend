/**
 * Realtime signals over SSE with a polling fallback (API 15 §4, Decision G9).
 *
 * Events are small signals (`{ orderId, status, version }`); the app reloads the affected data over REST. The
 * browser's EventSource resumes with `Last-Event-ID` on its own; when it gives up, the stream is reopened after a
 * pause and the app is asked to reload its lists, since events may have been missed. While the stream is down the
 * status is `"down"`, which the app turns into polling.
 */

export type StreamStatus = "connecting" | "live" | "down";

export interface StreamEvent {
  type: string;
  id: string;
  data: unknown;
}

export interface EventStreamOptions {
  /** Same-origin URL of the stream, e.g. `/api/backoffice/v1/branches/{id}/events`. Cookies go with it. */
  url: string;
  /** Event names to listen to (`order.changed`, `checklist.changed` …). */
  events: readonly string[];
  onEvent: (event: StreamEvent) => void;
  onStatus?: (status: StreamStatus) => void;
  /** The stream is back after a gap that `Last-Event-ID` may not cover: reload the lists. */
  onResync?: () => void;
  /** A gap longer than this counts as long (default 30 s). */
  longGapMs?: number;
  /** Pause before reopening a stream the browser closed (default 5 s). */
  retryMs?: number;
  /** For tests; defaults to the global EventSource. */
  EventSourceImpl?: typeof EventSource;
}

const SEEN_MAX = 200;

/** Opens the stream; returns a function that closes it. Without EventSource the status stays `"down"`. */
export function openEventStream(options: EventStreamOptions): () => void {
  const { url, events, onEvent, onStatus, onResync, longGapMs = 30_000, retryMs = 5_000 } = options;
  const Impl = options.EventSourceImpl ?? (typeof EventSource === "undefined" ? undefined : EventSource);
  if (!Impl) {
    onStatus?.("down");
    return () => {};
  }

  let source: EventSource | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let downSince: number | null = null;
  // A reopened stream has no Last-Event-ID: whatever happened meanwhile is reloaded.
  let reopened = false;
  let closed = false;
  // Delivery is at-least-once: the same id is handled once.
  const seen: string[] = [];

  const handle = (type: string) => (message: MessageEvent) => {
    if (message.lastEventId) {
      if (seen.includes(message.lastEventId)) return;
      seen.push(message.lastEventId);
      if (seen.length > SEEN_MAX) seen.shift();
    }
    let data: unknown = null;
    try {
      data = JSON.parse(String(message.data));
    } catch {
      // A signal without a body still says "reload".
    }
    onEvent({ type, id: message.lastEventId, data });
  };

  const open = () => {
    if (closed) return;
    onStatus?.("connecting");
    const es = new Impl(url, { withCredentials: true });
    source = es;
    for (const type of events) es.addEventListener(type, handle(type) as EventListener);
    es.onopen = () => {
      const longGap = downSince !== null && Date.now() - downSince > longGapMs;
      downSince = null;
      onStatus?.("live");
      if (longGap || reopened) onResync?.();
      reopened = false;
    };
    es.onerror = () => {
      downSince ??= Date.now();
      onStatus?.("down");
      if (es.readyState === 2 /* CLOSED */) {
        es.close();
        reopened = true;
        timer = setTimeout(open, retryMs);
      }
    };
  };

  open();
  return () => {
    closed = true;
    clearTimeout(timer);
    source?.close();
  };
}
