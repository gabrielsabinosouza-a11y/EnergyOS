-- Phase 2: task sharing (friend/group collaborators) and comments.
-- Sharing is opt-in: tasks stay private until an owner creates a share row.

create table if not exists task_shares (
  id bigserial primary key,
  owner_id text not null references profiles(id) on delete cascade,
  resource_type text not null check (resource_type in ('plan', 'series')),
  resource_id bigint not null check (resource_id > 0),
  target_type text not null check (target_type in ('friend', 'group')),
  target_id text not null,
  role text not null check (role in ('VIEWER', 'COMMENTER', 'EDITOR')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, resource_type, resource_id, target_type, target_id)
);

create index if not exists task_shares_recipient_idx
  on task_shares(target_type, target_id, owner_id);

create table if not exists task_comments (
  id bigserial primary key,
  owner_id text not null references profiles(id) on delete cascade,
  resource_type text not null check (resource_type in ('plan', 'series')),
  resource_id bigint not null check (resource_id > 0),
  author_id text not null references profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists task_comments_resource_idx
  on task_comments(owner_id, resource_type, resource_id, created_at, id);
create index if not exists task_comments_author_idx
  on task_comments(author_id);
