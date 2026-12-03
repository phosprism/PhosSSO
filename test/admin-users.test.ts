// 管理画面のユーザー管理と、止めたユーザーがログイン・トークン・userinfo で通らないことのテスト
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { AppEnv, Env } from "../src/env";
import { loadSession } from "../src/session";
import { oidc } from "../src/oidc";
import { auth } from "../src/auth";
import { admin } from "../src/admin";
import { encrypt, sha256Hex } from "../src/crypto";
import { createFakeD1 } from "./helpers/fake-d1";

// どれもテスト用の値
const ADMIN = "100000000000000001";
const TARGET = "100000000000000002";
const CLIENT = "test-client";
const ADMIN_SESSION = "admin-session-raw";
const TARGET_SESSION = "target-session-raw";
const TARGET_TOKEN = "target-access-token";
const ENCRYPTION_KEY = Buffer.from(new Uint8Array(32).fill(5)).toString("base64");

let env: Env;
let db: ReturnType<typeof createFakeD1>["raw"];

function app() {
  const a = new Hono<AppEnv>();
  a.use("*", async (c, next) => {
    c.set("session", await loadSession(c));
    await next();
  });
  a.route("/", oidc);
  a.route("/", auth);
  a.route("/", admin);
  return a;
}

const as = (raw: string) => ({ Cookie: `__Host-phossso=${raw}` });
const get = (path: string, raw = ADMIN_SESSION) => app().request(path, { headers: as(raw) }, env);
const post = (path: string, fields: Record<string, string> = {}, raw = ADMIN_SESSION) =>
  app().request(
    path,
    { method: "POST", headers: { ...as(raw), "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrf: `csrf-${raw}`, ...fields }) },
    env,
  );
const count = (sql: string, ...p: string[]) => (db.prepare(sql).get(...p) as { n: number }).n;
const disabledAt = () => (db.prepare("SELECT disabled_at FROM users WHERE id = ?").get(TARGET) as { disabled_at: number | null }).disabled_at;

async function addSession(userId: string, raw: string) {
  const t = Math.floor(Date.now() / 1000);
  const token = await encrypt(ENCRYPTION_KEY, JSON.stringify({ access_token: "a", refresh_token: "r", expires_at: t + 86400 }));
  db.prepare("INSERT INTO sessions (id_hash, user_id, discord_token, csrf, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    await sha256Hex(raw),
    userId,
    token,
    `csrf-${raw}`,
    t,
    t + 3600,
  );
}

beforeEach(async () => {
  const fake = createFakeD1();
  db = fake.raw;
  env = {
    DB: fake.d1,
    ISSUER: "https://sso.test",
    DISCORD_CLIENT_ID: "x",
    DISCORD_CLIENT_SECRET: "y",
    SIGNING_KEY: "",
    ENCRYPTION_KEY,
    ADMIN_DISCORD_IDS: ADMIN,
  };
  const t = Math.floor(Date.now() / 1000);
  const user = db.prepare("INSERT INTO users (id, username, global_name, avatar, created_at, last_login_at) VALUES (?, ?, ?, NULL, ?, ?)");
  user.run(ADMIN, "admin_user", "管理者", t, t);
  user.run(TARGET, "target_user", "対象の人", t, t - 10);
  await addSession(ADMIN, ADMIN_SESSION);
  await addSession(TARGET, TARGET_SESSION);
  db.prepare("INSERT INTO clients (id, name, secret_hash, redirect_uris, created_at, updated_at) VALUES (?, 'テストサービス', 'x', '[]', ?, ?)").run(CLIENT, t, t);
  db.prepare("INSERT INTO consents (user_id, client_id, scope, granted_at, last_used_at) VALUES (?, ?, 'openid profile', ?, ?)").run(TARGET, CLIENT, t, t);
  db.prepare("INSERT INTO access_tokens (token_hash, client_id, user_id, scope, roles, expires_at) VALUES (?, ?, ?, 'openid profile', '[]', ?)").run(
    await sha256Hex(TARGET_TOKEN),
    CLIENT,
    TARGET,
    t + 3600,
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ユーザー管理の画面", () => {
  it("管理者でなければ開けない", async () => {
    expect((await get("/admin/users", TARGET_SESSION)).status).toBe(404);
    expect((await post(`/admin/users/${ADMIN}/disable`, {}, TARGET_SESSION)).status).toBe(404);
    expect(disabledAt()).toBeNull();
  });

  it("一覧と検索", async () => {
    const all = await (await get("/admin/users")).text();
    expect(all).toContain("対象の人");
    expect(all).toContain("管理者");
    const found = await (await get("/admin/users?q=target")).text();
    expect(found).toContain("対象の人");
    expect(found).not.toContain("@admin_user");
    const byId = await (await get(`/admin/users?q=${TARGET}`)).text();
    expect(byId).toContain("対象の人");
    // LIKE の記号はそのまま文字として扱う
    expect(await (await get("/admin/users?q=%25")).text()).toContain("当てはまるユーザーはいません");
  });

  it("詳細に許可したサービスが出る", async () => {
    const html = await (await get(`/admin/users/${TARGET}`)).text();
    expect(html).toContain("テストサービス");
    expect(html).toContain("利用を止める");
  });

  it("CSRF トークンがなければ何もしない", async () => {
    const res = await app().request(
      `/admin/users/${TARGET}/disable`,
      { method: "POST", headers: { ...as(ADMIN_SESSION), "Content-Type": "application/x-www-form-urlencoded" }, body: "note=x" },
      env,
    );
    expect(res.status).toBe(400);
    expect(disabledAt()).toBeNull();
  });
});

describe("ユーザーへの操作", () => {
  it("ログアウトさせると、セッションとアクセストークンが消える", async () => {
    const res = await post(`/admin/users/${TARGET}/signout`);
    expect(res.status).toBe(302);
    expect(count("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?", TARGET)).toBe(0);
    expect(count("SELECT COUNT(*) AS n FROM access_tokens WHERE user_id = ?", TARGET)).toBe(0);
    expect(count("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?", ADMIN)).toBe(1);
  });

  it("止めると、セッションとトークンが消え、理由が残る。再開で戻る", async () => {
    await post(`/admin/users/${TARGET}/disable`, { note: "規約違反" });
    expect(disabledAt()).not.toBeNull();
    expect(count("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?", TARGET)).toBe(0);
    expect(count("SELECT COUNT(*) AS n FROM access_tokens WHERE user_id = ?", TARGET)).toBe(0);
    expect(await (await get(`/admin/users/${TARGET}`)).text()).toContain("規約違反");

    await post(`/admin/users/${TARGET}/enable`);
    expect(disabledAt()).toBeNull();
  });

  it("自分と管理者は止めたり削除したりできない", async () => {
    env.ADMIN_DISCORD_IDS = `${ADMIN},${TARGET}`;
    expect((await post(`/admin/users/${TARGET}/disable`)).status).toBe(400);
    expect((await post(`/admin/users/${ADMIN}/disable`)).status).toBe(400);
    expect((await post(`/admin/users/${ADMIN}/delete`, { confirm_name: "admin_user" })).status).toBe(400);
    expect(disabledAt()).toBeNull();
    expect(count("SELECT COUNT(*) AS n FROM users")).toBe(2);
  });

  it("サービスの許可を取り消せる", async () => {
    await post(`/admin/users/${TARGET}/consents/${CLIENT}/revoke`);
    expect(count("SELECT COUNT(*) AS n FROM consents WHERE user_id = ?", TARGET)).toBe(0);
    expect(count("SELECT COUNT(*) AS n FROM access_tokens WHERE user_id = ?", TARGET)).toBe(0);
  });

  it("削除はユーザー名が一致したときだけ。関連する行も消え、記録は残る", async () => {
    expect((await post(`/admin/users/${TARGET}/delete`, { confirm_name: "違う名前" })).status).toBe(400);
    expect(count("SELECT COUNT(*) AS n FROM users WHERE id = ?", TARGET)).toBe(1);

    expect((await post(`/admin/users/${TARGET}/delete`, { confirm_name: "target_user" })).status).toBe(302);
    expect(count("SELECT COUNT(*) AS n FROM users WHERE id = ?", TARGET)).toBe(0);
    for (const t of ["sessions", "consents", "access_tokens"]) expect(count(`SELECT COUNT(*) AS n FROM ${t} WHERE user_id = ?`, TARGET)).toBe(0);
    expect(count("SELECT COUNT(*) AS n FROM audit_log WHERE event = 'user_deleted' AND user_id = ?", TARGET)).toBe(1);
  });
});

describe("止めたユーザーは通さない", () => {
  const stop = () => db.prepare("UPDATE users SET disabled_at = 1 WHERE id = ?").run(TARGET);

  it("残っていたセッションも使えない", async () => {
    stop();
    const res = await get("/account", TARGET_SESSION);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toMatch(/^\/login/);
  });

  it("userinfo は 401", async () => {
    stop();
    const res = await app().request("/userinfo", { headers: { Authorization: `Bearer ${TARGET_TOKEN}` } }, env);
    expect(res.status).toBe(401);
  });

  it("Discord でログインし直しても、セッションを作らずに止めていると伝える", async () => {
    stop();
    db.prepare("INSERT INTO login_states (state, return_to, expires_at) VALUES ('st', '/account', ?)").run(Math.floor(Date.now() / 1000) + 600);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/oauth2/token")) return new Response(JSON.stringify({ access_token: "a", refresh_token: "r", expires_in: 3600, token_type: "Bearer" }));
        if (url.endsWith("/users/@me")) return new Response(JSON.stringify({ id: TARGET, username: "target_user", global_name: "対象の人", avatar: null }));
        throw new Error(`unexpected fetch ${url}`);
      }),
    );
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(TARGET);
    const res = await app().request("/callback?state=st&code=c", {}, env);
    expect(res.status).toBe(403);
    expect(await res.text()).toContain("このアカウントではログインできません");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(count("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?", TARGET)).toBe(0);
    expect(count("SELECT COUNT(*) AS n FROM audit_log WHERE event = 'login_blocked'")).toBe(1);
  });
});
