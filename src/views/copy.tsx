import type { FC } from "hono/jsx";
import { IconCopy } from "./icons";

// コピーボタンは /assets/copy.js が data-copy を見て動かす。スクリプトが動かなければボタンは hidden のまま

export const CopyButton: FC<{ target: string; label: string }> = ({ target, label }) => (
  <button class="btn btn-ghost btn-sm copy-btn" type="button" data-copy={target} aria-label={`${label}をコピー`} hidden>
    <IconCopy />
    <span data-copy-label>コピー</span>
  </button>
);

/** 1行の値とコピーボタン */
export const CopyValue: FC<{ id: string; value: string; label: string }> = ({ id, value, label }) => (
  <div class="copy-field">
    <code id={id} class="copy-value">
      {value}
    </code>
    <CopyButton target={id} label={label} />
  </div>
);

/** 見出し付きのコードブロックとコピーボタン */
export const CopyBlock: FC<{ id: string; title: string; text: string; class?: string }> = ({ id, title, text, class: cls }) => (
  <div class="code-block">
    <div class="code-head">
      <span class="mono muted">{title}</span>
      <CopyButton target={id} label={title} />
    </div>
    <pre class={cls}>
      <code id={id}>{text}</code>
    </pre>
  </div>
);
