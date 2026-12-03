import { afterEach, describe, expect, it, vi } from "vitest";
import { DiscordRateLimitError, fetchMemberRoles, RATE_LIMIT_MAX_WAIT_MS } from "../src/discord";

const GUILD = "100000000000000099"; // テスト用の値

const rateLimited = (seconds: number) =>
  new Response(JSON.stringify({ message: "You are being rate limited.", retry_after: seconds, global: false }), {
    status: 429,
    headers: { "retry-after": String(seconds), "content-type": "application/json" },
  });
const member = (roles: string[]) => new Response(JSON.stringify({ roles }), { status: 200 });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("fetchMemberRoles のレート制限", () => {
  it("retry-after のとおりに待ってからやり直す", async () => {
    vi.useFakeTimers();
    const f = vi.fn().mockResolvedValueOnce(rateLimited(1.5)).mockResolvedValueOnce(member(["r1"]));
    vi.stubGlobal("fetch", f);

    const p = fetchMemberRoles("tok", GUILD);
    await vi.advanceTimersByTimeAsync(1499);
    expect(f).toHaveBeenCalledTimes(1); // retry-after より早くはやり直さない
    await vi.advanceTimersByTimeAsync(1);
    await expect(p).resolves.toEqual(["r1"]);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("待てないほど長い retry-after なら、待たずに DiscordRateLimitError を投げる", async () => {
    const f = vi.fn().mockResolvedValue(rateLimited(30));
    vi.stubGlobal("fetch", f);
    const started = Date.now();
    const err = await fetchMemberRoles("tok", GUILD).catch((e) => e);
    expect(err).toBeInstanceOf(DiscordRateLimitError);
    expect(err.retryAfterMs).toBe(30000);
    expect(f).toHaveBeenCalledTimes(1);
    expect(Date.now() - started).toBeLessThan(500);
  });

  it("待つ時間の合計が上限を超えるなら、そこであきらめる", async () => {
    vi.useFakeTimers();
    const wait = RATE_LIMIT_MAX_WAIT_MS / 1000; // 1回なら待てるが、2回は上限を超える
    const f = vi.fn().mockImplementation(async () => rateLimited(wait));
    vi.stubGlobal("fetch", f);
    const p = fetchMemberRoles("tok", GUILD).catch((e) => e);
    await vi.advanceTimersByTimeAsync(RATE_LIMIT_MAX_WAIT_MS);
    const err = await p;
    expect(err).toBeInstanceOf(DiscordRateLimitError);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("retry-after ヘッダーがなければ本文の retry_after を使う", async () => {
    vi.useFakeTimers();
    const noHeader = new Response(JSON.stringify({ retry_after: 0.4, global: false }), { status: 429 });
    const f = vi.fn().mockResolvedValueOnce(noHeader).mockResolvedValueOnce(member([]));
    vi.stubGlobal("fetch", f);
    const p = fetchMemberRoles("tok", GUILD);
    await vi.advanceTimersByTimeAsync(400);
    await expect(p).resolves.toEqual([]);
  });
});

describe("fetchMemberRoles のエラーメッセージ", () => {
  it("1行目の先頭にステータスと retry-after があり、サーバー ID は含まない", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(rateLimited(30)));
    const err = (await fetchMemberRoles("tok", GUILD).catch((e) => e)) as Error;
    const first = err.message.split("\n")[0]!;
    expect(first).toMatch(/^Discord API 429 rate limited \(retry-after=30\.00s, global=false\)/);
    expect(err.message).not.toContain(GUILD);
  });

  it("429 以外の失敗もステータスを先頭に置く", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("upstream error", { status: 503, headers: { "retry-after": "2" } })));
    const err = (await fetchMemberRoles("tok", GUILD).catch((e) => e)) as Error;
    expect(err.message).toBe("Discord API 503 (retry-after=2s) GET /users/@me/guilds/:guild/member: upstream error");
  });

  it("参加していなければ null(404)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"code":10004}', { status: 404 })));
    await expect(fetchMemberRoles("tok", GUILD)).resolves.toBeNull();
  });
});
