// /authorize を実際のルートで動かすテスト。D1 は Node の SQLite、Discord の API は fetch をモックする。
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { AppEnv, Env } from "../src/env";
import { loadSession } from "../src/session";
import { oidc } from "../src/oidc";
import { encrypt, sha256Hex } from "../src/crypto";
import { MEMBER_TTL } from "../src/membership";
import { createFakeD1 } from "./helpers/fake-d1";

// どれもテスト用の値
const USER = "100000000000000001";
const GUILD = "100000000000000099";
const CLIENT = "test-client";
const REDIRECT = "https://service.test/callback";
const SESSION_RAW = "test-session-raw-value";
const ENCRYPTION_KEY = Buffer.from(new Uint8Array(32).fill(3)).toString("base64");

let env: Env;
let db: ReturnType<typeof createFakeD1>["raw"];
let discordCalls: string[];
let errors: Error[];

function app() {
  const a = new Hono<AppEnv>();
  a.use("*", async (c, next) => {
    c.set("session", await loadSession(c));
    await next();
  });
  a.route("/", oidc);
  a.onError((err, c) => {
    errors.push(err);
    return c.text("error", 500);
  });
  return a;
}

/** member エンドポイントの応答を順に返す。尽きたら 429(retry-after 30 秒) */
function mockDiscord(responses: (() => Response)[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (!url.startsWith("https://discord.com/api/")) throw new Error(`unexpected fetch ${url}`);
      discordCalls.push(new URL(url).pathname);
      const next = responses.shift();
      return next ? next() : new Response(JSON.stringify({ retry_after: 30, global: false }), { status: 429, headers: { "retry-after": "30" } });
    }),
  );
}
const memberOk = () => new Response(JSON.stringify({ roles: ["role-a"] }), { status: 200 });
const notMember = () => new Response('{"code":10004}', { status: 404 });

const query = (extra: Record<string, string> = {}) =>
  new URLSearchParams({ response_type: "code", client_id: CLIENT, redirect_uri: REDIRECT, scope: "openid profile", state: "st", ...extra });
const cookie = { Cookie: `__Host-phossso=${SESSION_RAW}` };

async function getAuthorize(extra: Record<string, string> = {}) {
  return app().request(`/authorize?${query(extra)}`, { headers: cookie }, env);
}
async function postAllow() {
  const body = query({ csrf: "csrf-token", decision: "allow" });
  return app().request("/authorize", { method: "POST", headers: { ...cookie, "Content-Type": "application/x-www-form-urlencoded" }, body }, env);
}

beforeEach(async () => {
  const fake = createFakeD1();
  db = fake.raw;
  discordCalls = [];
  errors = [];
  env = {
    DB: fake.d1,
    ISSUER: "https://sso.test",
    DISCORD_CLIENT_ID: "x",
    DISCORD_CLIENT_SECRET: "y",
    SIGNING_KEY: "",
    ENCRYPTION_KEY,
    ADMIN_DISCORD_IDS: "",
  };
  const t = Math.floor(Date.now() / 1000);
  const token = await encrypt(ENCRYPTION_KEY, JSON.stringify({ access_token: "a", refresh_token: "r", expires_at: t + 86400 }));
  db.prepare("INSERT INTO users (id, username, global_name, avatar, created_at, last_login_at) VALUES (?, 'tester', NULL, NULL, ?, ?)").run(USER, t, t);
  db.prepare("INSERT INTO sessions (id_hash, user_id, discord_token, csrf, created_at, expires_at) VALUES (?, ?, ?, 'csrf-token', ?, ?)").run(
    await sha256Hex(SESSION_RAW),
    USER,
    token,
    t,
    t + 3600,
  );
  db.prepare("INSERT INTO clients (id, name, secret_hash, redirect_uris, created_at, updated_at) VALUES (?, 'テストサービス', 'x', ?, ?, ?)").run(
    CLIENT,
    JSON.stringify([REDIRECT]),
    t,
    t,
  );
  db.prepare("INSERT INTO settings (key, value) VALUES ('guild_id', ?)").run(GUILD);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("参加確認の結果の使い回し", () => {
  it("同意画面の GET で確かめた結果を、許可の POST で使い回す(Discord は1回だけ)", async () => {
    mockDiscord([memberOk]); // 2回目を呼ぶと 429 になる

    const consent = await getAuthorize();
    expect(consent.status).toBe(200);
    expect(await consent.text()).toContain("テストサービス にログインします");

    const allowed = await postAllow();
    expect(allowed.status).toBe(302);
    const loc = new URL(allowed.headers.get("location")!);
    expect(loc.origin + loc.pathname).toBe(REDIRECT);
    expect(loc.searchParams.get("code")).toBeTruthy();

    expect(discordCalls).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  it(`${MEMBER_TTL} 秒を過ぎたら Discord に問い合わせ直す`, async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T00:00:00Z"));
    // 時刻を固定したので、セッションの期限も合わせ直す
    db.prepare("UPDATE sessions SET expires_at = ?").run(Math.floor(Date.now() / 1000) + 3600);
    mockDiscord([memberOk, notMember]);

    expect((await getAuthorize()).status).toBe(200);
    vi.setSystemTime(Date.now() + (MEMBER_TTL - 1) * 1000);
    expect((await getAuthorize()).status).toBe(200);
    expect(discordCalls).toHaveLength(1);

    vi.setSystemTime(Date.now() + 2000);
    const denied = await getAuthorize();
    expect(discordCalls).toHaveLength(2);
    expect(denied.status).toBe(403); // サーバーを抜けた人は期限が切れたら通さない
  });

  it("確認結果はセッションに結びつき、セッションが消えれば一緒に消える", async () => {
    mockDiscord([memberOk]);
    await getAuthorize();
    expect(db.prepare("SELECT COUNT(*) AS n FROM membership_cache").get()).toEqual({ n: 1 });
    db.prepare("DELETE FROM sessions").run();
    expect(db.prepare("SELECT COUNT(*) AS n FROM membership_cache").get()).toEqual({ n: 0 });
  });
});

describe("Discord のレート制限", () => {
  it("429 が続くと 500 ではなく、混み合っている案内と再試行のリンクを出す", async () => {
    mockDiscord([]); // ずっと 429(retry-after 30 秒)
    const res = await getAuthorize();
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("30");
    const html = await res.text();
    expect(html).toContain("Discord が混み合っています");
    expect(html).toContain("少し待ってからもう一度お試しください");
    const href = html.match(/<a class="btn btn-primary" href="([^"]+)">もう一度試す<\/a>/)?.[1]?.replace(/&amp;/g, "&");
    expect(href).toBeTruthy();
    const retry = new URL(href!, "https://sso.test");
    expect(retry.pathname).toBe("/authorize");
    expect(Object.fromEntries(retry.searchParams)).toEqual(Object.fromEntries(query()));
    expect(discordCalls).toHaveLength(1); // 30 秒は待たない
    expect(errors).toEqual([]);
  });

  it("許可の POST で 429 になっても同じ案内を出す", async () => {
    mockDiscord([]);
    const res = await postAllow();
    expect(res.status).toBe(503);
    expect(await res.text()).toContain("Discord が混み合っています");
  });

  it("prompt=none ならサービスへ error=temporarily_unavailable で戻す", async () => {
    mockDiscord([]);
    const res = await getAuthorize({ prompt: "none" });
    expect(res.status).toBe(302);
    const loc = new URL(res.headers.get("location")!);
    expect(loc.origin + loc.pathname).toBe(REDIRECT);
    expect(loc.searchParams.get("error")).toBe("temporarily_unavailable");
    expect(loc.searchParams.get("state")).toBe("st");
  });

  it("Discord の 401 は従来どおりログインし直させる", async () => {
    mockDiscord([() => new Response("{}", { status: 401 })]);
    const res = await getAuthorize();
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toMatch(/^\/login\?return_to=/);
  });
});

describe("同意画面の Turnstile", () => {
  const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
  let verifyBodies: URLSearchParams[];

  /** Discord は参加している結果を返し、siteverify は verify() の応答を返す */
  function mockAll(verify: () => Response | Promise<Response>) {
    verifyBodies = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === SITEVERIFY) {
          verifyBodies.push(new URLSearchParams(String(init?.body)));
          return verify();
        }
        if (url.startsWith("https://discord.com/api/")) {
          discordCalls.push(new URL(url).pathname);
          return memberOk();
        }
        throw new Error(`unexpected fetch ${url}`);
      }),
    );
  }
  const verified = (extra: Record<string, unknown> = {}) => () => new Response(JSON.stringify({ success: true, action: "consent", ...extra }));

  async function post(fields: Record<string, string>) {
    const body = query({ csrf: "csrf-token", ...fields });
    return app().request(
      "/authorize",
      { method: "POST", headers: { ...cookie, "Content-Type": "application/x-www-form-urlencoded", "CF-Connecting-IP": "203.0.113.5" }, body },
      env,
    );
  }
  const consents = () => (db.prepare("SELECT COUNT(*) AS n FROM consents").get() as { n: number }).n;

  beforeEach(() => {
    env.TURNSTILE_SITE_KEY = "test-site-key";
    env.TURNSTILE_SECRET_KEY = "test-secret-key";
  });

  it("同意画面にウィジェットを出し、確認が済むまで「許可して続ける」を押せない", async () => {
    mockAll(verified());
    const html = await (await getAuthorize()).text();
    expect(html).toContain('data-sitekey="test-site-key"');
    expect(html).toContain("https://challenges.cloudflare.com/turnstile/v0/api.js");
    expect(html).toMatch(/<button[^>]*value="allow"[^>]*disabled/);
    expect(html).not.toMatch(/<button[^>]*value="deny"[^>]*disabled/);
  });

  it("確認が通れば認可コードを発行する。シークレットと IP を送る", async () => {
    mockAll(verified());
    const res = await post({ decision: "allow", "cf-turnstile-response": "tok" });
    expect(res.status).toBe(302);
    expect(new URL(res.headers.get("location")!).searchParams.get("code")).toBeTruthy();
    expect(Object.fromEntries(verifyBodies[0]!.entries())).toEqual({ secret: "test-secret-key", response: "tok", remoteip: "203.0.113.5" });
  });

  it("トークンがない、または確認に失敗したら、許可しない", async () => {
    mockAll(() => new Response(JSON.stringify({ success: false, "error-codes": ["invalid-input-response"] })));
    const none = await post({ decision: "allow" });
    expect(none.status).toBe(400);
    expect(verifyBodies).toHaveLength(0); // トークンがなければ問い合わせない
    const bad = await post({ decision: "allow", "cf-turnstile-response": "bad" });
    expect(bad.status).toBe(400);
    expect(await bad.text()).toContain("人による操作かを確認できませんでした");
    expect(consents()).toBe(0);
    expect(db.prepare("SELECT COUNT(*) AS n FROM auth_codes").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE event = 'turnstile_failed'").get()).toEqual({ n: 2 });
  });

  it("別の画面の action で取ったトークンは通さない", async () => {
    mockAll(verified({ action: "login" }));
    expect((await post({ decision: "allow", "cf-turnstile-response": "tok" })).status).toBe(400);
  });

  it("Cloudflare に接続できなければ 503 で、許可しない", async () => {
    mockAll(() => new Response("oops", { status: 500 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await post({ decision: "allow", "cf-turnstile-response": "tok" });
    expect(res.status).toBe(503);
    expect(await res.text()).toContain("Cloudflare の確認サービスに接続できませんでした");
    expect(consents()).toBe(0);
    vi.restoreAllMocks();
  });

  it("「やめる」は確認なしでサービスへ戻す", async () => {
    mockAll(verified());
    const res = await post({ decision: "deny" });
    expect(res.status).toBe(302);
    expect(new URL(res.headers.get("location")!).searchParams.get("error")).toBe("access_denied");
    expect(verifyBodies).toHaveLength(0);
  });

  it("キーがなければウィジェットを出さず、今までどおり押せる", async () => {
    delete env.TURNSTILE_SECRET_KEY;
    mockAll(verified());
    const html = await (await getAuthorize()).text();
    expect(html).not.toContain("cf-turnstile");
    expect(html).not.toMatch(/<button[^>]*value="allow"[^>]*disabled/);
  });
});

describe("ログインし直したあとの同意画面", () => {
  const consentRow = () =>
    db.prepare("INSERT INTO consents (user_id, client_id, scope, granted_at, last_used_at) VALUES (?, ?, 'openid profile', 0, 0)").run(USER, CLIENT);

  it("このセッションで許可したサービスは、次から画面を出さずに戻す", async () => {
    mockDiscord([memberOk]);
    expect((await getAuthorize()).status).toBe(200);
    expect((await postAllow()).status).toBe(302);
    const again = await getAuthorize({ state: "st-2" });
    expect(again.status).toBe(302);
    expect(new URL(again.headers.get("location")!).searchParams.get("code")).toBeTruthy();
  });

  it("以前に許可していても、新しいセッションでは同意画面を出し、自動で続ける印を付ける", async () => {
    consentRow();
    mockDiscord([memberOk]);
    const res = await getAuthorize();
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toMatch(/<form[^>]*data-auto/);
    expect(html).toContain("以前に許可したサービスなので");
    expect(html).toContain("/assets/consent.js");
    // 自動で押すあいだは、ボタンの中で白い点を動かす
    expect(html).toMatch(/<button[^>]*data-allow[^>]*>\s*<span class="btn-label">許可して続ける<\/span>\s*<span class="btn-dots"/);
  });

  it("初めてのサービスでは自動で続けない", async () => {
    mockDiscord([memberOk]);
    const html = await (await getAuthorize()).text();
    expect(html).not.toMatch(/<form[^>]*data-auto/);
    expect(html).not.toContain("以前に許可したサービスなので");
  });

  it("prompt=consent なら、以前に許可していても自動では続けない", async () => {
    consentRow();
    mockDiscord([memberOk]);
    const html = await (await getAuthorize({ prompt: "consent" })).text();
    expect(html).not.toMatch(/<form[^>]*data-auto/);
  });

  it("新しいセッションで prompt=none なら、consent_required で戻す", async () => {
    consentRow();
    mockDiscord([memberOk]);
    const res = await getAuthorize({ prompt: "none" });
    expect(res.status).toBe(302);
    expect(new URL(res.headers.get("location")!).searchParams.get("error")).toBe("consent_required");
  });

  it("ログアウトでセッションが消えると、許可を押した記録も消える", async () => {
    mockDiscord([memberOk]);
    await getAuthorize();
    await postAllow();
    expect(db.prepare("SELECT COUNT(*) AS n FROM session_approvals").get()).toEqual({ n: 1 });
    db.prepare("DELETE FROM sessions").run();
    expect(db.prepare("SELECT COUNT(*) AS n FROM session_approvals").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM consents").get()).toEqual({ n: 1 });
  });
});
