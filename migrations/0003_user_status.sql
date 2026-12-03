-- 管理者がユーザーの利用を止められるようにする
ALTER TABLE users ADD COLUMN disabled_at INTEGER;            -- 止めた日時。NULL なら利用できる
ALTER TABLE users ADD COLUMN disabled_note TEXT NOT NULL DEFAULT '';  -- 止めた理由(管理者向けのメモ)
