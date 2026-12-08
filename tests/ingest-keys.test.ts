import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/supabase/connection", () => ({ query: mocks.query }));

import { forgetEarlierKeys, KEPT_KEYS, replaceIngestKey, ownerOfIngestKey } from "@/lib/bank/ingest-keys";
import { hashIngestToken } from "@/lib/bank/store";

const settings = { projectRef: "test" } as never;

describe("keys that keep working", () => {
  beforeEach(() => {
    mocks.query.mockReset();
    mocks.query.mockResolvedValue([]);
  });

  it("keeps the key it replaces in the history, and only the newest few", async () => {
    await replaceIngestKey(settings, "owner-1", "new-hash", "0123456789abcdef");
    const [[, replace, replaceValues], [, trim, trimValues]] = mocks.query.mock.calls;
    expect(replace).toContain("insert into public.ingest_token_history");
    expect(replace).toContain("token_hash <> $2");
    expect(replace).toContain("last_rejected_at = null");
    expect(replaceValues).toEqual(["owner-1", "new-hash", "0123456789abcdef"]);
    expect(trim).toContain("delete from public.ingest_token_history");
    expect(trimValues).toEqual(["owner-1", KEPT_KEYS]);
  });

  it("finds the owner of a current or kept key by its hash, and says when it isn't known", async () => {
    const token = "alf_AbC-dEf_0123456789abcdefghijKLMN";
    mocks.query.mockResolvedValueOnce([{ owner_id: "owner-1", test_mode: true }]);
    await expect(ownerOfIngestKey(settings, token)).resolves.toEqual({ ownerId: "owner-1", testMode: true });
    const [, sql, values] = mocks.query.mock.calls[0];
    expect(sql).toContain("public.ingest_token_history");
    expect(sql).toContain("last_used_at = now()");
    expect(values).toEqual([hashIngestToken(token)]);
    await expect(ownerOfIngestKey(settings, token)).resolves.toBeNull();
  });

  it("forgets every earlier key when texts are turned off or unlinked", async () => {
    await forgetEarlierKeys(settings, "owner-1");
    expect(mocks.query).toHaveBeenCalledWith(settings, "delete from public.ingest_token_history where owner_id = $1::uuid", ["owner-1"]);
  });
});
