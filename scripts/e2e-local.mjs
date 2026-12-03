// ローカルの wrangler dev に対して OIDC のフローを通しで確かめる。
// Discord へのログインはローカルで再現できないので、セッションを D1 に直接入れて、その先を確かめる。
//
// 使い方:
//   npm run db:migrate:local
//   npm run dev            (別のターミナル)
//   node scripts/e2e-local.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRemoteJWKSet, jwtVerify } from "jose";

const BASE = process.env.BASE ?? "http://localhost:8787";
const vars = Object.fromEntries(
  readFileSync(".dev.vars", "utf8")
    .split("\n")
    .filter((l) => l.includes("="))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i), l.slice(i + 1).replace(/^'(.*)'$/, "$1")];
    }),
);

const enc = new TextEncoder();
const b64url = (b) => Buffer.from(b).toString("base64url");
const sha256 = async (s) => Buffer.from(await crypto.subtle.digest("SHA-256", enc.encode(s))).toString("hex");
const rand = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
async function encrypt(text) {
  const key = await crypto.subtle.importKey("raw", Buffer.from(vars.ENCRYPTION_KEY, "base64"), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(text));
  return `${b64url(iv)}.${b64url(new Uint8Array(ct))}`;
}
function sql(command) {
  execFileSync("npx", ["wrangler", "d1", "execute", "phossso", "--local", "--command", command], { stdio: "pipe" });
}

let failures = 0;
function check(name, cond, extra = "") {
  console.log(`${cond ? "ok  " : "FAIL"} ${name}${!cond && extra ? `\n     ${extra}` : ""}`);
  if (!cond) failures++;
}

const ADMIN = "100000000000000001";
const OTHER = "100000000000000002";
const t = Math.floor(Date.now() / 1000);

// ---- 準備 ----
const adminRaw = rand();
const otherRaw = rand();
const discordToken = await encrypt(JSON.stringify({ access_token: "fake", refresh_token: "fake", expires_at: t + 86400 }));
const secret = "phs_test_" + rand();
const conf = "e2e-conf";
const pub = "e2e-public";
const deny = "e2e-deny";
const REDIRECT = "http://localhost:9999/callback";

sql(`DELETE FROM sessions; DELETE FROM consents; DELETE FROM auth_codes; DELETE FROM access_tokens; DELETE FROM settings;
DELETE FROM clients WHERE id IN ('${conf}','${pub}','${deny}');
INSERT OR REPLACE INTO users (id, username, global_name, avatar, created_at, last_login_at) VALUES ('${ADMIN}', 'phos_admin', 'Phos 管理者', NULL, ${t}, ${t}), ('${OTHER}', 'someone', NULL, NULL, ${t}, ${t});
INSERT INTO sessions (id_hash, user_id, discord_token, csrf, created_at, expires_at) VALUES ('${await sha256(adminRaw)}', '${ADMIN}', '${discordToken}', 'csrf-admin', ${t}, ${t + 3600}), ('${await sha256(otherRaw)}', '${OTHER}', '${discordToken}', 'csrf-other', ${t}, ${t + 3600});
INSERT INTO clients (id, name, home_url, secret_hash, redirect_uris, created_at, updated_at) VALUES
 ('${conf}', 'テスト用サービス', 'http://localhost:9999/', '${await sha256(secret)}', '["${REDIRECT}"]', ${t}, ${t}),
 ('${pub}', '公開クライアント', '', NULL, '["${REDIRECT}"]', ${t}, ${t});
INSERT INTO clients (id, name, secret_hash, redirect_uris, allowed_user_ids, created_at, updated_at) VALUES ('${deny}', '限定サービス', NULL, '["${REDIRECT}"]', '["${OTHER}"]', ${t}, ${t});`);

const cookie = (raw) => ({ Cookie: `phossso=${raw}` });
const get = (path, headers = {}) => fetch(BASE + path, { headers, redirect: "manual" });
const postForm = (path, form, headers = {}) =>
  fetch(BASE + path, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", ...headers }, body: new URLSearchParams(form), redirect: "manual" });
const authorizeQuery = (o) => "/authorize?" + new URLSearchParams({ response_type: "code", redirect_uri: REDIRECT, scope: "openid profile roles", state: "st-1", ...o });

// ---- 機密クライアント ----
let res = await get(authorizeQuery({ client_id: conf, nonce: "n-1" }));
check("未ログインならログインへ送る", res.status === 302 && res.headers.get("location").startsWith("/login?return_to=%2Fauthorize"));

res = await get(authorizeQuery({ client_id: conf, nonce: "n-1" }), cookie(adminRaw));
let html = await res.text();
check("初回は同意画面を出す", res.status === 200 && html.includes("テスト用サービス にログインします"), `status=${res.status}`);

res = await postForm("/authorize", { client_id: conf, redirect_uri: REDIRECT, response_type: "code", scope: "openid profile roles", state: "st-1", nonce: "n-1", csrf: "wrong", decision: "allow" }, cookie(adminRaw));
check("CSRF トークンが違えば断る", res.status === 400);

res = await postForm("/authorize", { client_id: conf, redirect_uri: REDIRECT, response_type: "code", scope: "openid profile roles", state: "st-1", nonce: "n-1", csrf: "csrf-admin", decision: "allow" }, cookie(adminRaw));
let loc = new URL(res.headers.get("location") ?? "http://x/");
const code = loc.searchParams.get("code");
check("許可すると認可コードを付けて戻す", res.status === 302 && loc.origin + loc.pathname === REDIRECT && !!code && loc.searchParams.get("state") === "st-1" && loc.searchParams.get("iss") === vars.ISSUER);

const basic = "Basic " + Buffer.from(`${conf}:${secret}`).toString("base64");
res = await postForm("/token", { grant_type: "authorization_code", code, redirect_uri: REDIRECT }, { Authorization: "Basic " + Buffer.from(`${conf}:wrong`).toString("base64") });
check("シークレットが違えば invalid_client", res.status === 401);

res = await postForm("/token", { grant_type: "authorization_code", code, redirect_uri: REDIRECT }, { Authorization: basic });
const tok = await res.json();
check("トークンを発行する", res.status === 200 && tok.token_type === "Bearer" && !!tok.id_token, JSON.stringify(tok));

const jwks = createRemoteJWKSet(new URL(BASE + "/jwks.json"));
const { payload } = await jwtVerify(tok.id_token, jwks, { issuer: vars.ISSUER, audience: conf });
check("ID トークンの署名とクレーム", payload.sub === ADMIN && payload.nonce === "n-1" && payload.name === "Phos 管理者" && payload.preferred_username === "phos_admin" && Array.isArray(payload.roles), JSON.stringify(payload));

res = await get("/userinfo", { Authorization: `Bearer ${tok.access_token}` });
const ui = await res.json();
check("UserInfo", res.status === 200 && ui.sub === ADMIN && ui.name === "Phos 管理者", JSON.stringify(ui));

res = await postForm("/token", { grant_type: "authorization_code", code, redirect_uri: REDIRECT }, { Authorization: basic });
check("認可コードの使い回しは invalid_grant", res.status === 400 && (await res.json()).error === "invalid_grant");
res = await get("/userinfo", { Authorization: `Bearer ${tok.access_token}` });
check("使い回されたら発行済みのトークンも無効にする", res.status === 401);

res = await get(authorizeQuery({ client_id: conf, state: "st-2" }), cookie(adminRaw));
loc = new URL(res.headers.get("location") ?? "http://x/");
check("同意済みなら画面を出さずに戻す", res.status === 302 && !!loc.searchParams.get("code") && loc.searchParams.get("state") === "st-2");

res = await postForm("/token", { grant_type: "authorization_code", code: loc.searchParams.get("code"), redirect_uri: "http://localhost:9999/other" }, { Authorization: basic });
check("redirect_uri が違えば invalid_grant", res.status === 400);

// ---- 公開クライアント(PKCE) ----
res = await get(authorizeQuery({ client_id: pub }), cookie(adminRaw));
loc = new URL(res.headers.get("location") ?? "http://x/");
check("公開クライアントは PKCE なしを断る", res.status === 302 && loc.searchParams.get("error") === "invalid_request");

const verifier = rand();
const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(verifier))));
res = await postForm("/authorize", { client_id: pub, redirect_uri: REDIRECT, response_type: "code", scope: "openid", state: "p", code_challenge: challenge, code_challenge_method: "S256", csrf: "csrf-admin", decision: "allow" }, cookie(adminRaw));
loc = new URL(res.headers.get("location") ?? "http://x/");
const pcode = loc.searchParams.get("code");
res = await postForm("/token", { grant_type: "authorization_code", code: pcode, redirect_uri: REDIRECT, client_id: pub, code_verifier: "wrong-verifier-wrong-verifier-wrong-verifier" });
check("code_verifier が違えば断る", res.status === 400);

res = await postForm("/authorize", { client_id: pub, redirect_uri: REDIRECT, response_type: "code", scope: "openid", state: "p", code_challenge: challenge, code_challenge_method: "S256", csrf: "csrf-admin", decision: "allow" }, cookie(adminRaw));
loc = new URL(res.headers.get("location") ?? "http://x/");
res = await postForm("/token", { grant_type: "authorization_code", code: loc.searchParams.get("code"), redirect_uri: REDIRECT, client_id: pub, code_verifier: verifier });
const ptok = await res.json();
check("PKCE で公開クライアントにトークンを発行する", res.status === 200 && !!ptok.id_token, JSON.stringify(ptok));
const ppayload = (await jwtVerify(ptok.id_token, jwks, { issuer: vars.ISSUER, audience: pub })).payload;
check("profile なしなら名前を入れない", ppayload.sub === ADMIN && ppayload.name === undefined);

// ---- 拒否 ----
res = await postForm("/authorize", { client_id: conf, redirect_uri: REDIRECT, response_type: "code", scope: "openid", state: "d", csrf: "csrf-admin", decision: "deny" }, cookie(adminRaw));
loc = new URL(res.headers.get("location") ?? "http://x/");
check("やめるを選ぶと access_denied で戻す", res.status === 302 && loc.searchParams.get("error") === "access_denied");

res = await get(authorizeQuery({ client_id: deny, code_challenge: challenge, code_challenge_method: "S256" }), cookie(adminRaw));
html = await res.text();
check("許可リストにない人には拒否画面を出す", res.status === 403 && html.includes("このアカウントで入れません") && html.includes("error=access_denied"));

res = await get(authorizeQuery({ client_id: deny, code_challenge: challenge, code_challenge_method: "S256" }), cookie(otherRaw));
check("許可リストにある人は通す", res.status === 200 && (await res.text()).includes("限定サービス にログインします"));

res = await get(authorizeQuery({ client_id: conf, redirect_uri: "https://evil.example/cb" }), cookie(adminRaw));
check("登録外の redirect_uri には戻さない", res.status === 400 && !res.headers.get("location"));

res = await get(authorizeQuery({ client_id: "nope" }), cookie(adminRaw));
check("未登録のクライアントはエラー画面", res.status === 400);

// ---- 管理画面 ----
res = await get("/admin/", cookie(adminRaw));
check("管理者は管理画面を開ける", res.status === 200 && (await res.text()).includes("テスト用サービス"));
res = await get("/admin/", cookie(otherRaw));
check("管理者以外には管理画面を見せない", res.status === 404);
res = await postForm("/admin/clients", { csrf: "csrf-admin", name: "x", redirect_uris: "javascript:alert(1)", client_type: "confidential" }, cookie(adminRaw));
check("不正な戻り先 URL を登録させない", res.status === 400);

res = await get("/account", cookie(adminRaw));
html = await res.text();
check("アカウント画面に許可したサービスが出る", res.status === 200 && html.includes("テスト用サービス"));

// ---- 全体のサーバー(Discord に問い合わせる) ----
sql(`INSERT INTO settings (key, value) VALUES ('guild_id', '123456789012345678')`);
res = await get(authorizeQuery({ client_id: conf }), cookie(otherRaw));
check("Discord のトークンが無効ならログインし直させる", res.status === 302 && res.headers.get("location").startsWith("/login"));
res = await get("/account", cookie(otherRaw));
check("無効になったセッションは消す", res.status === 302);
sql(`DELETE FROM settings`);

// ---- ログアウト ----
res = await get(`/logout?client_id=${conf}&post_logout_redirect_uri=${encodeURIComponent("http://localhost:9999/")}&state=bye`, cookie(adminRaw));
check("ログアウト後に登録済みの URL へ戻す", res.status === 302 && res.headers.get("location") === "http://localhost:9999/?state=bye");
res = await get(`/logout?client_id=${conf}&post_logout_redirect_uri=${encodeURIComponent("https://evil.example/")}`);
check("登録外の URL には戻さない", res.headers.get("location") === "/");
res = await get("/account", cookie(adminRaw));
check("ログアウトでセッションが消える", res.status === 302);

console.log(failures ? `\n${failures} 件失敗` : "\nすべて通過");
process.exit(failures ? 1 : 0);
