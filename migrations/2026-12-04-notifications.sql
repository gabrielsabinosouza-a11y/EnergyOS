create table if not exists notifications (
  id bigserial primary key,
  user_id text not null references profiles(id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  data jsonb not null default '{}'::jsonb,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  dismissed_at timestamptz,
  unique (user_id, idempotency_key)
);

create index if not exists notifications_user_created_idx
  on notifications (user_id, created_at desc, id desc)
  where dismissed_at is null;

create index if not exists notifications_user_unread_idx
  on notifications (user_id, created_at desc)
  where read_at is null and dismissed_at is null;
