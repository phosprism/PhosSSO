// アクセス条件の判定。Discord への問い合わせは呼び出し側で済ませ、ここは結果だけを見る。

export type ClientRules = {
  guild_id: string | null;
  role_ids: string[];
  allowed_user_ids: string[];
};

export type GlobalGuild = { id: string; name: string | null } | null;

/** サーバー ID → そのサーバーで持っているロール。参加していなければ null */
export type Membership = Map<string, string[] | null>;

export type CheckKind = "guild" | "role" | "user";

export type Check = {
  kind: CheckKind;
  label: string;
  ok: boolean;
  note?: string;
};

export type AccessResult = {
  allowed: boolean;
  checks: Check[];
  /** ID トークンの roles に入れるロール(ロールを判定するサーバーのもの) */
  roles: string[];
};

/** ロールを判定するサーバー。サービス指定のサーバーが優先 */
export function roleGuildId(global: GlobalGuild, rules: ClientRules): string | null {
  return rules.guild_id || global?.id || null;
}

/** Discord に参加状況を問い合わせる必要があるサーバー */
export function guildsToCheck(global: GlobalGuild, rules: ClientRules): string[] {
  const ids = new Set<string>();
  if (global?.id) ids.add(global.id);
  if (rules.guild_id) ids.add(rules.guild_id);
  const rg = roleGuildId(global, rules);
  if (rg) ids.add(rg);
  return [...ids];
}

export function evaluateAccess(input: {
  userId: string;
  global: GlobalGuild;
  rules: ClientRules;
  membership: Membership;
}): AccessResult {
  const { userId, global, rules, membership } = input;
  const checks: Check[] = [];
  const isMember = (id: string) => Array.isArray(membership.get(id));

  if (global?.id) {
    checks.push({
      kind: "guild",
      label: global.name ? `サーバー「${global.name}」に参加` : "Phos'Prism のサーバーに参加",
      ok: isMember(global.id),
    });
  }

  if (rules.guild_id && rules.guild_id !== global?.id) {
    checks.push({
      kind: "guild",
      label: "このサービスが指定したサーバーに参加",
      ok: isMember(rules.guild_id),
      note: rules.guild_id,
    });
  }

  const rg = roleGuildId(global, rules);
  if (rules.role_ids.length > 0) {
    const have = rg ? membership.get(rg) ?? null : null;
    checks.push({
      kind: "role",
      label: "指定のロールを持っている",
      ok: !!have && have.some((r) => rules.role_ids.includes(r)),
      note: rg ? undefined : "ロールを判定するサーバーが設定されていません",
    });
  }

  if (rules.allowed_user_ids.length > 0) {
    checks.push({
      kind: "user",
      label: "許可されたユーザー",
      ok: rules.allowed_user_ids.includes(userId),
    });
  }

  const roles = rg ? membership.get(rg) ?? [] : [];
  return { allowed: checks.every((c) => c.ok), checks, roles: roles ?? [] };
}

/** 改行・カンマ・空白で区切られた Discord の ID を取り出す */
export function parseIdList(input: string): string[] {
  const ids = input
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return [...new Set(ids)];
}

export function isSnowflake(id: string): boolean {
  return /^\d{15,21}$/.test(id);
}
