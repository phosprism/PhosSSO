import type { FC } from "hono/jsx";
import type { UserRow } from "../env";
import { avatarUrl, displayName } from "../discord";
import { CSS_VERSION } from "../styles";
import { PrismMark } from "./icons";

export type LayoutProps = {
  title: string;
  user?: UserRow | null;
  admin?: boolean;
  current?: "docs" | "admin" | "account";
  children?: any;
};

export const Layout: FC<LayoutProps> = ({ title, user, admin, current, children }) => (
  <html lang="ja">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{title === "PhosSSO" ? title : `${title} | PhosSSO`}</title>
      <meta name="description" content="Discord のアカウントで Phosprism のサービスにログインするための窓口" />
      <meta name="theme-color" content="#0b0d12" />
      <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono&family=IBM+Plex+Sans+JP:wght@400;500&display=swap"
      />
      <link rel="stylesheet" href={`/assets/app.css?v=${CSS_VERSION}`} />
    </head>
    <body>
      <header class="shell site-header">
        <a class="brand" href="/">
          <PrismMark />
          PhosSSO
        </a>
        <nav class="nav" aria-label="メイン">
          <a class="nav-link" href="/docs" aria-current={current === "docs" ? "page" : undefined}>
            開発者向け
          </a>
          {admin && (
            <a class="nav-link" href="/admin" aria-current={current === "admin" ? "page" : undefined}>
              管理
            </a>
          )}
          {user ? (
            <a class="nav-link" href="/account" aria-current={current === "account" ? "page" : undefined}>
              <img class="nav-avatar" src={avatarUrl(user, 64)} alt="" width="20" height="20" />
              <span class="nav-label">{displayName(user)}</span>
            </a>
          ) : (
            <a class="btn btn-secondary btn-sm" href="/login?return_to=/account">
              ログイン
            </a>
          )}
        </nav>
      </header>
      <main>{children}</main>
      <footer class="site-footer">
        <div class="shell">
          <span class="mono">sso.phosprism.com</span>
          <span>Phosprism</span>
        </div>
      </footer>
    </body>
  </html>
);
