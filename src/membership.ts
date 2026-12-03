// Discord のサーバー参加確認を、短い間だけ保存して使い回す。
// 同意画面の GET /authorize と「許可」の POST /authorize は数秒しか離れておらず、
// 毎回 Discord に問い合わせるとレート制限(429)にかかるため。
// 古い結果を長く使うと、サーバーを抜けた人を通してしまうので、期限は短くする。

import type { Membership } from "./policy";

/** 参加している結果を使い回す秒数 */
export const MEMBER_TTL = 60;
/** 参加していない結果を使い回す秒数。参加した直後にやり直す人を長く待たせないよう短くする */
export const NON_MEMBER_TTL = 10;

export type CachedMembership = Map<string, string[] | null>;

export interface MembershipStore {
  /** 期限内の結果だけを返す */
  get(sessionId: string, now: number): Promise<CachedMembership>;
  put(sessionId: string, guildId: string, roles: string[] | null, expiresAt: number): Promise<void>;
}

/**
 * guildIds の参加状況を返す。保存済みで期限内の結果はそのまま使い、残りだけ fetchRoles で問い合わせる。
 * 問い合わせが途中で失敗したときは、それまでに得た結果を保存してから例外をそのまま投げる。
 */
export async function resolveMembership(opts: {
  store: MembershipStore;
  sessionId: string;
  guildIds: string[];
  now: number;
  /** 問い合わせが必要になったときに呼ぶ。Discord のトークンの用意もここで行う */
  fetchRoles: (guildId: string) => Promise<string[] | null>;
}): Promise<Membership> {
  const { store, sessionId, guildIds, now, fetchRoles } = opts;
  const membership: Membership = new Map();
  if (guildIds.length === 0) return membership;

  const cached = await store.get(sessionId, now);
  for (const g of guildIds) {
    if (cached.has(g)) {
      membership.set(g, cached.get(g)!);
      continue;
    }
    const roles = await fetchRoles(g);
    membership.set(g, roles);
    await store.put(sessionId, g, roles, now + (roles ? MEMBER_TTL : NON_MEMBER_TTL));
  }
  return membership;
}

export function d1MembershipStore(db: D1Database): MembershipStore {
  return {
    async get(sessionId, now) {
      const { results } = await db
        .prepare("SELECT guild_id, roles FROM membership_cache WHERE session_id = ? AND expires_at > ?")
        .bind(sessionId, now)
        .all<{ guild_id: string; roles: string | null }>();
      return new Map(results.map((r) => [r.guild_id, r.roles === null ? null : (JSON.parse(r.roles) as string[])]));
    },
    async put(sessionId, guildId, roles, expiresAt) {
      await db
        .prepare(
          `INSERT INTO membership_cache (session_id, guild_id, roles, expires_at) VALUES (?, ?, ?, ?)
           ON CONFLICT(session_id, guild_id) DO UPDATE SET roles = excluded.roles, expires_at = excluded.expires_at`,
        )
        .bind(sessionId, guildId, roles === null ? null : JSON.stringify(roles), expiresAt)
        .run();
    },
  };
}
