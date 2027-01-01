import type { StreamEvent } from "./types";

export interface ParsedFrames {
  events: StreamEvent[];
  rest: string;
}

/** Parses as many complete Server-Sent-Event frames as `buffer` holds; returns the unparsed tail. */
export function parseSSE(buffer: string): ParsedFrames {
  const events: StreamEvent[] = [];
  const frames = buffer.split("\n\n");
  const rest = frames.pop() ?? "";
  for (const frame of frames) {
    let type = "message";
    let data = "";
    for (const line of frame.split("\n")) {
      if (line.startsWith(":")) continue; // comment / keep-alive
      if (line.startsWith("event:")) type = line.slice(6).trim();
      else if (line.startsWith("data:")) data += line.slice(5).trim();
    }
    if (!data) continue;
    try {
      events.push({ type, data: JSON.parse(data) } as StreamEvent);
    } catch {
      /* ignore a malformed frame rather than crash the console */
    }
  }
  return { events, rest };
}

export interface StreamHandle {
  close: () => void;
}

/**
 * Opens an authenticated event stream with fetch (EventSource cannot send an Authorization header),
 * and reconnects with back-off until closed.
 */
export function openStream(opts: {
  url: string;
  getToken: () => string | null;
  onEvent: (e: StreamEvent) => void;
  onStatus: (s: "connecting" | "live" | "offline") => void;
}): StreamHandle {
  const ctrl = new AbortController();
  let closed = false;

  async function run() {
    let delay = 1000;
    while (!closed) {
      const token = opts.getToken();
      if (!token) return;
      opts.onStatus("connecting");
      try {
        const res = await fetch(opts.url, {
          headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream" },
          signal: ctrl.signal,
        });
        if (res.status === 401 || res.status === 403) {
          opts.onStatus("offline");
          opts.onEvent({ type: "bye", data: { reason: "unauthorized" } });
          return;
        }
        if (!res.ok || !res.body) throw new Error(`stream HTTP ${res.status}`);
        opts.onStatus("live");
        delay = 1000;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const { events, rest } = parseSSE(buf);
          buf = rest;
          for (const ev of events) {
            opts.onEvent(ev);
            if (ev.type === "bye") {
              closed = true;
              return;
            }
          }
        }
      } catch {
        if (closed) return;
      }
      opts.onStatus("offline");
      await new Promise((r) => setTimeout(r, delay));
      delay = Math.min(delay * 2, 10000);
    }
  }
  void run();
  return {
    close() {
      closed = true;
      ctrl.abort();
    },
  };
}
