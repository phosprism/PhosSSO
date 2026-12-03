import type { FC } from "hono/jsx";
import type { CheckKind } from "../policy";
import { IconCheck, IconMinus, IconUser, IconX } from "./icons";

export type PassCheck = {
  kind: CheckKind | "none";
  label: string;
  state: "ok" | "ng" | "idle";
  note?: string;
};

export type PassProps = {
  holder: { name: string; id: string; avatar: string } | null;
  destination: string;
  destinationLabel?: string;
  checks?: PassCheck[];
  rows?: { term: string; value: any }[];
  stamp: { text: string; tone: "ok" | "ng" | "idle" };
  footnote?: string;
};

const StateIcon: FC<{ state: PassCheck["state"] }> = ({ state }) =>
  state === "ok" ? (
    <span class="st-ok">
      <IconCheck label="満たしている" />
    </span>
  ) : state === "ng" ? (
    <span class="st-ng">
      <IconX label="満たしていない" />
    </span>
  ) : (
    <span class="st-idle">
      <IconMinus label="判定しない" />
    </span>
  );

/** 通行証。design.md の「見せ場」。色はここにだけ集める */
export const Pass: FC<PassProps> = ({ holder, destination, destinationLabel = "行き先", checks, rows, stamp, footnote }) => (
  <article class="pass" aria-label="通行証">
    <header class="pass-top">
      <img class="pass-mark" src="/brand/phosprism-mark-white.svg" alt="" width="18" height="18" />
      <span>通行証</span>
      <span class="mono">sso.phosprism.com</span>
    </header>
    <div class="pass-who">
      {holder ? (
        <img class="avatar" src={holder.avatar} alt="" width="48" height="48" />
      ) : (
        <span class="avatar avatar-empty">
          <IconUser />
        </span>
      )}
      <div>
        <div class="pass-name">{holder ? holder.name : "あなたの Discord アカウント"}</div>
        <div class="pass-id mono num">{holder ? holder.id : "Discord ユーザー ID"}</div>
      </div>
    </div>
    <div class="pass-cut" aria-hidden="true" />
    <div class="pass-dest">
      <div class="label">{destinationLabel}</div>
      <div class="pass-dest-name">{destination}</div>
    </div>
    {checks && (
      <ul class="pass-checks">
        {checks.length === 0 ? (
          <li>
            <span class="ray ray-none" />
            <span>
              追加の条件なし
              <span class="note">Discord でログインできれば入れます</span>
            </span>
            <StateIcon state="idle" />
          </li>
        ) : (
          checks.map((c) => (
            <li>
              <span class={`ray ray-${c.kind}`} />
              <span>
                {c.label}
                {c.note && <span class="note mono">{c.note}</span>}
              </span>
              <StateIcon state={c.state} />
            </li>
          ))
        )}
      </ul>
    )}
    {rows && (
      <dl class="pass-rows">
        {rows.map((r) => (
          <div>
            <dt>{r.term}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
    )}
    <footer class="pass-foot">
      <span class={`stamp stamp-${stamp.tone}`}>
        {stamp.tone === "ok" ? <IconCheck /> : stamp.tone === "ng" ? <IconX /> : <IconMinus />}
        {stamp.text}
      </span>
      {footnote && <span class="mono num">{footnote}</span>}
    </footer>
  </article>
);

const fmt = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
const fmtDate = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" });

export const formatTime = (unix: number) => fmt.format(new Date(unix * 1000));
export const formatDate = (unix: number) => fmtDate.format(new Date(unix * 1000));
