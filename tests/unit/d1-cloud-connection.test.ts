import { describe, expect, it, vi } from "vitest";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { connectD1 } from "../../page/compat/d1-adapter";

const account = "a".repeat(32);
const database = "67c8c37b-1208-4333-a554-47ed955fe8bf";
function adapter(requestAuthed: ReturnType<typeof vi.fn>) {
  return connectD1({ sdk: { http: { requestAuthed } } } as unknown as AppletCtx, "resource-1", account, database, "Logs");
}

describe("D1 cloud connection", () => {
  it("sends table discovery through the assigned resource and decodes the result", async () => {
    const request = vi.fn().mockResolvedValue({ ok: true, status: 200, body: JSON.stringify({
      success: true, result: [{ success: true, results: [{ name: "visits", type: "table" }] }],
    }) });
    expect(await adapter(request).listTables()).toEqual([{ name: "visits", type: "table" }]);
    expect(request).toHaveBeenCalledWith({
      resourceId: "resource-1", path: `accounts/${account}/d1/database/${database}/query`,
      method: "POST", headers: { "Content-Type": "application/json" }, body: expect.stringContaining("sqlite_master"),
    });
  });

  it("preserves the HTTP status and errors from subsequent SQL statements", async () => {
    const request = vi.fn().mockResolvedValueOnce({ ok: false, status: 403, body: "forbidden" })
      .mockResolvedValueOnce({ ok: true, status: 200, body: JSON.stringify({
        success: true, result: [{ success: true, results: [] }, { success: false, error: "Unknown table" }],
      }) });
    const db = adapter(request);
    await expect(db.listTables()).rejects.toThrow("HTTP 403");
    await expect(db.executeQuery("SELECT 1; SELECT * FROM missing")).rejects.toThrow("Unknown table");
  });
});
