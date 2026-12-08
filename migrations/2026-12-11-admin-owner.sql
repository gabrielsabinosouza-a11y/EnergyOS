-- ─────────────────────────────────────────────────────────────────────────────
-- Admin panel hardening: Owner role, delete approval requests, owner protection.
-- Additive only — nenhuma coluna/tabela existente é removida.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1) Novo papel 'owner' (acima de admin). A constraint original era inline.
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles
  add constraint profiles_role_check check (role in ('user', 'admin', 'owner'));

-- 2) Pedidos de exclusão: admin solicita, owner aprova. Expira em 72h.
create table if not exists admin_delete_requests (
  id bigserial primary key,
  target_profile_id text not null references profiles(id) on delete cascade,
  requested_by text not null references profiles(id) on delete cascade,
  reason text not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by text references profiles(id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '72 hours'
);

-- Um pedido pendente por usuário alvo (duplicados bloqueados).
create unique index if not exists admin_delete_requests_pending_uidx
  on admin_delete_requests (target_profile_id) where status = 'pending';
create index if not exists admin_delete_requests_status_idx
  on admin_delete_requests (status, created_at desc);

-- 3) Regra de banco: o perfil owner nunca pode ser rebaixado, banido ou
--    soft-deleted — mesmo que uma rota ou script tente.
create or replace function admin_protect_owner_profile() returns trigger as $$
begin
  if old.role = 'owner' then
    if new.role is distinct from 'owner' then
      raise exception 'O papel owner não pode ser alterado.';
    end if;
    if new.deleted_at is not null then
      raise exception 'A conta owner não pode ser excluída.';
    end if;
    if new.banned_until is not null and new.banned_until > now() then
      raise exception 'A conta owner não pode ser banida.';
    end if;
  end if;
  return new;
end;
$$ language plpgsql;

drop trigger if exists admin_protect_owner_profile_trg on profiles;
create trigger admin_protect_owner_profile_trg
  before update on profiles
  for each row execute function admin_protect_owner_profile();
