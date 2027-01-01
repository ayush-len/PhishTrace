import { describe, expect, it } from "vitest";
import { narrate } from "./narrate";
import type { AuditRecord } from "./types";

const rec = (o: Partial<AuditRecord>): AuditRecord =>
  ({ ts: "2026-01-01T00:00:00Z", corr_id: "req-abc123", event: "X", outcome: "Y", user_id: null, actor: null, ip: null, ...o });

describe("narrate", () => {
  it("describes the fifth failure as danger with the alert id", () => {
    const n = narrate(rec({ event: "LOGIN", outcome: "QUARANTINED", user_id: "u1", fails: 5, risk: 85, alert_id: "alrt-1", ip: "1.2.3.4" }));
    expect(n.tone).toBe("danger");
    expect(n.text).toContain("u1 quarantined after 5 failures from 1.2.3.4");
    expect(n.text).toContain("alrt-1");
  });
  it("never invents text for unknown events", () => {
    expect(narrate(rec({ event: "SOMETHING_NEW", outcome: "HAPPENED" })).text).toBe("SOMETHING NEW HAPPENED");
  });
});
