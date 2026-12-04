// design.md の値をそのまま使う。値を増やすときは design.md も直す。
export const CSS_VERSION = "13";

export const css = /* css */ `
:root {
  --bg: #0b0d12;
  --card: #12151c;
  --raised: #1a1e27;
  --line: rgba(238, 240, 245, 0.08);
  --line-strong: rgba(238, 240, 245, 0.14);
  --text: #eef0f5;
  --text-2: #a3a9b8;
  --muted: #7a8296;
  --accent: #f0b45a;
  --accent-hover: #f4c277;
  --on-accent: #1a1206;
  --ok: #4cc38a;
  --ng: #e5484d;
  --ray-guild: #f0b45a;
  --ray-role: #5ec2b7;
  --ray-user: #e88fa0;
  --ease: cubic-bezier(0.22, 1, 0.36, 1);
  --sans: "IBM Plex Sans JP", system-ui, -apple-system, "Hiragino Sans", sans-serif;
  --mono: "IBM Plex Mono", ui-monospace, "SFMono-Regular", Menlo, monospace;
  color-scheme: dark;
}

*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; }
body {
  background: var(--bg);
  color: var(--text);
  font: 400 15px/1.7 var(--sans);
  -webkit-font-smoothing: antialiased;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}
a { color: inherit; }
img { display: block; }
.mono { font-family: var(--mono); font-size: 13px; }
.num { font-variant-numeric: tabular-nums; }
.muted { color: var(--muted); }
.text-2 { color: var(--text-2); }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

/* 枠 */
.shell { width: 100%; max-width: 1120px; margin: 0 auto; padding: 0 32px; }
.site-header { height: 64px; display: flex; align-items: center; justify-content: space-between; gap: 24px; }
.brand { display: inline-flex; align-items: center; gap: 8px; text-decoration: none; font-weight: 500; font-size: 17px; letter-spacing: 0.01em; }
.brand-mark { width: 24px; height: 24px; object-fit: contain; }
.brand-sso { color: var(--accent); }
.nav { display: flex; align-items: center; gap: 4px; }
.nav-link { height: 32px; display: inline-flex; align-items: center; gap: 8px; padding: 0 12px; border-radius: 8px; color: var(--text-2); text-decoration: none; font-size: 14px; transition: background-color 140ms var(--ease), color 140ms var(--ease); }
.nav-link:hover { background: var(--raised); color: var(--text); }
.nav-link[aria-current="page"] { color: var(--text); }
.nav-avatar { width: 20px; height: 20px; border-radius: 50%; }
main { flex: 1; }
.site-footer { border-top: 1px solid var(--line); margin-top: 64px; }
.site-footer .shell { height: 64px; display: flex; align-items: center; justify-content: space-between; color: var(--muted); font-size: 13px; }

/* 文字 */
h1, h2, h3 { margin: 0; font-weight: 500; text-wrap: balance; word-break: auto-phrase; }
.title-xl { font-size: 40px; line-height: 1.25; letter-spacing: -0.01em; }
.title { font-size: 28px; line-height: 1.3; }
.h2 { font-size: 20px; line-height: 1.4; }
.lead { text-wrap: pretty; word-break: auto-phrase; font-size: 17px; line-height: 1.8; color: var(--text-2); max-width: 36rem; margin: 16px 0 0; }
p { margin: 0; }
.prose p + p { margin-top: 12px; }
.prose { color: var(--text-2); }
.prose strong { color: var(--text); font-weight: 500; }
.label { font-size: 13px; color: var(--muted); }

/* ボタン */
.btn {
  height: 44px; padding: 0 20px; border-radius: 8px; border: 1px solid transparent;
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  font: 500 15px/1 var(--sans); text-decoration: none; cursor: pointer; white-space: nowrap;
  transition: background-color 140ms var(--ease), border-color 140ms var(--ease), color 140ms var(--ease), transform 140ms var(--ease);
}
.btn:active { transform: scale(0.98); }
.btn-primary { background: var(--accent); color: var(--on-accent); }
.btn-primary:hover { background: var(--accent-hover); }
.btn-secondary { background: var(--raised); color: var(--text); border-color: var(--line-strong); }
.btn-secondary:hover { background: #222733; }
.btn-ghost { background: transparent; color: var(--text-2); }
.btn-ghost:hover { background: var(--raised); color: var(--text); }
.btn-danger { background: var(--raised); color: var(--ng); border-color: var(--line-strong); }
.btn-danger:hover { background: #2a1d21; }
.btn-sm { height: 32px; padding: 0 12px; font-size: 14px; }
.actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 32px; }
.btn:disabled { opacity: 0.4; cursor: not-allowed; pointer-events: none; }
.human-check { display: grid; gap: 8px; margin-top: 32px; }
.human-check + .actions { margin-top: 20px; }
.cf-turnstile { min-height: 65px; }
.auto-note { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; margin-top: 20px; font-size: 14px; color: var(--text-2); }
/* 送信中のボタン。文字を隠して、白い点が3つ順に明るくなる */
.btn { position: relative; }
.btn-dots { display: none; position: absolute; inset: 0; align-items: center; justify-content: center; gap: 6px; }
.btn-dots i { width: 6px; height: 6px; border-radius: 50%; background: #fff; opacity: 0.5; animation: btn-dot 1.2s var(--ease) infinite; }
.btn-dots i:nth-child(2) { animation-delay: 0.15s; }
.btn-dots i:nth-child(3) { animation-delay: 0.3s; }
.btn[data-loading] { pointer-events: none; }
.btn[data-loading] .btn-label { visibility: hidden; }
.btn[data-loading] .btn-dots { display: flex; }
@keyframes btn-dot { 0%, 80%, 100% { opacity: 0.5; transform: scale(0.8); } 40% { opacity: 1; transform: scale(1); } }
@media (prefers-reduced-motion: reduce) { .btn-dots i { animation: none; opacity: 0.9; transform: none; } }
.auto-note + .actions { margin-top: 20px; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
form.inline { display: inline; margin: 0; }

/* トップ */
.home { padding: 48px 0; }
.home-guest { max-width: 40rem; padding: 96px 0; }
.services { list-style: none; margin: 32px 0 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px; }
.service { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 20px 24px; background: var(--card); border: 1px solid var(--line); border-radius: 14px; color: var(--text); text-decoration: none; transition: border-color 140ms var(--ease), background 140ms var(--ease); }
.service:hover { background: var(--raised); border-color: var(--line-strong); }
.service svg { color: var(--muted); flex: none; }
.service-name { display: block; font-size: 16px; font-weight: 500; }
.service-host { display: block; margin-top: 4px; font: 400 13px/1.5 var(--mono); color: var(--muted); }
.members-note { margin-top: 24px; padding: 12px 16px; border: 1px solid var(--line-strong); border-radius: 8px; background: var(--raised); font-size: 15px; color: var(--text); max-width: 36rem; word-break: auto-phrase; text-wrap: pretty; }

/* 通行証 */
.pass {
  position: relative; width: 100%; max-width: 440px; margin-left: auto;
  background: var(--card); border: 1px solid var(--line-strong); border-radius: 16px;
  box-shadow: 0 24px 48px rgba(0, 0, 0, 0.35);
  animation: rise 360ms var(--ease) both;
}
@keyframes rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .pass { animation: none; } .btn:active { transform: none; } }
.pass-top { display: flex; align-items: center; gap: 8px; padding: 16px 24px; border-bottom: 1px solid var(--line); font-size: 13px; color: var(--text-2); }
.pass-mark { width: 18px; height: 18px; object-fit: contain; opacity: 0.9; }
.pass-top .mono { margin-left: auto; color: var(--muted); font-size: 12px; }
.pass-who { display: flex; align-items: center; gap: 16px; padding: 24px; }
.avatar { width: 48px; height: 48px; border-radius: 50%; background: var(--raised); flex: none; }
.avatar-empty { display: grid; place-items: center; color: var(--muted); border: 1px dashed var(--line-strong); background: transparent; }
.pass-name { font-size: 20px; line-height: 1.3; font-weight: 500; }
.pass-id { color: var(--muted); font-size: 12px; margin-top: 4px; }
.pass-cut { position: relative; height: 1px; margin: 0 24px; border-top: 1px dashed var(--line-strong); }
.pass-cut::before, .pass-cut::after {
  content: ""; position: absolute; top: -9px; width: 16px; height: 16px; border-radius: 50%;
  background: var(--bg); border: 1px solid var(--line-strong);
}
.pass-cut::before { left: -33px; clip-path: inset(0 0 0 50%); }
.pass-cut::after { right: -33px; clip-path: inset(0 50% 0 0); }
.pass-dest { padding: 20px 24px 8px; }
.pass-dest-name { font-size: 20px; line-height: 1.4; font-weight: 500; margin-top: 2px; overflow-wrap: anywhere; }
.pass-checks { list-style: none; margin: 0; padding: 8px 24px 16px; }
.pass-checks li { display: grid; grid-template-columns: 16px minmax(0, 1fr) 16px; gap: 12px; align-items: center; min-height: 40px; border-top: 1px solid var(--line); font-size: 14px; }
.pass-checks li:first-child { border-top: 0; }
.pass-checks .note { display: block; font-size: 12px; color: var(--muted); line-height: 1.5; }
.ray { display: block; width: 16px; height: 2px; border-radius: 1px; }
.ray-guild { background: var(--ray-guild); }
.ray-role { background: var(--ray-role); }
.ray-user { background: var(--ray-user); }
.ray-none { background: var(--muted); }
.st-ok { color: var(--ok); }
.st-ng { color: var(--ng); }
.st-idle { color: var(--muted); }
.pass-rows { margin: 0; padding: 8px 24px 16px; }
.pass-rows div { display: flex; justify-content: space-between; gap: 16px; min-height: 40px; align-items: center; border-top: 1px solid var(--line); font-size: 14px; }
.pass-rows div:first-child { border-top: 0; }
.pass-rows dt { color: var(--text-2); }
.pass-rows dd { margin: 0; }
.pass-foot { display: flex; align-items: center; justify-content: space-between; padding: 16px 24px; border-top: 1px solid var(--line); }
.stamp { display: inline-flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 500; }
.stamp-ok { color: var(--accent); }
.stamp-ng { color: var(--ng); }
.stamp-idle { color: var(--text-2); }
.pass-foot .mono { color: var(--muted); font-size: 12px; }

/* 2列の画面(同意、拒否、アカウント) */
.split { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 440px); gap: 64px; align-items: start; padding: 64px 0 0; }
.split .pass { margin-left: 0; }
.share-list { list-style: none; margin: 24px 0 0; padding: 0; border-top: 1px solid var(--line); }
.share-list li { display: flex; gap: 12px; align-items: flex-start; padding: 12px 0; border-bottom: 1px solid var(--line); }
.share-list li svg { flex: none; margin-top: 4px; color: var(--muted); }
.share-list .sub { display: block; font-size: 13px; color: var(--muted); }
.fineprint { margin-top: 16px; font-size: 13px; color: var(--muted); }

/* 表 */
.table-wrap { border: 1px solid var(--line); border-radius: 14px; overflow-x: auto; background: var(--card); }
table { width: 100%; border-collapse: collapse; font-size: 14px; }
th { text-align: left; font-weight: 400; color: var(--muted); font-size: 13px; padding: 12px 16px; border-bottom: 1px solid var(--line); white-space: nowrap; }
td { padding: 12px 16px; border-bottom: 1px solid var(--line); vertical-align: middle; }
tr:last-child td { border-bottom: 0; }
tbody tr { transition: background-color 140ms var(--ease); }
tbody tr:hover { background: rgba(238, 240, 245, 0.02); }
td a { text-decoration: none; }
td a:hover { text-decoration: underline; text-underline-offset: 3px; }
.empty { padding: 32px 16px; color: var(--muted); text-align: center; font-size: 14px; }
.dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 8px; vertical-align: 1px; }
.dot-ok { background: var(--ok); }
.dot-ng { background: var(--ng); }
.dot-idle { background: var(--muted); }

/* 管理画面 */
.page-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; padding: 48px 0 24px; }
.page-head p { color: var(--text-2); margin-top: 8px; }
.block { margin-top: 40px; }
.block-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 24px; }
.form { display: grid; gap: 20px; }
.field { display: grid; gap: 8px; }
.field > label, .field > .field-label { font-size: 14px; color: var(--text-2); }
.hint { font-size: 13px; color: var(--muted); }
.input, .textarea, select.input {
  width: 100%; background: var(--raised); color: var(--text); border: 1px solid var(--line-strong); border-radius: 8px;
  font: 400 14px/1.6 var(--sans); padding: 8px 12px; transition: border-color 140ms var(--ease);
}
.input { height: 40px; }
.textarea { min-height: 96px; resize: vertical; font-family: var(--mono); font-size: 13px; }
.input:hover, .textarea:hover { border-color: rgba(238, 240, 245, 0.22); }
.input:focus, .textarea:focus { outline: none; border-color: var(--accent); }
.grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
.choice { display: flex; gap: 12px; align-items: flex-start; padding: 12px 16px; border: 1px solid var(--line-strong); border-radius: 8px; background: var(--raised); cursor: pointer; }
.choice input { margin-top: 6px; accent-color: var(--accent); }
.choice .sub { display: block; font-size: 13px; color: var(--muted); }
.choices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.check-line { display: flex; gap: 8px; align-items: center; font-size: 14px; color: var(--text-2); }
.check-line input { accent-color: var(--accent); }
.form-foot { display: flex; gap: 12px; justify-content: flex-end; border-top: 1px solid var(--line); padding-top: 20px; }
.secret-box { display: grid; gap: 12px; padding: 20px; border: 1px solid rgba(240, 180, 90, 0.35); border-radius: 14px; background: #17140f; }
.secret-box .h2 { font-size: 15px; }
.copy { width: 100%; background: var(--bg); border: 1px solid var(--line-strong); color: var(--text); border-radius: 8px; padding: 10px 12px; font: 400 13px/1.5 var(--mono); }
.kv { display: grid; grid-template-columns: 160px minmax(0, 1fr); gap: 12px 24px; font-size: 14px; align-items: baseline; }
.kv dt { color: var(--muted); }
.kv dd { margin: 0; overflow-wrap: anywhere; }
.danger-zone { border-color: rgba(229, 72, 77, 0.25); }
.flash { padding: 12px 16px; border-radius: 8px; background: var(--raised); border: 1px solid var(--line-strong); font-size: 14px; margin-top: 24px; }
.flash-ng { color: var(--ng); }
.subnav { display: flex; gap: 4px; padding-top: 32px; border-bottom: 1px solid var(--line); }
.subnav-link { padding: 8px 12px; margin-bottom: -1px; font-size: 14px; color: var(--text-2); text-decoration: none; border-bottom: 2px solid transparent; transition: color 140ms var(--ease), border-color 140ms var(--ease); }
.subnav-link:hover { color: var(--text); }
.subnav-link[aria-current="page"] { color: var(--text); border-bottom-color: var(--text); }
.subnav + .page-head { padding-top: 32px; }
.search { display: flex; gap: 12px; max-width: 560px; }
.search .input { flex: 1; }
.user-cell { display: inline-flex; align-items: center; gap: 12px; color: var(--text); }
.user-handle { display: block; font-size: 12px; }
.user-head { display: flex; align-items: center; gap: 16px; }
.avatar-sm { width: 28px; height: 28px; }
.table-note { margin-top: 12px; }
.cell-action { text-align: right; width: 1%; white-space: nowrap; }
.op-row { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; }
.op-row + .op-row, .op-row + .op-gap { margin-top: 12px; }
.op-row p { flex: 1; min-width: 240px; }
.tag { display: inline-block; padding: 0 8px; border-radius: 6px; background: var(--raised); border: 1px solid var(--line); font-size: 12px; color: var(--text-2); line-height: 22px; }

/* 開発者向け */
.doc { max-width: 760px; padding-top: 48px; }
.doc h2 { font-size: 20px; margin: 48px 0 12px; }
.doc h3 { font-size: 15px; margin: 24px 0 8px; }
.doc p, .doc li { color: var(--text-2); }
.doc ol, .doc ul { padding-left: 20px; margin: 12px 0 0; }
.doc li + li { margin-top: 8px; }
.doc code { font-family: var(--mono); font-size: 13px; background: var(--raised); border: 1px solid var(--line); border-radius: 6px; padding: 1px 6px; color: var(--text); }
pre { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 16px 20px; overflow-x: auto; font: 400 13px/1.7 var(--mono); color: var(--text); margin: 16px 0 0; }
pre code, .doc pre code { background: none; border: 0; padding: 0; border-radius: 0; color: inherit; }
.doc .table-wrap { margin-top: 16px; }
.code-block { margin-top: 16px; border: 1px solid var(--line); border-radius: 14px; background: var(--card); overflow: hidden; }
.code-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 8px 8px 20px; border-bottom: 1px solid var(--line); }
.code-block pre { margin: 0; border: 0; border-radius: 0; }
.prompt-box { max-height: 360px; }
[data-copy][data-state="done"] { color: var(--ok); }
.copy-field { display: flex; align-items: center; gap: 8px; min-width: 0; background: var(--bg); border: 1px solid var(--line-strong); border-radius: 8px; padding: 4px 4px 4px 12px; }
.kv .copy-field { background: var(--raised); }
.copy-value { flex: 1; min-width: 0; font: 400 13px/1.5 var(--mono); color: var(--text); overflow-x: auto; white-space: nowrap; scrollbar-width: none; }
.copy-btn { flex: none; }
.secret-box .code-block { margin-top: 0; background: var(--bg); }
.logo-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin: 16px 0 0; }
.logo-tile { margin: 0; border: 1px solid var(--line); border-radius: 14px; overflow: hidden; display: grid; grid-template-rows: 112px auto; }
.logo-tile img { place-self: center; width: auto; max-width: 80%; }
.logo-tile-dark { background: var(--card); }
.logo-tile-light { background: #f5f7fa; }
.logo-tile figcaption { display: flex; flex-wrap: wrap; white-space: nowrap; gap: 12px; padding: 12px 16px; font-size: 13px; color: var(--text-2); background: var(--card); border-top: 1px solid var(--line); }
.logo-tile figcaption a { color: var(--text); }

@media (max-width: 880px) {
  .shell { padding: 0 20px; }
  .split { grid-template-columns: minmax(0, 1fr); gap: 40px; }
  .home-guest { padding: 48px 0; }
  .pass { margin-left: 0; }
  .title-xl { font-size: 32px; }
  .grid-2, .choices, .logo-grid { grid-template-columns: minmax(0, 1fr); }
  .kv { grid-template-columns: minmax(0, 1fr); gap: 4px; }
  .kv dd { margin-bottom: 12px; }
  .page-head { flex-direction: column; align-items: flex-start; }
  .nav-label { display: none; }
}
`;
