-- Discord のサーバー参加確認の結果を短い間だけ保存する。
-- 同意画面の GET と「許可」の POST で同じ確認を2回すると、Discord のレート制限(429)にかかるため。
-- セッションごとに持ち、セッションが消えれば一緒に消える。

CREATE TABLE membership_cache (
  session_id TEXT NOT NULL REFERENCES sessions(id_hash) ON DELETE CASCADE,
  guild_id TEXT NOT NULL,
  roles TEXT,                        -- 参加していればロール ID の JSON 配列、参加していなければ NULL
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (session_id, guild_id)
);
CREATE INDEX membership_cache_expires ON membership_cache(expires_at);
