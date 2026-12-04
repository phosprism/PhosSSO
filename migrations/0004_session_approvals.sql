-- PhosSSO のセッションごとに、どのサービスへの「許可」を押したかを持つ。
-- 同意済みのサービスでも、PhosSSO にログインし直したあとの最初の1回は同意画面を出すため。
-- セッションが消えれば(ログアウト、期限切れ)一緒に消える。

CREATE TABLE session_approvals (
  session_id TEXT NOT NULL REFERENCES sessions(id_hash) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  approved_at INTEGER NOT NULL,
  PRIMARY KEY (session_id, client_id)
);
