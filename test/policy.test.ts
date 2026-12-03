import { describe, expect, it } from "vitest";
import { evaluateAccess, guildsToCheck, parseIdList, type ClientRules, type Membership } from "../src/policy";

const G = "111111111111111111";
const G2 = "222222222222222222";
const R1 = "333333333333333333";
const R2 = "444444444444444444";
const U = "555555555555555555";

const rules = (r: Partial<ClientRules> = {}): ClientRules => ({ guild_id: null, role_ids: [], allowed_user_ids: [], ...r });
const mem = (entries: [string, string[] | null][]): Membership => new Map(entries);

describe("guildsToCheck", () => {
  it("条件がなければ問い合わせない", () => {
    expect(guildsToCheck(null, rules())).toEqual([]);
  });
  it("全体とサービスのサーバーを重複なく返す", () => {
    expect(guildsToCheck({ id: G, name: null }, rules({ guild_id: G2 }))).toEqual([G, G2]);
    expect(guildsToCheck({ id: G, name: null }, rules({ guild_id: G }))).toEqual([G]);
  });
});

describe("evaluateAccess", () => {
  it("条件がなければ通す", () => {
    const r = evaluateAccess({ userId: U, global: null, rules: rules(), membership: mem([]) });
    expect(r.allowed).toBe(true);
    expect(r.checks).toEqual([]);
  });

  it("全体のサーバーに参加していなければ止める", () => {
    const r = evaluateAccess({ userId: U, global: { id: G, name: "Phos" }, rules: rules(), membership: mem([[G, null]]) });
    expect(r.allowed).toBe(false);
    expect(r.checks[0]).toMatchObject({ kind: "guild", ok: false, label: "サーバー「Phos」に参加" });
  });

  it("全体のサーバーに参加していれば通し、ロールを返す", () => {
    const r = evaluateAccess({ userId: U, global: { id: G, name: null }, rules: rules(), membership: mem([[G, [R1]]]) });
    expect(r.allowed).toBe(true);
    expect(r.roles).toEqual([R1]);
  });

  it("サービスのサーバーは全体とは別に判定する", () => {
    const r = evaluateAccess({ userId: U, global: { id: G, name: null }, rules: rules({ guild_id: G2 }), membership: mem([[G, []], [G2, null]]) });
    expect(r.allowed).toBe(false);
    expect(r.checks.map((c) => c.ok)).toEqual([true, false]);
  });

  it("ロールはサービスのサーバーで判定する", () => {
    const base = { userId: U, global: { id: G, name: null }, rules: rules({ guild_id: G2, role_ids: [R2] }) };
    expect(evaluateAccess({ ...base, membership: mem([[G, [R2]], [G2, [R1]]]) }).allowed).toBe(false);
    const ok = evaluateAccess({ ...base, membership: mem([[G, []], [G2, [R1, R2]]]) });
    expect(ok.allowed).toBe(true);
    expect(ok.roles).toEqual([R1, R2]);
  });

  it("ロールはどれか1つあればよい", () => {
    const r = evaluateAccess({ userId: U, global: { id: G, name: null }, rules: rules({ role_ids: [R1, R2] }), membership: mem([[G, [R2]]]) });
    expect(r.allowed).toBe(true);
  });

  it("ロールを判定するサーバーがなければ止める", () => {
    const r = evaluateAccess({ userId: U, global: null, rules: rules({ role_ids: [R1] }), membership: mem([]) });
    expect(r.allowed).toBe(false);
    expect(r.checks[0]?.note).toBeTruthy();
  });

  it("許可リストにないユーザーを止める", () => {
    const base = { global: null, membership: mem([]), rules: rules({ allowed_user_ids: [U] }) };
    expect(evaluateAccess({ ...base, userId: U }).allowed).toBe(true);
    expect(evaluateAccess({ ...base, userId: "666666666666666666" }).allowed).toBe(false);
  });
});

describe("parseIdList", () => {
  it("改行、カンマ、空白で区切り、重複を除く", () => {
    expect(parseIdList(`${R1}\n${R2}, ${R1}  ${U}`)).toEqual([R1, R2, U]);
  });
});
