import { describe, expect, it } from "vitest";
import { parseSSE } from "./sse";
import { mmss, timeAgo } from "./format";

describe("parseSSE", () => {
  it("parses complete frames and keeps the partial tail", () => {
    const buf =
      'retry: 3000\n\nid: 1\nevent: audit\ndata: {"event":"LOGIN"}\n\n: ping\n\nevent: alert\ndata: {"alert_id":"a1"';
    const { events, rest } = parseSSE(buf);
    expect(events).toEqual([{ type: "audit", data: { event: "LOGIN" } }]);
    expect(rest).toContain('"alert_id":"a1"');
    const second = parseSSE(rest + "}\n\n");
    expect(second.events[0]).toEqual({ type: "alert", data: { alert_id: "a1" } });
  });
  it("ignores malformed JSON instead of throwing", () => {
    expect(parseSSE("event: audit\ndata: {oops\n\n").events).toEqual([]);
  });
});

describe("format", () => {
  it("formats countdowns", () => {
    expect(mmss(125)).toBe("02:05");
    expect(mmss(-4)).toBe("00:00");
  });
  it("formats relative time", () => {
    const now = Date.parse("2026-01-01T00:10:00Z");
    expect(timeAgo("2026-01-01T00:09:30Z", now)).toBe("30s ago");
    expect(timeAgo("2026-01-01T00:00:00Z", now)).toBe("10m ago");
    expect(timeAgo(null, now)).toBe("never");
  });
});
