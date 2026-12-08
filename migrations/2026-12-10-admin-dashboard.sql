-- ─────────────────────────────────────────────────────────────────────────────
-- Admin dashboard: account bans, soft delete e trilha de auditoria.
-- Additive only — nenhuma coluna existente é alterada ou removida.
-- ─────────────────────────────────────────────────────────────────────────────

-- Banimento em nível de conta (diferente do ban de grupo em group_members.is_banned).
alter table profiles add column if not exists banned_until timestamptz;
alter table profiles add column if not exists ban_reason text;
alter table profiles add column if not exists banned_by text references profiles(id) on delete set null;

create index if not exists profiles_banned_until_idx on profiles (banned_until) where banned_until is not null;

-- Soft delete: preserva histórico (xp_ledger, focus_sessions etc.) e permite restore.
alter table profiles add column if not exists deleted_at timestamptz;
alter table profiles add column if not exists deleted_by text references profiles(id) on delete set null;

create index if not exists profiles_deleted_at_idx on profiles (deleted_at) where deleted_at is not null;

-- Trilha de auditoria: qual admin fez o quê, com quem e quando.
create table if not exists admin_audit_log (
  id bigserial primary key,
  admin_id text not null references profiles(id) on delete cascade,
  action text not null,
  target_type text not null check (target_type in ('user', 'group')),
  target_id text not null,
  details jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_log_created_idx on admin_audit_log (created_at desc);
create index if not exists admin_audit_log_admin_idx on admin_audit_log (admin_id, created_at desc);
create index if not exists admin_audit_log_target_idx on admin_audit_log (target_type, target_id);
