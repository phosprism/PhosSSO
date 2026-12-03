import { describe, expect, it, vi } from "vitest";
import { MEMBER_TTL, NON_MEMBER_TTL, resolveMembership, type MembershipStore } from "../src/membership";

const G1 = "100000000000000011";
const G2 = "100000000000000012";

function memoryStore(): MembershipStore & { rows: Map<string, { roles: string[] | null; expiresAt: number }> } {
  const rows = new Map<string, { roles: string[] | null; expiresAt: number }>();
  return {
    rows,
    async get(sessionId, now) {
      const out = new Map<string, string[] | null>();
      for (const [k, v] of rows) {
        const [s, g] = k.split("|");
        if (s === sessionId && v.expiresAt > now) out.set(g!, v.roles);
      }
      return out;
    },
    async put(sessionId, guildId, roles, expiresAt) {
      rows.set(`${sessionId}|${guildId}`, { roles, expiresAt });
    },
  };
}

describe("resolveMembership", () => {
  it("期限内の結果は問い合わせずに使う", async () => {
    const store = memoryStore();
    const fetchRoles = vi.fn(async () => ["r"]);
    const args = { store, sessionId: "s", guildIds: [G1], fetchRoles };
    await resolveMembership({ ...args, now: 1000 });
    const again = await resolveMembership({ ...args, now: 1000 + MEMBER_TTL - 1 });
    expect(again.get(G1)).toEqual(["r"]);
    expect(fetchRoles).toHaveBeenCalledTimes(1);
    await resolveMembership({ ...args, now: 1000 + MEMBER_TTL });
    expect(fetchRoles).toHaveBeenCalledTimes(2);
  });

  it("参加していない結果は短い期限で保存する", async () => {
    const store = memoryStore();
    await resolveMembership({ store, sessionId: "s", guildIds: [G1], now: 1000, fetchRoles: async () => null });
    expect(store.rows.get(`s|${G1}`)).toEqual({ roles: null, expiresAt: 1000 + NON_MEMBER_TTL });
  });

  it("セッションが違えば使い回さない", async () => {
    const store = memoryStore();
    const fetchRoles = vi.fn(async () => ["r"]);
    await resolveMembership({ store, sessionId: "a", guildIds: [G1], now: 1000, fetchRoles });
    await resolveMembership({ store, sessionId: "b", guildIds: [G1], now: 1000, fetchRoles });
    expect(fetchRoles).toHaveBeenCalledTimes(2);
  });

  it("足りないサーバーだけを問い合わせ、途中で失敗してもそれまでの結果は残す", async () => {
    const store = memoryStore();
    const fetchRoles = vi.fn(async (g: string) => {
      if (g === G2) throw new Error("rate limited");
      return ["r"];
    });
    await expect(resolveMembership({ store, sessionId: "s", guildIds: [G1, G2], now: 1000, fetchRoles })).rejects.toThrow("rate limited");
    expect(store.rows.has(`s|${G1}`)).toBe(true);

    fetchRoles.mockImplementation(async () => []);
    const m = await resolveMembership({ store, sessionId: "s", guildIds: [G1, G2], now: 1001, fetchRoles });
    expect(fetchRoles).toHaveBeenLastCalledWith(G2);
    expect(fetchRoles).toHaveBeenCalledTimes(3);
    expect(m.get(G1)).toEqual(["r"]);
    expect(m.get(G2)).toEqual([]);
  });

  it("確かめるサーバーがなければ何もしない", async () => {
    const fetchRoles = vi.fn();
    const m = await resolveMembership({ store: memoryStore(), sessionId: "s", guildIds: [], now: 1, fetchRoles });
    expect(m.size).toBe(0);
    expect(fetchRoles).not.toHaveBeenCalled();
  });
});
