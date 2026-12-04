// トップページ: ログインした人にだけ、PhosSSO でログインできるサービスの一覧を出す
import { beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import type { AppEnv, Env } from "../src/env";
import { loadSession } from "../src/session";
import { HomePage } from "../src/views/pages";
import { listServiceLinks } from "../src/db";
import { encrypt, sha256Hex } from "../src/crypto";
import { createFakeD1 } from "./helpers/fake-d1";

// どれもテスト用の値
const USER = "100000000000000001";
const SESSION = "home-session-raw";
const ENCRYPTION_KEY = Buffer.from(new Uint8Array(32).fill(9)).toString("base64");

let env: Env;
let db: ReturnType<typeof createFakeD1>["raw"];

// index.tsx の "/" と同じ組み立て(index.tsx は Workers の assets や cron を読み込むため、ここでは画面だけを組む)
function app() {
  const a = new Hono<AppEnv>();
  a.use("*", async (c, next) => {
    c.set("session", await loadSession(c));
    await next();
  });
  a.get("/", async (c) => {
    const s = c.get("session");
    const services = s ? await listServiceLinks(c.env) : [];
    return c.html(<HomePage user={s?.user ?? null} admin={false} services={services} />);
  });
  return a;
}

beforeEach(async () => {
  const fake = createFakeD1();
  db = fake.raw;
  env = { DB: fake.d1, ISSUER: "https://sso.test", DISCORD_CLIENT_ID: "x", DISCORD_CLIENT_SECRET: "y", SIGNING_KEY: "", ENCRYPTION_KEY };
  const t = Math.floor(Date.now() / 1000);
  db.prepare("INSERT INTO users (id, username, global_name, avatar, created_at, last_login_at) VALUES (?, 'tester', NULL, NULL, ?, ?)").run(USER, t, t);
  const token = await encrypt(ENCRYPTION_KEY, JSON.stringify({ access_token: "a", refresh_token: "r", expires_at: t + 86400 }));
  db.prepare("INSERT INTO sessions (id_hash, user_id, discord_token, csrf, created_at, expires_at) VALUES (?, ?, ?, 'c', ?, ?)").run(await sha256Hex(SESSION), USER, token, t, t + 3600);
  const client = db.prepare("INSERT INTO clients (id, name, home_url, secret_hash, redirect_uris, disabled, created_at, updated_at) VALUES (?, ?, ?, 'x', '[]', ?, ?, ?)");
  client.run("a", "サービスA", "https://a.example.test/", 0, t, t);
  client.run("b", "止めたサービス", "https://b.example.test/", 1, t, t);
  client.run("c", "URL のないサービス", "", 0, t, t);
  client.run("d", "おかしな URL", "javascript:alert(1)", 0, t, t);
});

describe("トップページ", () => {
  it("ログインしていなければ、サービスの一覧を出さずにログインへ案内する", async () => {
    const html = await (await app().request("/", {}, env)).text();
    expect(html).toContain("メンバー専用");
    expect(html).toContain('href="/login?return_to=/"');
    expect(html).not.toContain("サービスA");
  });

  it("ログインしていれば、止めていない、トップ URL のあるサービスだけを出す", async () => {
    const html = await (await app().request("/", { headers: { Cookie: `__Host-phossso=${SESSION}` } }, env)).text();
    expect(html).toContain('href="https://a.example.test/"');
    expect(html).toContain("a.example.test");
    for (const name of ["止めたサービス", "URL のないサービス", "おかしな URL"]) expect(html).not.toContain(name);
    expect(html).not.toContain("javascript:");
  });
});
