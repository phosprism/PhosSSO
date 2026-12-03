// 同意画面の「許可」の前に、Cloudflare Turnstile で人による操作かを確かめる。
// TURNSTILE_SITE_KEY と TURNSTILE_SECRET_KEY の両方があるときだけ使う(ローカル開発では省ける)。

import type { Env } from "./env";

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
/** 同意画面のウィジェットに付ける action。ほかの画面で取ったトークンを通さないために確かめる */
export const TURNSTILE_ACTION = "consent";

export function turnstileSiteKey(env: Env): string | null {
  return env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY ? env.TURNSTILE_SITE_KEY : null;
}

export type TurnstileResult = "ok" | "failed" | "unavailable";

/** トークンを Cloudflare に送って確かめる。トークンは1回しか使えない */
export async function verifyTurnstile(env: Env, token: unknown, remoteIp: string | null): Promise<TurnstileResult> {
  if (typeof token !== "string" || !token || token.length > 2048) return "failed";
  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY ?? "", response: token });
  if (remoteIp) body.set("remoteip", remoteIp);
  let res: Response;
  try {
    res = await fetch(SITEVERIFY, { method: "POST", body, signal: AbortSignal.timeout(5000) });
  } catch (e) {
    console.error(`Turnstile siteverify failed: ${e instanceof Error ? e.message : e}`);
    return "unavailable";
  }
  if (!res.ok) {
    console.error(`Turnstile siteverify ${res.status}`);
    return "unavailable";
  }
  const data = (await res.json().catch(() => ({}))) as { success?: boolean; action?: string; "error-codes"?: string[] };
  if (data.success !== true) {
    // シークレットの誤りなど、こちらの設定の問題は失敗ではなく使えない扱いにする
    const codes = data["error-codes"] ?? [];
    if (codes.some((c) => c === "missing-input-secret" || c === "invalid-input-secret" || c === "internal-error")) {
      console.error(`Turnstile siteverify error: ${codes.join(",")}`);
      return "unavailable";
    }
    return "failed";
  }
  if (data.action !== undefined && data.action !== "" && data.action !== TURNSTILE_ACTION) return "failed";
  return "ok";
}
