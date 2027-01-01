create table if not exists profiles (
  id text primary key,
  display_name text not null,
  email text,
  created_at timestamptz not null default now(),
  times_top_1_global integer not null default 0,
  last_top_1_global_week date
);
alter table profiles add column if not exists times_top_1_global integer not null default 0;
alter table profiles add column if not exists last_top_1_global_week date;
-- Profile bio (Premium feature). Kept idempotent for databases created from
-- an older schema snapshot; see migrations/2026-12-26-profile-bio.sql.
alter table profiles add column if not exists bio text check (length(bio) <= 100);

-- ── Unified category system (metas + tarefas + Kanban + plano semanal) ──────
-- user_id null = categoria padrão do sistema, disponível para todos.
create table if not exists categories (
  id bigserial primary key,
  user_id text references profiles(id) on delete cascade,
  name text not null,
  color text not null,
  icon text,
  is_custom boolean not null default false,
  created_at timestamptz not null default now()
);

-- Nome único por escopo (sistema ou usuário).
create unique index if not exists categories_scope_name_idx
  on categories (coalesce(user_id, ''), lower(name));
create index if not exists categories_user_idx on categories(user_id);

insert into categories (user_id, name, color, icon, is_custom) values
  (null, 'Sono',   '#71d4ff', 'moon',     false),
  (null, 'Estudo', '#b69cff', 'timer',    false),
  (null, 'Treino', '#ffb86b', 'dumbbell', false),
  (null, 'Foco',   '#ff9f6b', 'zap',      false),
  (null, 'Outros', '#94a3b8', null,       false)
on conflict do nothing;

create table if not exists daily_checkins (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  checkin_date date not null,
  sleep_hours numeric(4, 2),
  study_minutes integer,
  training_minutes integer,
  energy_score smallint check (energy_score between 1 and 5),
  unique (profile_id, checkin_date)
);

create table if not exists tasks (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  title text not null,
  category_id bigint not null references categories(id),
  due_date date not null,
  completed_at timestamptz
);

create index if not exists daily_checkins_profile_date_idx on daily_checkins(profile_id, checkin_date desc);
create index if not exists tasks_profile_due_date_idx on tasks(profile_id, due_date);

create table if not exists goals (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  title text not null,
  category text not null check (category in ('sono','estudo','treino','saude','foco')),
  target_value numeric(8,2) not null,
  current_value numeric(8,2) not null default 0,
  frequency text not null check (frequency in ('daily','weekly','monthly','unique')),
  created_at timestamptz not null default now()
);

create table if not exists habits (
  id bigserial primary key,
  goal_id bigint not null references goals(id) on delete cascade,
  title text not null,
  frequency text not null check (frequency in ('daily','weekly')),
  active boolean not null default true
);

create table if not exists user_settings (
  profile_id text primary key references profiles(id) on delete cascade,
  notifications_enabled boolean not null default true,
  preferred_theme text not null default 'dark' check (preferred_theme in ('system','light','dark')),
  sleep_time time,
  focus_time time,
  coins integer not null default 0,
  sound_notifications_enabled boolean not null default true
);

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

-- Upgrade existing installs (idempotent; new installs already have the column)
alter table user_settings add column if not exists sound_notifications_enabled boolean not null default true;

-- Última aura/energia escolhida pelo usuário para sessões de foco, persistida
-- entre dispositivos (fallback seguro para 'flame' quando indisponível).
alter table user_settings add column if not exists last_selected_aura text;

-- Onboarding do primeiro acesso (tour guiado) + lembretes locais.
alter table user_settings add column if not exists onboarding_completed boolean not null default false;
alter table user_settings add column if not exists reminder_checkin_enabled boolean not null default false;
alter table user_settings add column if not exists reminder_focus_enabled boolean not null default false;
alter table user_settings add column if not exists reminder_sleep_enabled boolean not null default false;
alter table user_settings add column if not exists seasonal_themes_enabled boolean not null default true;
alter table user_settings add column if not exists prime_effects_enabled boolean not null default true;

-- Fuso horário local do usuário (atribuição de dia; default produto).
alter table user_settings add column if not exists timezone text not null default 'America/Sao_Paulo';
alter table user_settings add column if not exists daily_focus_ranking_visible boolean not null default true;

create index if not exists goals_profile_idx on goals(profile_id);
create index if not exists habits_goal_idx on habits(goal_id);

create table if not exists habit_completions (
  habit_id bigint not null references habits(id) on delete cascade,
  profile_id text not null references profiles(id) on delete cascade,
  completed_date date not null,
  primary key (habit_id, completed_date)
);

create index if not exists habit_completions_profile_date_idx on habit_completions(profile_id, completed_date);

create table if not exists insights (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  week_start date not null,
  kind text not null check (kind in ('sleep','study','training','energy','tasks')),
  title text not null,
  description text not null,
  created_at timestamptz not null default now(),
  unique (profile_id, week_start, kind)
);

create index if not exists insights_profile_week_idx on insights(profile_id, week_start desc);

create table if not exists kanban_tasks (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  title text not null,
  description text,
  status text not null default 'todo' check (status in ('todo','doing','done')),
  position integer not null default 0,
  category_id bigint not null references categories(id),
  labels text[] default '{}',
  due_date date,
  priority text default 'medium' check (priority in ('low','medium','high')),
  assignee_id text references profiles(id) on delete set null,
  image_url text,
  image_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists kanban_tasks_profile_idx on kanban_tasks(profile_id, status, position);
create index if not exists kanban_tasks_image_idx on kanban_tasks(profile_id) where image_url is not null;
alter table kanban_tasks add column if not exists image_url text;
alter table kanban_tasks add column if not exists image_path text;

create table if not exists kanban_labels (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  name text not null,
  color text not null,
  created_at timestamptz not null default now()
);

create index if not exists kanban_labels_profile_idx on kanban_labels(profile_id);

-- Focus Rooms (co-focus with friends)
do $$ begin
  create type room_status as enum ('waiting', 'active', 'paused', 'completed', 'expired');
exception when duplicate_object then null; end $$;
do $$ begin
  alter type room_status add value if not exists 'restarting';
exception when duplicate_object then null; end $$;
do $$ begin
  alter type room_status add value if not exists 'confirming';
exception when duplicate_object then null; end $$;
do $$ begin
  alter type room_status add value if not exists 'expired';
exception when duplicate_object then null; end $$;
do $$ begin
  alter type room_status add value if not exists 'paused';
exception when duplicate_object then null; end $$;
do $$ begin
  create type participant_session_status as enum ('waiting', 'focusing', 'completed', 'left');
exception when duplicate_object then null; end $$;

create table if not exists focus_rooms (
  id bigserial primary key,
  code varchar(6) not null unique,
  host_profile_id text not null references profiles(id) on delete cascade,
  status room_status not null default 'waiting',
  duration_minutes integer not null default 25,
  energy_type text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  ended_at timestamptz,
  elapsed_seconds integer not null default 0,
  last_resumed_at timestamptz
);

-- Pause bookkeeping for existing rooms created before the pause feature
do $$ begin
  alter table focus_rooms add column if not exists elapsed_seconds integer not null default 0;
exception when duplicate_column then null; end $$;
do $$ begin
  alter table focus_rooms add column if not exists last_resumed_at timestamptz;
exception when duplicate_column then null; end $$;

-- Absolute deadline + pause bookkeeping for the shared focus-room timer
do $$ begin
  alter table focus_rooms add column if not exists ends_at timestamptz;
exception when duplicate_column then null; end $$;
do $$ begin
  alter table focus_rooms add column if not exists paused_at timestamptz;
exception when duplicate_column then null; end $$;
do $$ begin
  alter table focus_rooms add column if not exists remaining_seconds integer not null default 0;
exception when duplicate_column then null; end $$;

create index if not exists focus_rooms_code_idx on focus_rooms(code);
create index if not exists focus_rooms_host_idx on focus_rooms(host_profile_id);
create index if not exists focus_rooms_status_idx on focus_rooms(status);

create table if not exists room_participants (
  id bigserial primary key,
  room_id bigint not null references focus_rooms(id) on delete cascade,
  profile_id text not null references profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  session_status participant_session_status not null default 'waiting',
  selected_energy_type text,
  completed_at timestamptz,
  gave_up_at timestamptz,
  unique (room_id, profile_id)
);

create index if not exists room_participants_room_idx on room_participants(room_id);
create index if not exists room_participants_profile_idx on room_participants(profile_id);

-- Restart confirmations: when the host asks for another round ('restarting'),
-- each participant answers with restart_choice = 'pending' (default) →
-- 'confirmed' (accept, join the new round) or 'declined' (leave the room).
do $$ begin
  alter table room_participants add column if not exists restart_choice text not null default 'pending';
exception when duplicate_column then null; end $$;

create table if not exists room_join_requests (
  id bigserial primary key,
  room_id bigint not null references focus_rooms(id) on delete cascade,
  requester_profile_id text not null references profiles(id) on delete cascade,
  selected_energy_type text,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  requested_at timestamptz not null default now(),
  responded_at timestamptz,
  responded_by_profile_id text references profiles(id) on delete set null
);

create index if not exists room_join_requests_room_idx on room_join_requests(room_id);
create index if not exists room_join_requests_requester_idx on room_join_requests(requester_profile_id);
create index if not exists room_join_requests_status_idx on room_join_requests(status);
create unique index if not exists room_join_requests_pending_unique_idx
  on room_join_requests(room_id, requester_profile_id) where status = 'pending';

-- League System
do $$ begin
  create type league_tier as enum ('BRONZE', 'SILVER', 'GOLD', 'EMERALD', 'DIAMOND', 'OBSIDIAN', 'LEGENDS');
exception when duplicate_object then null; end $$;

create table if not exists league_groups (
  id bigserial primary key,
  tier league_tier not null,
  week_start_date date not null,
  week_end_date date not null,
  is_legends_group boolean not null default false,
  reset_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tier, week_start_date)
);
alter table league_groups add column if not exists reset_at timestamptz;

create index if not exists league_groups_tier_week_idx on league_groups(tier, week_start_date);
create index if not exists league_groups_is_legends_idx on league_groups(is_legends_group);

create table if not exists league_group_members (
  id bigserial primary key,
  league_group_id bigint not null references league_groups(id) on delete cascade,
  profile_id text not null references profiles(id) on delete cascade,
  weekly_xp integer not null default 0,
  rank integer,
  joined_at timestamptz not null default now(),
  unique (league_group_id, profile_id)
);

create index if not exists league_group_members_group_idx on league_group_members(league_group_id);
create index if not exists league_group_members_profile_idx on league_group_members(profile_id);
create index if not exists league_group_members_week_idx on league_group_members(league_group_id, weekly_xp desc);

create table if not exists league_weekly_results (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  league_group_id bigint not null references league_groups(id) on delete cascade,
  week_start_date date not null,
  tier league_tier not null,
  rank integer not null check (rank > 0),
  weekly_xp integer not null default 0,
  result text not null check (result in ('promoted', 'demoted', 'stayed')),
  resulting_tier league_tier not null,
  coins_awarded integer not null default 0 check (coins_awarded >= 0),
  zone text not null check (zone in ('promotion', 'reward', 'safe', 'demotion')),
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (league_group_id, profile_id)
);

create index if not exists league_weekly_results_pending_idx
  on league_weekly_results(profile_id, week_start_date desc)
  where notified_at is null;

create table if not exists coin_transactions (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  amount integer not null check (amount > 0),
  reason text not null,
  tier league_tier not null,
  rank integer not null check (rank > 0),
  week_start_date date not null,
  league_group_id bigint not null references league_groups(id) on delete cascade,
  reference_key text not null unique,
  reward_kind text not null check (reward_kind in ('podium', 'top1_global_unlock')),
  created_at timestamptz not null default now()
);

create index if not exists coin_transactions_profile_idx
  on coin_transactions(profile_id, created_at desc);

create table if not exists weekly_plans (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  plan_date date,
  title text not null,
  category_id bigint references categories(id),
  task_id bigint references tasks(id) on delete set null,
  completed_at timestamptz,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists weekly_plans_profile_date_idx on weekly_plans(profile_id, plan_date);

-- Tarefas sem agendamento: `plan_date` é nulo (a coluna é anulável).
create index if not exists weekly_plans_unscheduled_idx on weekly_plans(profile_id) where plan_date is null;

-- ── Planejamento: séries recorrentes (regra) + estado por ocorrência ──────
-- A repetição é guardada como REGRA (repeat_type/repeat_days/end_*), nunca como
-- milhares de linhas copiadas. As ocorrências são geradas sob demanda para o
-- intervalo visível (semana/mês/dia) e o estado individual de cada ocorrência
-- vive em weekly_plan_occurrences, chaveada por (series_id, occurrence_date) —
-- assim concluir a segunda-feira não conclui a segunda seguinte.
create table if not exists weekly_plan_series (
  id               serial primary key,
  profile_id       text not null references profiles(id) on delete cascade,
  title            text not null,
  category_id      int not null references categories(id),
  icon_type        text default 'asset',
  icon_value       text,
  color            text,
  note             text,
  repeat_type      text not null default 'once',
  repeat_days      int[],
  repeat_interval  int,
  start_time       time,
  duration_minutes int,
  reminder_offset_min int,
  start_date       date not null,
  end_type         text not null default 'never',
  end_date         date,
  end_count        int,
  timezone         text not null default 'America/Sao_Paulo',
  archived         boolean not null default false,
  created_at       timestamptz not null default now()
);

create table if not exists weekly_plan_occurrences (
  id                  serial primary key,
  series_id           int not null references weekly_plan_series(id) on delete cascade,
  occurrence_date     date not null,
  completed_at        timestamptz,
  skipped             boolean not null default false,
  override_title      text,
  override_start_time time,
  override_category_id int references categories(id) on delete set null,
  reminder_offset_min int,
  unique (series_id, occurrence_date)
);

create index if not exists idx_wps_profile on weekly_plan_series(profile_id, archived);
create index if not exists idx_wpo_series_date on weekly_plan_occurrences(series_id, occurrence_date);

-- Planner schema self-heal (idempotent). Covers DBs created before these columns.
ALTER TABLE weekly_plan_series ADD COLUMN IF NOT EXISTS reminder_offset_min int;
ALTER TABLE weekly_plan_occurrences ADD COLUMN IF NOT EXISTS reminder_offset_min int;
ALTER TABLE weekly_plan_occurrences ADD COLUMN IF NOT EXISTS override_category_id int references categories(id) on delete set null;

create table if not exists focus_sessions (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  room_id bigint references focus_rooms(id) on delete set null,
  duration_minutes integer not null default 0,
  target_duration_minutes integer not null default 25,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  focus_date date,
  task_id bigint references tasks(id) on delete set null,
  xp_earned integer not null default 0,
  paused_count integer
);

alter table focus_sessions add column if not exists room_id bigint references focus_rooms(id) on delete set null;
alter table focus_sessions add column if not exists energy_type text;
alter table focus_sessions add column if not exists paused_count integer;
alter table focus_sessions add column if not exists end_reason text;
alter table focus_sessions add column if not exists focus_date date;
alter table focus_sessions add column if not exists focused_seconds integer not null default 0;
alter table focus_sessions add column if not exists paused_at timestamptz;
alter table focus_sessions add column if not exists total_paused_seconds integer not null default 0;
alter table focus_sessions add column if not exists away_started_at timestamptz;
alter table focus_sessions drop constraint if exists focus_sessions_end_reason_check;
alter table focus_sessions add constraint focus_sessions_end_reason_check
  check (end_reason is null or end_reason in ('completed', 'gave_up'));

create index if not exists focus_sessions_profile_idx on focus_sessions(profile_id, started_at desc);
create index if not exists focus_sessions_daily_leaderboard_idx
  on focus_sessions(focus_date, profile_id)
  include (duration_minutes, end_reason)
  where focus_date is not null and duration_minutes > 0;
create index if not exists focus_sessions_room_idx on focus_sessions(room_id);

-- ── Garden (Meu Jardim) ─────────────────────────────────────────────────────
-- Each row is one "planted energy" earned by a completed focus session. A single
-- session plants `reward` rows (the reward-tier multiplier: 10-50min → 1,
-- 60-80min → 2, 90+min → 4). Focus minutes are split evenly across the plants so
-- that the SUM of duration_minutes equals the session's real focused minutes.
create table if not exists garden_entries (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  session_id bigint references focus_sessions(id) on delete cascade,
  energy_type text not null,
  aura_id text not null default '',
  duration_minutes numeric(8,2) not null default 0,
  reward integer not null default 1,
  planted_at timestamptz not null default now(),
  legacy_key text,
  growth_stage text not null default 'sprout' check (growth_stage in ('sprout', 'young', 'mature')),
  status text not null default 'growing' check (status in ('growing', 'completed', 'alive', 'withered', 'gave_up'))
);

create unique index if not exists garden_entries_legacy_key_idx on garden_entries(profile_id, legacy_key) where legacy_key is not null;

create index if not exists garden_entries_profile_planted_idx on garden_entries(profile_id, planted_at desc);

create index if not exists garden_entries_profile_status_idx on garden_entries(profile_id, status) where status in ('completed', 'gave_up');

-- Add new columns for existing databases (idempotent)
do $$ begin
  alter table garden_entries add column if not exists aura_id text not null default '';
  alter table garden_entries add column if not exists growth_stage text not null default 'sprout' check (growth_stage in ('sprout', 'young', 'mature'));
  alter table garden_entries add column if not exists status text not null default 'growing' check (status in ('growing', 'completed', 'alive', 'withered', 'gave_up'));
  update garden_entries set aura_id = energy_type where aura_id = '';
exception when duplicate_column then null; end $$;

delete from garden_entries where energy_type in ('nature','solar');

create table if not exists xp_ledger (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  source text not null check (source in ('task','kanban','kanban_task','weekly_plan','weekly_plan_occurrence','focus','streak_bonus','daily_quest','habit_completion','daily_task','checkin','checkin_streak','goal','achievement')),
  source_id text,
  xp_amount integer not null,
  coins_amount integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists xp_ledger_profile_idx on xp_ledger(profile_id, created_at desc);

-- ── XP ledger hardening ───────────────────────────────────────────────────────
-- source_id stores heterogeneous identifiers (task ids, kanban ids, dates, etc.)
-- so it must be text; bigint crashed on string ids such as "checkin_streak" dates.
alter table xp_ledger alter column source_id type text using source_id::text;
-- 'weekly_plan' and 'weekly_plan_occurrence' are written by the weekly planner
-- (awardWeeklyPlanCompletion / series occurrence completion). Both must be in
-- the check so adding the constraint never crashes on existing rows.
alter table xp_ledger drop constraint if exists xp_ledger_source_check;
alter table xp_ledger add constraint xp_ledger_source_check
  check (source in ('task','kanban','kanban_task','weekly_plan','weekly_plan_occurrence','focus','streak_bonus','daily_quest','daily_task','checkin','checkin_streak','goal','achievement')) not valid;
-- Idempotency backstop: one ledger row per (profile, source, source_id).
-- Reconcile legacy duplicate awards before enforcing the invariant.
delete from xp_ledger older
using xp_ledger newer
where older.profile_id = newer.profile_id
  and older.source = newer.source
  and coalesce(older.source_id, '') = coalesce(newer.source_id, '')
  and older.id > newer.id;
create unique index if not exists xp_ledger_dedupe_idx
  on xp_ledger(profile_id, source, coalesce(source_id, ''));

create table if not exists user_xp (
  profile_id text primary key references profiles(id) on delete cascade,
  total_xp integer not null default 0,
  level integer not null default 1,
  updated_at timestamptz not null default now()
);

-- ── Social: profile extras ──────────────────────────────────────────────────
alter table profiles add column if not exists username text;
alter table profiles add column if not exists photo_url text;
alter table profiles add column if not exists last_active_at timestamptz;
alter table profiles add column if not exists current_streak integer not null default 0;
alter table profiles add column if not exists longest_streak integer not null default 0;
alter table profiles add column if not exists role text not null default 'user' check (role in ('user', 'admin'));
alter table profiles add column if not exists highest_league_tier league_tier;

create unique index if not exists profiles_username_lower_idx
  on profiles (lower(username)) where username is not null;

alter table daily_checkins add column if not exists created_at timestamptz not null default now();

-- ── Friendships ─────────────────────────────────────────────────────────────
create table if not exists friendships (
  id bigserial primary key,
  requester_id text not null references profiles(id) on delete cascade,
  addressee_id text not null references profiles(id) on delete cascade,
  status text not null check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  check (requester_id <> addressee_id)
);

create unique index if not exists friendships_pair_idx
  on friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));

create index if not exists friendships_requester_idx on friendships(requester_id, status);
create index if not exists friendships_addressee_idx on friendships(addressee_id, status);

-- ── Groups ──────────────────────────────────────────────────────────────────
create table if not exists groups (
  id bigserial primary key,
  name text not null,
  avatar_emoji text not null default '⚡',
  avatar_url text,
  created_by text not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  description text,
  is_public boolean not null default false
);

-- Add missing columns if they don't exist (for existing databases)
do $$ begin
  alter table groups add column if not exists description text;
  alter table groups add column if not exists is_public boolean not null default false;
exception when duplicate_column then null; end $$;

create table if not exists group_members (
  group_id bigint not null references groups(id) on delete cascade,
  profile_id text not null references profiles(id) on delete cascade,
  role text not null default 'MEMBER' check (role in ('OWNER', 'ADMIN', 'MEMBER')),
  joined_at timestamptz not null default now(),
  primary key (group_id, profile_id)
);
alter table group_members add column if not exists is_muted boolean not null default false;
alter table group_members add column if not exists is_banned boolean not null default false;
create index if not exists group_members_banned_idx on group_members(group_id) where is_banned;

create table if not exists group_focus_room_presence (
  group_id bigint not null references groups(id) on delete cascade,
  room_id bigint not null references focus_rooms(id) on delete cascade,
  profile_id text not null references profiles(id) on delete cascade,
  started_at timestamptz not null default now(),
  last_heartbeat timestamptz not null default now(),
  primary key (group_id, room_id, profile_id)
);
create index if not exists group_focus_room_presence_fresh_idx
  on group_focus_room_presence(group_id, room_id, last_heartbeat);

-- Migrate existing groups role data (lowercase old values -> uppercase new set),
-- and swap the single-column check constraint. Drop the old constraint first so
-- legacy lowercase rows can be uppercased before the new check is applied.
do $$ begin
  alter table group_members drop constraint if exists group_members_role_check;
exception when others then null; end $$;

do $$ begin
  alter table group_members alter column role drop default;
exception when others then null; end $$;

do $$ begin
  update group_members set role = 'OWNER'  where role = 'owner';
  update group_members set role = 'MEMBER' where role = 'member';
  update group_members set role = 'ADMIN'  where role = 'admin';
exception when others then null; end $$;

do $$ begin
  alter table group_members add constraint group_members_role_check
    check (role in ('OWNER', 'ADMIN', 'MEMBER'));
exception when duplicate_object then null; end $$;

do $$ begin
  alter table group_members alter column role set default 'MEMBER';
exception when others then null; end $$;

create index if not exists group_members_profile_idx on group_members(profile_id);

create table if not exists group_invites (
  id bigserial primary key,
  group_id bigint not null references groups(id) on delete cascade,
  invited_profile_id text not null references profiles(id) on delete cascade,
  invited_by_profile_id text not null references profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  created_at timestamptz not null default now(),
  responded_at timestamptz
);

create index if not exists group_invites_invited_profile_idx
  on group_invites(invited_profile_id, status);
create index if not exists group_invites_group_idx
  on group_invites(group_id, status);
create unique index if not exists group_invites_pending_unique_idx
  on group_invites(group_id, invited_profile_id) where status = 'pending';

-- ── Group Focus Contributions ───────────────────────────────────────────────
-- Tracks focus session contributions to groups for leaderboard calculations
create table if not exists group_focus_contributions (
  id bigserial primary key,
  group_id bigint not null references groups(id) on delete cascade,
  profile_id text not null references profiles(id) on delete cascade,
  focus_session_id bigint not null references focus_sessions(id) on delete cascade,
  minutes integer not null,
  contributed_at timestamptz not null default now(),
  unique (group_id, profile_id, focus_session_id)
);

create index if not exists group_focus_contributions_group_idx on group_focus_contributions(group_id, contributed_at desc);
create index if not exists group_focus_contributions_profile_idx on group_focus_contributions(profile_id, contributed_at desc);
create index if not exists group_focus_contributions_session_idx on group_focus_contributions(focus_session_id);

create table if not exists group_messages (
  id bigserial primary key,
  group_id bigint not null references groups(id) on delete cascade,
  sender_id text not null references profiles(id) on delete cascade,
  body text,
  message_type text not null default 'TEXT'
    check (message_type in ('TEXT', 'IMAGE', 'VIDEO', 'STICKER', 'AUDIO', 'DOCUMENT')),
  media_url text,
  media_duration_seconds integer,
  media_file_name text,
  media_mime_type text,
  media_size_bytes bigint,
  created_at timestamptz not null default now(),
reply_to_id bigint,
  edited_at timestamptz,
  mentions text[]
);

-- Add media columns to existing group_messages tables (idempotent for old dbs)
do $$ begin
  alter table group_messages add column if not exists message_type text not null default 'TEXT';
  alter table group_messages add column if not exists media_url text;
  alter table group_messages add column if not exists media_duration_seconds integer;
  alter table group_messages add column if not exists media_file_name text;
  alter table group_messages add column if not exists media_mime_type text;
  alter table group_messages add column if not exists media_size_bytes bigint;
  alter table group_messages add column if not exists reply_to_id bigint;
  alter table group_messages add column if not exists edited_at timestamptz;
  alter table group_messages add column if not exists mentions text[];
  -- Media-only messages (image/video/audio) have no text body, so body must be nullable
  alter table group_messages alter column body drop not null;
  alter table group_messages drop constraint if exists group_messages_message_type_check;
  alter table group_messages add constraint group_messages_message_type_check
    check (message_type in ('TEXT', 'IMAGE', 'VIDEO', 'STICKER', 'AUDIO', 'DOCUMENT')) not valid;
exception when others then null; end $$;

create index if not exists group_messages_group_idx on group_messages(group_id, created_at desc);
create index if not exists group_messages_reply_idx on group_messages(reply_to_id);
create index if not exists group_messages_mentions_idx on group_messages using gin(mentions);

create table if not exists group_reads (
  profile_id text not null references profiles(id) on delete cascade,
  group_id bigint not null references groups(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (profile_id, group_id)
);

-- ── Group focus contributions backfill ────────────────────────────────────
-- Existing groups may have members who completed focus sessions (reaching
-- their target duration) before joining a group, so those sessions were never
-- recorded as contributions. Backfill those completed sessions idempotently so
-- every group leaderboard reflects its members' real historical focus.
insert into group_focus_contributions (group_id, profile_id, focus_session_id, minutes, contributed_at)
select gm.group_id, fs.profile_id, fs.id, fs.duration_minutes, fs.ended_at
from group_members gm
join focus_sessions fs
  on fs.profile_id = gm.profile_id
 and fs.ended_at is not null
 and fs.duration_minutes >= coalesce(fs.target_duration_minutes, 0)
where gm.role in ('OWNER', 'ADMIN', 'MEMBER')
on conflict (group_id, profile_id, focus_session_id) do nothing;

-- ── Direct messages ─────────────────────────────────────────────────────────
create table if not exists direct_messages (
  id bigserial primary key,
  sender_id text not null references profiles(id) on delete cascade,
  recipient_id text not null references profiles(id) on delete cascade,
  body text,
  created_at timestamptz not null default now(),
  reply_to_id bigint,
  edited_at timestamptz,
  check (sender_id <> recipient_id)
);

-- Allow media-only direct messages (body null)
do $$ begin
  alter table direct_messages alter column body drop not null;
exception when others then null; end $$;

-- Reply + edit columns (idempotent for existing DBs)
do $$ begin
  alter table direct_messages add column if not exists reply_to_id bigint;
  alter table direct_messages add column if not exists edited_at timestamptz;
exception when others then null; end $$;

-- Media columns (image/video/audio/sticker DMs, mirrors group_messages)
do $$ begin
  alter table direct_messages add column if not exists message_type text not null default 'TEXT';
  alter table direct_messages add column if not exists media_url text;
  alter table direct_messages add column if not exists media_duration_seconds integer;
  alter table direct_messages add column if not exists media_file_name text;
  alter table direct_messages add column if not exists media_mime_type text;
  alter table direct_messages add column if not exists media_size_bytes bigint;
  alter table direct_messages drop constraint if exists direct_messages_message_type_check;
  alter table direct_messages add constraint direct_messages_message_type_check
    check (message_type in ('TEXT', 'IMAGE', 'VIDEO', 'STICKER', 'AUDIO', 'DOCUMENT')) not valid;
exception when others then null; end $$;

create index if not exists dm_pair_idx on direct_messages (
  least(sender_id, recipient_id),
  greatest(sender_id, recipient_id),
  created_at desc
);
create index if not exists dm_recipient_idx on direct_messages(recipient_id, created_at desc);
create index if not exists dm_reply_idx on direct_messages(reply_to_id);

create table if not exists dm_reads (
  profile_id text not null references profiles(id) on delete cascade,
  other_id text not null references profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (profile_id, other_id)
);

-- Shared chat interaction data. conversation_type is either GROUP or DM and
-- conversation_id is the group id or the other participant's profile id.
create table if not exists message_reactions (
  message_id bigint not null,
  message_kind text not null check (message_kind in ('GROUP', 'DM')),
  user_id text not null references profiles(id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, message_kind, user_id, emoji)
);

create index if not exists message_reactions_message_idx
  on message_reactions(message_id, message_kind);

create table if not exists pinned_messages (
  message_id bigint not null,
  message_kind text not null check (message_kind in ('GROUP', 'DM')),
  conversation_id text,
  pinned_by text not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, message_kind)
);

alter table pinned_messages add column if not exists conversation_id text;
-- Pin expiration (legacy 7/14/30-day pins). v1 pins are permanent (null).
alter table pinned_messages add column if not exists expires_at timestamptz;

create index if not exists pinned_messages_kind_idx
  on pinned_messages(message_kind, message_id);

-- v1: one active pin per conversation. Keep the most recently pinned row when
-- collapsing leftovers from the previous 3-pin stack. A later stack/carousel
-- can drop this unique index.
delete from pinned_messages pm
 where pm.conversation_id is not null
   and pm.ctid not in (
     select distinct on (message_kind, conversation_id) ctid
       from pinned_messages
      where conversation_id is not null
      order by message_kind, conversation_id, created_at desc
   );

create unique index if not exists pinned_messages_one_per_conversation_idx
  on pinned_messages (message_kind, conversation_id)
  where conversation_id is not null;

-- ── Group milestones & weekly quest ──────────────────────────────────────────
-- Lifetime combined-minute milestones for each group.
create table if not exists group_activity_milestones (
  id bigserial primary key,
  group_id integer not null references groups(id) on delete cascade,
  threshold_minutes integer not null,
  coins_per_member integer not null,
  badge_key text,
  unlocked_at timestamptz not null default now(),
  unique (group_id, threshold_minutes)
);

-- Idempotency ledger: one row per (member, milestone) exactly once.
create table if not exists group_milestone_claims (
  id bigserial primary key,
  group_id integer not null references groups(id) on delete cascade,
  profile_id text not null references profiles(id) on delete cascade,
  threshold_minutes integer not null,
  coins_awarded integer not null,
  claimed_at timestamptz not null default now(),
  unique (group_id, profile_id, threshold_minutes)
);

create table if not exists group_weekly_quests (
  id bigserial primary key,
  group_id integer not null references groups(id) on delete cascade,
  week_start date not null,
  target_minutes integer not null default 500,
  coins_per_member integer not null default 50,
  completed_at timestamptz,
  unique (group_id, week_start)
);

create table if not exists group_weekly_quest_claims (
  id bigserial primary key,
  group_id integer not null references groups(id) on delete cascade,
  profile_id text not null references profiles(id) on delete cascade,
  week_start date not null,
  coins_awarded integer not null,
  claimed_at timestamptz not null default now(),
  unique (group_id, profile_id, week_start)
);

-- ── Group achievements ───────────────────────────────────────────────────────
-- Group-level achievements (as opposed to the profile-level `achievements`
-- table). "Sincronia": unlocked when MIN_GROUP_SYNCHRONY members of the same
-- group were focusing simultaneously in the same focus room. "Esquadrão
-- Completo": every active member focusing together at once. "Maratona Coletiva":
-- MIN_GROUP_MARATHON_WEEK minutes combined in a single week. "Consistência de
-- Equipe": MIN_GROUP_CONSISTENCY members focusing on consecutive days.
create table if not exists group_achievements (
  id text not null check (id in ('sincronia', 'esquadrao_completo', 'maratona_coletiva', 'consistencia_de_equipe')),
  group_id bigint not null references groups(id) on delete cascade,
  unlocked_at timestamptz not null default now(),
  primary key (id, group_id)
);

-- Idempotency ledger: one row per (achievement, group member) exactly once, so
-- coins are minted once per member even if the unlock check is replayed.
create table if not exists group_achievement_claims (
  id bigserial primary key,
  achievement_id text not null,
  group_id bigint not null references groups(id) on delete cascade,
  profile_id text not null references profiles(id) on delete cascade,
  coins_awarded integer not null default 0,
  claimed_at timestamptz not null default now(),
  unique (achievement_id, group_id, profile_id)
);

-- ── Weekly league ───────────────────────────────────────────────────────────
create table if not exists league_standings (
  profile_id text primary key references profiles(id) on delete cascade,
  current_tier text not null default 'faisca' check (current_tier in ('faisca', 'chama', 'aura', 'nucleo')),
  last_week_rank integer,
  last_week_result text check (last_week_result in ('promoted', 'demoted', 'stayed'))
);

create table if not exists league_entries (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  week_start date not null,
  tier text not null check (tier in ('faisca', 'chama', 'aura', 'nucleo')),
  xp integer not null default 0,
  rank integer,
  unique (profile_id, week_start)
);

create index if not exists league_entries_week_tier_idx on league_entries(week_start, tier, xp desc);

-- ── Achievements ────────────────────────────────────────────────────────────
create table if not exists achievements (
  id text primary key,
  title text not null,
  description text not null,
  category text not null
);

create table if not exists user_achievement_progress (
  profile_id text not null references profiles(id) on delete cascade,
  achievement_id text not null references achievements(id) on delete cascade,
  current_value integer not null default 0,
  unlocked_tier integer not null default 0,
  seen_at timestamptz,
  unlocked_at timestamptz,
  is_featured boolean not null default false,
  featured_order integer,
  primary key (profile_id, achievement_id)
);

insert into achievements (id, title, description, category) values
  ('streak_master',    'Mestre da Sequência',  'Mantenha sequências de consistência',           'streak'),
  ('deep_focus',       'Foco Profundo',        'Complete sessões longas de foco',               'focus'),
  ('early_riser',      'Madrugador',           'Faça check-in antes das 7h',                    'checkin'),
  ('sleep_champion',   'Campeão do Sono',      'Durma 7 horas ou mais',                         'sleep'),
  ('consistency_king', 'Rei da Consistência',  'Semanas perfeitas de foco',                'checkin'),
  ('xp_olympian',      'Olimpiano de XP',      'Acumule minutos de foco ao longo da vida',      'focus'),
  ('social_spark',     'Faísca Social',        'Faça amigos e entre em grupos',                 'social'),
  ('rarest_aura',      'Líder do Núcleo',       'Lidere a antiga liga Núcleo',                    'league'),
  ('top_1_global',     'Top 1 Global',          'Termine em 1º lugar na Liga Lendas',              'league'),
  ('squad_leader',     'Líder de Esquadrão',   'Tenha o maior grupo onde você é dono',             'social'),
  ('focus_companion',  'Companheiro de Foco', 'Conclua sessões focando com outras pessoas',  'focus'),
  ('flow_state',       'Estado de Fluxo',     'Complete uma sessão de foco ininterrupta',      'focus'),
  ('aura_collector',   'Colecionador de Auras','Colecione uma porcentagem das auras disponíveis','aura')
 on conflict (id) do nothing;

-- Idempotency ledger for achievement rewards. Each (profile, achievement, tier)
-- row is minted exactly once, so coins + XP are never granted twice even if
-- progress is recomputed repeatedly.
create table if not exists achievement_rewards (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  achievement_id text not null references achievements(id) on delete cascade,
  tier integer not null,
  coins_awarded integer not null default 0,
  xp_awarded integer not null default 0,
  awarded_at timestamptz not null default now(),
  unique (profile_id, achievement_id, tier)
);
create index if not exists achievement_rewards_profile_idx
  on achievement_rewards(profile_id);

create table if not exists streak_achievement_tier_migrations (
  migration_key text primary key,
  applied_at timestamptz not null default now()
);

-- Append-only ledger for achievements whose progress is earned by an event.
-- Unlike room/session joins, these rows survive deletion of the source room.
create table if not exists achievement_progress_events (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  achievement_id text not null references achievements(id) on delete cascade,
  source_id bigint not null,
  recorded_at timestamptz not null default now(),
  unique (profile_id, achievement_id, source_id)
);

create index if not exists achievement_progress_events_profile_idx
  on achievement_progress_events(profile_id, achievement_id);

-- Never allow a stale live-session evaluator to lower append-only progress
-- for event-backed achievements (focus_companion, deep_focus, flow_state).
create or replace function prevent_focus_companion_regression()
returns trigger
language plpgsql
as $$
begin
  if new.achievement_id in ('focus_companion', 'deep_focus', 'flow_state')
     and tg_op = 'UPDATE'
     and new.current_value < old.current_value then
    new.current_value := old.current_value;
    new.unlocked_tier := greatest(new.unlocked_tier, old.unlocked_tier);
    new.unlocked_at := coalesce(old.unlocked_at, new.unlocked_at);
  end if;
  return new;
end;
$$;

drop trigger if exists focus_companion_progress_no_regression on user_achievement_progress;
create trigger focus_companion_progress_no_regression
before update on user_achievement_progress
for each row execute function prevent_focus_companion_regression();

-- ── Immutable focus-session event log ─────────────────────────────────────
-- One row per user per completed focus session. Written only on completion.
-- No FK to focus_rooms or focus_sessions — survives all room/session deletions.
create table if not exists focus_session_events (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  session_id bigint not null,
  room_id bigint,
  participant_count integer not null default 1,
  duration_minutes integer not null,
  paused_count integer,
  is_completed boolean not null default false,
  completed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (profile_id, session_id)
);

create index if not exists focus_session_events_profile_idx
  on focus_session_events(profile_id);

-- ========================================
-- Daily Quests System
-- ========================================

do $$ begin
  create type quest_type as enum ('SESSIONS_COUNT', 'TOTAL_MINUTES', 'ROOM_SESSION');
exception when duplicate_object then null; end $$;

create table if not exists daily_quests (
  id bigserial primary key,
  title text not null unique,
  description text not null,
  type quest_type,
  metric text,
  target_value integer not null,
  coin_reward integer not null default 10,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists daily_quests_metric_idx on daily_quests(metric);
create index if not exists daily_quests_active_idx on daily_quests(is_active);

create table if not exists user_quest_progress (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  quest_id bigint not null references daily_quests(id) on delete cascade,
  quest_date date not null,
  current_value integer not null default 0,
  is_completed boolean not null default false,
  is_claimed boolean not null default false,
  completed_at timestamptz,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (profile_id, quest_id, quest_date)
);

create index if not exists user_quest_progress_profile_date_idx on user_quest_progress(profile_id, quest_date);
create index if not exists user_quest_progress_quest_date_idx on user_quest_progress(quest_id, quest_date);

-- Idempotency ledger for daily mission rewards. A mission can be awarded only
-- once for a user and product day, even if the request is replayed.
create table if not exists daily_mission_claims (
  id bigserial primary key,
  user_id text not null references profiles(id) on delete cascade,
  mission_id bigint not null references daily_quests(id) on delete cascade,
  date date not null,
  claimed_at timestamptz not null default now(),
  unique (user_id, mission_id, date)
);

create index if not exists daily_mission_claims_user_date_idx
  on daily_mission_claims(user_id, date);

-- Mission pool (each user is randomly assigned exactly 3 active missions per day).
-- `metric` is the machine-readable event used to drive progress; `type` is kept
-- for backward compatibility with the legacy daily-quests UI/claiming flow.
insert into daily_quests (title, description, metric, type, target_value, coin_reward) values
  ('Complete 1 sessão de foco', 'Conclua 1 sessão de foco hoje', 'SESSIONS_COMPLETED', 'SESSIONS_COUNT', 1, 10),
  ('Complete 2 sessões de foco', 'Conclua 2 sessões de foco hoje', 'SESSIONS_COMPLETED', 'SESSIONS_COUNT', 2, 10),
  ('Complete 3 sessões de foco', 'Conclua 3 sessões de foco hoje', 'SESSIONS_COMPLETED', 'SESSIONS_COUNT', 3, 15),
  ('Foque 30 minutos hoje', 'Acumule 30 minutos de foco hoje', 'TOTAL_MINUTES', 'TOTAL_MINUTES', 30, 10),
  ('Foque 60 minutos hoje', 'Acumule 60 minutos de foco hoje', 'TOTAL_MINUTES', 'TOTAL_MINUTES', 60, 10),
  ('Foque 90 minutos hoje', 'Acumule 90 minutos de foco hoje', 'TOTAL_MINUTES', 'TOTAL_MINUTES', 90, 15),
  ('Participe de uma Sala de Foco', 'Participe de uma sessão em uma Sala de Foco', 'ROOM_SESSION_COMPLETED', 'ROOM_SESSION', 1, 20),
  ('Participe de 2 salas diferentes', 'Participe de sessões em 2 salas de foco diferentes', 'DISTINCT_ROOMS', 'ROOM_SESSION', 2, 15),
  ('Complete 3 tarefas hoje', 'Conclua 3 tarefas hoje', 'TASKS_COMPLETED', 'SESSIONS_COUNT', 3, 10),
  ('Mantenha seu streak por mais um dia', 'Atinja a qualificação diária de streak hoje', 'STREAK_DAY', 'SESSIONS_COUNT', 1, 15),
  ('Complete uma sessão de 60+ minutos', 'Conclua uma única sessão de foco com 60 minutos ou mais', 'LONG_SESSION_60', 'SESSIONS_COUNT', 1, 20),
  ('Complete 3 hábitos hoje', 'Conclua 3 hábitos diferentes hoje', 'HABITS_COMPLETED', 'SESSIONS_COUNT', 3, 10),
  ('Foque antes das 9h', 'Complete uma sessão de foco iniciada antes das 9h', 'EARLY_SESSION_9AM', 'SESSIONS_COUNT', 1, 15),
  ('Complete uma missão da semana', 'Conclua uma missão do seu plano da semana', 'WEEKLY_PLAN_COMPLETED', 'SESSIONS_COUNT', 1, 15),
  ('Ganhe 50 XP hoje', 'Acumule 50 pontos de XP hoje', 'XP_EARNED', 'SESSIONS_COUNT', 50, 20)
on conflict (title) do nothing;

-- ========================================
-- Daily Tasks (user-written, up to 3/day)
-- ========================================
create table if not exists daily_task_pool (
  id bigserial primary key,
  title text not null unique,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists user_daily_tasks (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  task_id bigint references daily_task_pool(id) on delete set null,
  title text,
  task_date date not null,
  is_completed boolean not null default false,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

-- Migration: user-written titles (legacy pool rows are purged on read)
alter table user_daily_tasks add column if not exists title text;
alter table user_daily_tasks alter column task_id drop not null;

create index if not exists user_daily_tasks_profile_date_idx on user_daily_tasks(profile_id, task_date);

-- ── Recurring Daily Tasks ✓ ──────────────────────────────────────────────
-- Template: the user's persistent list of daily tasks. Each task here repeats
-- every day. Completion for a given day is tracked in daily_task_log.
create table if not exists profile_daily_tasks (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  title text not null,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
alter table profile_daily_tasks add column if not exists is_active boolean not null default true;
alter table profile_daily_tasks add column if not exists daily_target integer not null default 1;
do $$ begin
  alter table profile_daily_tasks add constraint profile_daily_tasks_daily_target_check check (daily_target >= 1);
exception when duplicate_object then null;
end $$;
create index if not exists profile_daily_tasks_profile_idx on profile_daily_tasks(profile_id, sort_order, id);

-- Habit fields (icon/frequency/goal) — mirrors the runtime ensure in
-- src/lib/db/daily-tasks.ts so fresh databases match production without
-- waiting for the first API call.
alter table profile_daily_tasks add column if not exists icon_type text not null default 'asset';
alter table profile_daily_tasks add column if not exists icon_value text not null default 'target';
alter table profile_daily_tasks add column if not exists color text not null default '#71d4ff';
alter table profile_daily_tasks add column if not exists frequency_type text not null default 'daily';
alter table profile_daily_tasks add column if not exists frequency_days int[];
alter table profile_daily_tasks add column if not exists frequency_target integer;
alter table profile_daily_tasks add column if not exists goal_type text not null default 'check';
alter table profile_daily_tasks add column if not exists target_value numeric;
alter table profile_daily_tasks add column if not exists unit text;
alter table profile_daily_tasks add column if not exists current_progress numeric not null default 0;
alter table profile_daily_tasks add column if not exists description text;
alter table profile_daily_tasks add column if not exists category text;
alter table profile_daily_tasks add column if not exists start_date date;
alter table profile_daily_tasks add column if not exists reminder_time time;
alter table profile_daily_tasks add column if not exists archived boolean not null default false;

-- Per-day completion log for recurring daily tasks.
create table if not exists daily_task_log (
  task_id bigint not null references profile_daily_tasks(id) on delete cascade,
  log_date date not null,
  is_completed boolean not null default false,
  completed_at timestamptz,
  completion_count integer not null default 0,
  rewards_claimed boolean not null default false,
  primary key (task_id, log_date)
);
alter table daily_task_log add column if not exists completion_count integer not null default 0;
alter table daily_task_log add column if not exists rewards_claimed boolean not null default false;
alter table daily_task_log add column if not exists progress_value numeric;
update daily_task_log l set completion_count = t.daily_target
from profile_daily_tasks t
where l.task_id = t.id and l.is_completed = true and l.completion_count = 0;
update daily_task_log set rewards_claimed = true where is_completed = true and rewards_claimed = false;

-- ── Store: Banner, Decorations, Shields ────────────────────────────────────
alter table profiles add column if not exists has_custom_banner boolean not null default false;
alter table profiles add column if not exists banner_image_url text;
alter table profiles add column if not exists featured_achievements text[] not null default '{}';
alter table profiles add column if not exists equipped_decoration_id text;
alter table profiles drop column if exists equipped_energy_id;
alter table profiles add column if not exists streak_shield_count integer not null default 0;
alter table profiles add column if not exists equipped_shield_design_id text;

create table if not exists avatar_decorations (
  id text primary key,
  name text not null,
  description text not null,
  image_url text not null,
  price integer not null,
  rarity text not null default 'common' check (rarity in ('common', 'rare', 'epic', 'legendary')),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  season_id text,
  created_at timestamptz not null default now()
);
create index if not exists avatar_decorations_season_idx on avatar_decorations(season_id) where season_id is not null;

create table if not exists user_decorations (
  profile_id text not null references profiles(id) on delete cascade,
  decoration_id text not null references avatar_decorations(id) on delete cascade,
  purchased_at timestamptz not null default now(),
  primary key (profile_id, decoration_id)
);

create table if not exists streak_shield_designs (
  id text primary key,
  name text not null,
  description text not null,
  image_url text not null,
  icon_url text not null,
  price integer not null,
  rarity text not null default 'common' check (rarity in ('common', 'uncommon', 'rare', 'epic', 'legendary')),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists user_streak_shield_designs (
  profile_id text not null references profiles(id) on delete cascade,
  shield_design_id text not null references streak_shield_designs(id) on delete cascade,
  purchased_at timestamptz not null default now(),
  primary key (profile_id, shield_design_id)
);

-- Add foreign key constraint to profiles.equipped_shield_design_id after the table exists
do $$ begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'profiles'::regclass and conname = 'fk_profiles_equipped_shield'
  ) then
    alter table profiles add constraint fk_profiles_equipped_shield
      foreign key (equipped_shield_design_id) references streak_shield_designs(id) on delete set null;
  end if;
end $$;

create table if not exists streak_shield_usage (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  used_on_date date not null,
  streak_value_at_use integer not null,
  created_at timestamptz not null default now()
);

create unique index if not exists streak_shield_usage_profile_date_idx
  on streak_shield_usage (profile_id, used_on_date);

do $$ begin
  create type streak_day_status as enum ('success', 'protected', 'lost');
exception when duplicate_object then null; end $$;

create table if not exists streak_day_log (
  profile_id text not null references profiles(id) on delete cascade,
  log_date date not null,
  status streak_day_status not null,
  created_at timestamptz not null default now(),
  primary key (profile_id, log_date)
);

-- Premium vacation mode. The timezone and local dates are snapshotted so a
-- later profile timezone change cannot rewrite days already spent.
create table if not exists vacation_periods (
  id bigserial primary key,
  user_id text not null references profiles(id) on delete cascade,
  start_at timestamptz not null,
  planned_end_at timestamptz not null,
  ended_at timestamptz,
  days_used integer not null default 0 check (days_used between 0 and 15),
  streak_at_freeze integer not null check (streak_at_freeze >= 0),
  status text not null check (status in ('active', 'ended', 'cancelled')),
  timezone text not null,
  start_date date not null,
  planned_end_date date not null,
  activation_key uuid not null,
  welcome_back_seen_at timestamptz,
  created_at timestamptz not null default now(),
  check (planned_end_at > start_at),
  check (planned_end_date >= start_date),
  check (days_used <= planned_end_date - start_date + 1),
  unique (user_id, activation_key)
);

create unique index if not exists vacation_periods_one_active_per_user
  on vacation_periods (user_id) where status = 'active';
create index if not exists vacation_periods_user_start_idx
  on vacation_periods (user_id, start_at desc);
create index if not exists vacation_periods_user_end_idx
  on vacation_periods (user_id, ended_at desc);
create index if not exists vacation_periods_expiry_idx
  on vacation_periods (planned_end_at) where status = 'active';

-- ── XP Booster (Poção de XP Duplo) ─────────────────────────────────────────
-- Inventory of consumable potions. quantity is capped by application logic
-- (see XP_BOOST_MAX), not by a raw counter.
create table if not exists user_potions (
  profile_id text not null references profiles(id) on delete cascade,
  item_type text not null,
  quantity integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (profile_id, item_type)
);

-- Purchase keys make potion grants safe to retry without charging twice.
create table if not exists xp_boost_purchase_requests (
  profile_id text not null references profiles(id) on delete cascade,
  idempotency_key uuid not null,
  requested_quantity integer not null,
  balance integer not null,
  potion_quantity integer not null,
  created_at timestamptz not null default now(),
  primary key (profile_id, idempotency_key)
);

-- Single active 2x XP boost per user at a time; `isActive` is implied by
-- `expires_at > now()`. Activating while one is already running is rejected.
create table if not exists active_xp_boost (
  profile_id text primary key references profiles(id) on delete cascade,
  multiplier integer not null default 2,
  activated_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists active_xp_boost_expires_idx on active_xp_boost(expires_at);

-- ── Double Coins event booster (Poção de Moedas em Dobro) ─────────────────
-- Same shape as the XP boost tables; inventory lives in user_potions with
-- item_type='coin_boost_2x'. Premium users get permanent 2x coins; an active
-- potion stacks on top for up to 4x.
create table if not exists active_coin_boost (
  profile_id text primary key references profiles(id) on delete cascade,
  multiplier integer not null default 2,
  activated_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists active_coin_boost_expires_idx on active_coin_boost(expires_at);

create table if not exists coin_boost_purchase_requests (
  profile_id text not null references profiles(id) on delete cascade,
  idempotency_key uuid not null,
  requested_quantity integer not null,
  balance integer not null,
  potion_quantity integer not null,
  created_at timestamptz not null default now(),
  primary key (profile_id, idempotency_key)
);

-- ── Monthly Recaps ──────────────────────────────────────────────────────────
create table if not exists monthly_recaps (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  recap_month date not null,
  total_focus_minutes integer not null default 0,
  longest_streak integer not null default 0,
  streak_start_date date,
  streak_end_date date,
  streak_is_alive boolean not null default false,
  league_tier text,
  league_at_start text,
  league_promoted boolean default false,
  productivity_tag text,
  total_xp integer not null default 0,
  xp_sources jsonb,
  coins_gained integer not null default 0,
  coins_spent integer not null default 0,
  missions_completed integer not null default 0,
  goals_completed integer not null default 0,
  achievements_unlocked integer not null default 0,
  top_focus_category text,
  generation_number integer not null default 1,
  status text not null default 'live',
  has_been_shared boolean default false,
  generated_at timestamptz not null default now(),
  finalized_at timestamptz,
  unique (profile_id, recap_month),
  constraint monthly_recaps_status_check check (status = any (array['live'::text, 'final'::text]))
);

-- Capture o XP total do usuário (acumulado) no momento em que o recap é gerado.
alter table monthly_recaps add column if not exists total_xp integer not null default 0;
alter table monthly_recaps add column if not exists coins_gained integer not null default 0;
alter table monthly_recaps add column if not exists coins_spent integer not null default 0;
alter table monthly_recaps add column if not exists missions_completed integer not null default 0;
alter table monthly_recaps add column if not exists goals_completed integer not null default 0;
alter table monthly_recaps add column if not exists achievements_unlocked integer not null default 0;
alter table monthly_recaps add column if not exists top_focus_category text;
alter table monthly_recaps add column if not exists finalized_at timestamptz;
create index if not exists monthly_recaps_finalized_at_idx
  on monthly_recaps(finalized_at desc)
  where finalized_at is not null;
create index if not exists monthly_recaps_top_focus_category_idx
  on monthly_recaps(top_focus_category)
  where top_focus_category is not null;

-- ── Monthly Recap History ───────────────────────────────────────────────────
-- Snapshot da geração anterior antes de cada upsert, para histórico.
create table if not exists monthly_recap_history (
  id integer primary key generated always as identity,
  recap_id bigint not null references monthly_recaps(id) on delete cascade,
  profile_id text not null,
  recap_month date not null,
  total_focus_minutes integer not null default 0,
  longest_streak integer not null default 0,
  streak_start_date date,
  streak_end_date date,
  streak_is_alive boolean not null default false,
  league_at_start text,
  league_at_end text,
  league_promoted boolean default false,
  productivity_tag text,
  garden_count integer not null default 0,
  total_xp integer not null default 0,
  xp_sources jsonb,
  generation_number integer not null,
  generation_count integer not null,
  coins_gained integer not null default 0,
  coins_spent integer not null default 0,
  missions_completed integer not null default 0,
  goals_completed integer not null default 0,
  achievements_unlocked integer not null default 0,
  top_focus_category text,
  generated_at timestamptz not null default now()
);

create index if not exists monthly_recap_history_recap_id_idx
  on monthly_recap_history(recap_id);

alter table monthly_recap_history add column if not exists coins_gained integer not null default 0;
alter table monthly_recap_history add column if not exists coins_spent integer not null default 0;
alter table monthly_recap_history add column if not exists missions_completed integer not null default 0;
alter table monthly_recap_history add column if not exists goals_completed integer not null default 0;
alter table monthly_recap_history add column if not exists achievements_unlocked integer not null default 0;
alter table monthly_recap_history add column if not exists top_focus_category text;

-- ── Seed streak shield designs ──────────────────────────────────────────
insert into streak_shield_designs (id, name, description, image_url, icon_url, price, rarity, sort_order) values
  ('shield_basic',     'Escudo Básico',          'Proteção simples e eficaz para sua sequência',        '/streak/shield_basic.png',     '/streak/shield_basic_icon.png',     200, 'common',    1),
  ('shield_energy',    'Escudo de Energia',      'Escudo que brilha com sua energia',              '/streak/shield_energy.png',    '/streak/shield_energy_icon.png',    400, 'uncommon',  2),
  ('shield_fire',      'Escudo de Fogo',         'Proteção flamejante para guerreiros do foco',     '/streak/shield_fire.png',      '/streak/shield_fire_icon.png',      600, 'rare',      3),
  ('shield_crystal',   'Escudo de Cristal',      'Defesa transparente com poder arcano',            '/streak/shield_crystal.png',   '/streak/shield_crystal_icon.png',   800, 'rare',      4),
  ('shield_golden',    'Escudo Dourado',         'O escudo definitivo para campeões',              '/streak/shield_golden.png',    '/streak/shield_golden_icon.png',    1000, 'epic',      5),
  ('shield_legendary','Escudo Lendário',       'A proteção suprema, digna das lendas',            '/streak/shield_legendary.png', '/streak/shield_legendary_icon.png', 1500, 'legendary', 6)
on conflict (id) do update set
  name = excluded.name,
  description = excluded.description,
  image_url = excluded.image_url,
  icon_url = excluded.icon_url,
  price = excluded.price,
  rarity = excluded.rarity,
  sort_order = excluded.sort_order;

-- ── Seed avatar decorations ─────────────────────────────────────────────────
insert into avatar_decorations (id, name, description, image_url, price, rarity, sort_order) values
  ('frame_fire',     'Anel de Fogo',     'Um anel flamejante que envolve seu avatar',      '/decorations/frame_fire.svg',    500,  'common',    1),
  ('frame_crystal',  'Cristal Brilhante', 'Fragmentos de cristal com brilho etéreo',       '/decorations/frame_crystal.svg',  800,  'rare',      2),
  ('frame_aura',     'Aura Dourada',      'Uma aura dourada que pulsa com energia',        '/decorations/frame_aura.svg',     1200, 'epic',      3),
  ('frame_nucleo',   'Núcleo Cósmico',    'Um portal cósmico de poder absoluto',           '/decorations/frame_nucleo.svg',   2000, 'legendary', 4),
  ('frame_nature',   'Natureza Viva',     'Folhas e vines que crescem ao redor',           '/decorations/frame_nature.svg',   600,  'common',    5),
  ('frame_electric', 'Raio Elétrico',     'Faíscas elétricas que circundam o avatar',      '/decorations/frame_electric.svg', 700,  'common',    6),
  ('frame_cosmic',   'Nebulosa',          'Névoa cósmica com estrelas cintilantes',        '/decorations/frame_cosmic.svg',   1500, 'epic',      7),
  ('frame_diamond',  'Diamante Puro',     'Um frame de diamante com reflexos perfeitos',   '/decorations/frame_diamond.svg',  1800, 'legendary', 8),
  ('frame_hotel',    'Hotel Synthwave',   'Moldura neon inspirada no Hotel Synthwave',     '/decorations/EVENTs/PREMIUM/hote_synthwave.png', 0, 'legendary', 9),
  ('frame_palm',     'Coqueiro Synthwave','Moldura neon com coqueiros tropicais',           '/decorations/EVENTs/PREMIUM/palm_tree.png', 0,  'legendary', 10),
  ('frame_sunset',   'Sol Synthwave',     'Moldura neon com um sol de synthwave',           '/decorations/EVENTs/PREMIUM/sun.png', 0, 'legendary', 11)
on conflict (id) do update set
  name = excluded.name,
  description = excluded.description,
  image_url = excluded.image_url,
  price = excluded.price,
  rarity = excluded.rarity,
  sort_order = excluded.sort_order;

-- ── Seed seasonal avatar frames (season_id links to src/config/seasons.ts) ──
insert into avatar_decorations (id, name, description, image_url, price, rarity, sort_order, season_id) values
  ('frame_halloween_cobweb',  'Teia de Aranha',   'Teias de aranha nos cantos do anel',            '/assets/seasons/halloween/frames/frame_halloween_cobweb.png',   3000, 'legendary',      101, 'halloween'),
  ('frame_halloween_moon',    'Lua Assombrada',   'Lua cheia com brilho espectral',               '/assets/seasons/halloween/frames/frame_halloween_moon.png',     3200, 'legendary',      102, 'halloween'),
  ('frame_halloween_bones',   'Ossos',            'Anel feito de ossinhos cruzados',              '/assets/seasons/halloween/frames/frame_halloween_bones.png',    3300, 'legendary',      103, 'halloween'),
  ('frame_halloween_flame',   'Chama Roxa',       'Chamas roxas animadas ao redor do avatar',     '/assets/seasons/halloween/frames/frame_halloween_flame.png',    3500, 'legendary', 104, 'halloween'),
  ('frame_xmas_candy_cane',   'Bengala Doce',     'Anel de bengalas doces vermelho e branco',     '/assets/seasons/christmas/frames/frame_xmas_candy_cane.png',    3000, 'legendary',      101, 'christmas'),
  ('frame_xmas_snowflake',    'Flocos de Neve',   'Flocos de neve crystalline no anel',           '/assets/seasons/christmas/frames/frame_xmas_snowflake.png',     3200, 'legendary',      102, 'christmas'),
  ('frame_xmas_holly',        'Azevinho',         'Folhas de azevinho com bagas vermelhas',       '/assets/seasons/christmas/frames/frame_xmas_holly.png',         3300, 'legendary',      103, 'christmas'),
  ('frame_xmas_lights',       'Pisca-Pisca',      'Luzes douradas de Natal piscando no anel',     '/assets/seasons/christmas/frames/frame_xmas_lights.png',        3500, 'legendary', 104, 'christmas'),
  ('frame_newyear_confetti',  'Confete Dourado',   'Confetes dourados caindo no anel',             '/assets/seasons/newyear/frames/frame_newyear_confetti.png',     3000, 'legendary',      101, 'newyear'),
  ('frame_newyear_neon',      'Neon Ano Novo',    'Anel neon estilo festa de ano novo',           '/assets/seasons/newyear/frames/frame_newyear_neon.png',         3200, 'legendary',      102, 'newyear'),
  ('frame_newyear_sparkler',  'Estrelinha',       'Vela de estrelinha brilhando',                '/assets/seasons/newyear/frames/frame_newyear_sparkler.png',     3300, 'legendary',      103, 'newyear'),
  ('frame_newyear_countdown', 'Contagem Regressiva','Números regressivos marcando a virada',      '/assets/seasons/newyear/frames/frame_newyear_countdown.png',    3500, 'legendary', 104, 'newyear'),
  ('frame_easter_flowers',    'Coroa de Flores',  'Coroa de flores primaveris',                  '/assets/seasons/easter/frames/frame_easter_flowers.png',       3000, 'legendary',      101, 'easter'),
  ('frame_easter_eggs',       'Ovos Pastel',      'Ovos de páscoa em tons pastel',               '/assets/seasons/easter/frames/frame_easter_eggs.png',          3200, 'legendary',      102, 'easter'),
  ('frame_easter_ears',       'Orelhas de Coelho','Orelhas de coelho sobre o avatar',            '/assets/seasons/easter/frames/frame_easter_ears.png',          3300, 'legendary',      103, 'easter'),
  ('frame_easter_butterflies','Borboletas',       'Borboletas e vinhas primaveris animadas',      '/assets/seasons/easter/frames/frame_easter_butterflies.png',   3500, 'legendary', 104, 'easter')
on conflict (id) do update set
  name = excluded.name,
  description = excluded.description,
  image_url = excluded.image_url,
  price = excluded.price,
  rarity = excluded.rarity,
  sort_order = excluded.sort_order,
  season_id = excluded.season_id;

-- ── Calendar: time fields + external sync ──────────────────────────────────
ALTER TABLE weekly_plans ADD COLUMN IF NOT EXISTS start_time time;
ALTER TABLE weekly_plans ADD COLUMN IF NOT EXISTS end_time time;
ALTER TABLE weekly_plans ADD COLUMN IF NOT EXISTS all_day boolean NOT NULL DEFAULT true;
ALTER TABLE weekly_plans ADD COLUMN IF NOT EXISTS reminder_offset_min int;

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS start_time time;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS end_time time;

-- Google Calendar sync (Premium) — espelha migrations/2026-12-07-google-calendar-sync.sql.
-- Schema usado pelo motor em src/lib/calendar-sync.ts: profile_id como PK,
-- tokens AES-256-GCM em *_enc, calendar_event_map (energyOS ↔ Google) e
-- external_calendar_events (cache read-only de eventos do Google).

CREATE TABLE IF NOT EXISTS calendar_connections (
  profile_id text PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  google_email text,
  refresh_token_enc text NOT NULL,
  access_token_enc text,
  access_token_expires_at timestamptz,
  calendar_id text,
  sync_token text,
  sync_enabled boolean NOT NULL DEFAULT true,
  sync_dirty boolean NOT NULL DEFAULT false,
  last_sync_at timestamptz,
  last_sync_error text,
  granted_scopes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS calendar_event_map (
  profile_id text NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  energyos_kind text NOT NULL,
  energyos_id text NOT NULL,
  google_event_id text NOT NULL,
  google_ical_uid text,
  direction text NOT NULL DEFAULT 'push' CHECK (direction IN ('push','pull','both')),
  status text NOT NULL DEFAULT 'synced' CHECK (status IN ('synced','pending','error','deleted')),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, energyos_kind, energyos_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS calendar_event_map_gcal_uidx
  ON calendar_event_map (profile_id, google_event_id);
CREATE INDEX IF NOT EXISTS calendar_event_map_status_idx
  ON calendar_event_map (profile_id, status) WHERE status <> 'synced';

CREATE TABLE IF NOT EXISTS external_calendar_events (
  profile_id text NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  google_event_id text NOT NULL,
  calendar_id text,
  title text NOT NULL,
  description text,
  start_at timestamptz,
  end_at timestamptz,
  is_all_day boolean NOT NULL DEFAULT false,
  recurrence text[],
  html_link text,
  status text NOT NULL DEFAULT 'confirmed',
  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, google_event_id)
);
CREATE INDEX IF NOT EXISTS external_calendar_events_range_idx
  ON external_calendar_events (profile_id, start_at);

-- ── Category unification: backfill legacy text columns → categories(id) ────
-- Bancos existentes ainda não possuem a coluna category_id (instalações novas
-- já a declaram no create table). Adicionamos de forma idempotente para ambos.
alter table goals add column if not exists category_id bigint;
alter table tasks add column if not exists category_id bigint;
alter table kanban_tasks add column if not exists category_id bigint;
alter table weekly_plans add column if not exists category_id bigint;
do $$
begin
  if exists (select 1 from information_schema.columns where table_name = 'goals' and column_name = 'category') then
    update goals g set category_id = c.id
    from categories c
    where g.category_id is null and c.user_id is null
      and c.name = case g.category
        when 'sono' then 'Sono'
        when 'estudo' then 'Estudo'
        when 'treino' then 'Treino'
        when 'foco' then 'Foco'
        else 'Outros'
      end;
  end if;

  if exists (select 1 from information_schema.columns where table_name = 'tasks' and column_name = 'category') then
    update tasks t set category_id = c.id
    from categories c
    where t.category_id is null and c.user_id is null
      and c.name = case t.category
        when 'FOCO' then 'Foco'
        when 'CORPO' then 'Treino'
        else 'Outros'
      end;
  end if;

  if exists (select 1 from information_schema.columns where table_name = 'kanban_tasks' and column_name = 'category') then
    update kanban_tasks k set category_id = c.id
    from categories c
    where k.category_id is null and c.user_id is null
      and c.name = case k.category
        when 'FOCO' then 'Foco'
        when 'CORPO' then 'Treino'
        else 'Outros'
      end;
  end if;

  if exists (select 1 from information_schema.columns where table_name = 'weekly_plans' and column_name = 'category') then
    update weekly_plans w set category_id = c.id
    from categories c
    where w.category_id is null and c.user_id is null
      and c.name = case w.category
        when 'FOCO' then 'Foco'
        when 'CORPO' then 'Treino'
        else 'Outros'
      end;
  end if;
end $$;

do $$
declare
  missing_count bigint;
begin
  select count(*) into missing_count from goals where category_id is null;
  if missing_count > 0 then
    raise exception '% goals have no mapped category; resolve category data before enforcing the category foreign key', missing_count;
  end if;
  select count(*) into missing_count from tasks where category_id is null;
  if missing_count > 0 then
    raise exception '% tasks have no mapped category; resolve category data before enforcing the category foreign key', missing_count;
  end if;
  select count(*) into missing_count from kanban_tasks where category_id is null;
  if missing_count > 0 then
    raise exception '% kanban tasks have no mapped category; resolve category data before enforcing the category foreign key', missing_count;
  end if;
  select count(*) into missing_count from weekly_plans where category_id is null;
  if missing_count > 0 then
    raise exception '% weekly plans have no mapped category; resolve category data before enforcing the category foreign key', missing_count;
  end if;

  if exists (select 1 from goals g left join categories c on c.id = g.category_id where c.id is null)
     or exists (select 1 from tasks t left join categories c on c.id = t.category_id where c.id is null)
     or exists (select 1 from kanban_tasks k left join categories c on c.id = k.category_id where c.id is null)
     or exists (select 1 from weekly_plans w left join categories c on c.id = w.category_id where c.id is null) then
    raise exception 'A category_id references a missing category; resolve category data before enforcing foreign keys';
  end if;
end $$;

alter table goals alter column category_id set not null;
alter table tasks alter column category_id set not null;
alter table kanban_tasks alter column category_id set not null;
alter table weekly_plans alter column category_id set not null;

-- FK constraints para bancos existentes (em instalações novas já vêm do create table).
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'goals'::regclass and conname = 'goals_category_id_fkey') then
    alter table goals add constraint goals_category_id_fkey foreign key (category_id) references categories(id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'tasks'::regclass and conname = 'tasks_category_id_fkey') then
    alter table tasks add constraint tasks_category_id_fkey foreign key (category_id) references categories(id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'kanban_tasks'::regclass and conname = 'kanban_tasks_category_id_fkey') then
    alter table kanban_tasks add constraint kanban_tasks_category_id_fkey foreign key (category_id) references categories(id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'weekly_plans'::regclass and conname = 'weekly_plans_category_id_fkey') then
    alter table weekly_plans add constraint weekly_plans_category_id_fkey foreign key (category_id) references categories(id);
  end if;
end $$;

create index if not exists goals_category_id_idx on goals(category_id);
create index if not exists tasks_category_id_idx on tasks(category_id);
create index if not exists kanban_tasks_category_id_idx on kanban_tasks(category_id);
create index if not exists weekly_plans_category_id_idx on weekly_plans(category_id);

-- Colunas legadas de texto não são mais usadas pela aplicação.
alter table goals drop constraint if exists goals_category_check;
alter table goals drop column if exists category;
alter table tasks drop column if exists category;
alter table kanban_tasks drop column if exists category;
alter table weekly_plans drop column if exists category;

-- ── User Auras (energia ownership) ────────────────────────────────────────
create table if not exists user_auras (
  profile_id text not null references profiles(id) on delete cascade,
  aura_type text not null check (aura_type in ('flame','water','thunder','ice','wind','metal','poison','earth','light','shadow','cosmic','crystal','jack_o_lantern','ghost','witch_hat','santa_hat','xmas_wreath','xmas_tree','fireworks','champagne','midnight_clock','easter_egg','bunny','easter_basket')),
  unlocked_at timestamptz not null default now(),
  primary key (profile_id, aura_type)
);

delete from user_auras where aura_type in ('nature','solar');
alter table user_auras drop constraint if exists user_auras_aura_type_check;
alter table user_auras add constraint user_auras_aura_type_check check (aura_type in ('flame','water','thunder','ice','wind','metal','poison','earth','light','shadow','cosmic','crystal','jack_o_lantern','ghost','witch_hat','santa_hat','xmas_wreath','xmas_tree','fireworks','champagne','midnight_clock','easter_egg','bunny','easter_basket'));

insert into user_auras (profile_id, aura_type)
select p.id, 'flame' from profiles p
on conflict do nothing;

insert into user_auras (profile_id, aura_type)
select p.id, 'water' from profiles p
on conflict do nothing;

-- ── Metas única (one-time/lifetime) ──────────────────────────────────────
-- Habilita a frequência 'unique' em instalações existentes (metas que
-- acontecem uma vez na vida, como "virar um navy seal" — não diária/semanal/mensal.

alter table goals drop constraint if exists goals_frequency_check;
alter table goals add constraint goals_frequency_check check (frequency in ('daily','weekly','monthly','unique'));

create index if not exists user_auras_profile_idx on user_auras(profile_id);

-- ── goal_logs: check-ins por dia das metas ──────────────────────────────────
-- O progresso do período NÃO é mais um flag/valor permanente na meta: é
-- derivado por soma dos logs do período corrente. O UNIQUE (goal_id, log_date)
-- é o registro por meta por dia. Espelha o ensureGoalLogsSchema de
-- src/lib/db/goal-logs.ts (idempotente; o app também cria em runtime).
create table if not exists goal_logs (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  goal_id bigint not null references goals(id) on delete cascade,
  log_date date not null,
  amount numeric(8,2) not null default 1 check (amount >= 0),
  created_at timestamptz not null default now(),
  unique (goal_id, log_date)
);
create index if not exists goal_logs_profile_date_idx on goal_logs(profile_id, log_date);
-- ── Fase 1: terminologia HÁBITO / META / PLANEJAMENTO ─────────────────────────
-- Espelha scripts/migrate-terminology.mjs (idempotente).
--
-- HÁBITO = a antiga "Tarefa diária" (profile_daily_tasks) — repete todo dia.
--   daily_task_log guarda a conclusão por dia com doc_id determinístico
--   `${habitId}_${YYYY-MM-DD}` (gerado pelo próprio banco).
-- META = goals sem frequência: alvo + unidade + prazo, concluída uma única vez.
-- PLANEJAMENTO = planner_items (UM doc por item, nunca por ocorrência) +
--   planner_completions com doc_id `${itemId}_${YYYY-MM-DD}`.
alter table profile_daily_tasks add column if not exists category_id bigint;
alter table profile_daily_tasks add column if not exists migrated_from_goal_id bigint;
create index if not exists profile_daily_tasks_migrated_idx on profile_daily_tasks(migrated_from_goal_id);
alter table daily_task_log add column if not exists doc_id text
  generated always as (
    task_id::text || '_' ||
    lpad(extract(year from log_date)::text, 4, '0') || '-' ||
    lpad(extract(month from log_date)::text, 2, '0') || '-' ||
    lpad(extract(day from log_date)::text, 2, '0')
  ) stored;

alter table goals add column if not exists unit text;
alter table goals add column if not exists deadline date;
alter table goals add column if not exists completed_at timestamptz;
alter table goals add column if not exists progress_reset_at timestamptz;
alter table goals add column if not exists migrated_at timestamptz;
alter table goals add column if not exists migrated_to text check (migrated_to in ('habit','goal'));
alter table goals alter column frequency set default 'unique';
create index if not exists goals_profile_deadline_idx on goals(profile_id, deadline);

create table if not exists planner_items (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  title text not null,
  category_id bigint not null references categories(id),
  kind text not null default 'task' check (kind in ('task','event')),
  date date not null,
  time time,
  all_day boolean not null default true,
  recurrence_type text not null default 'none' check (recurrence_type in ('none','weekly','monthly','yearly')),
  recurrence_weekdays smallint[] not null default '{}',
  recurrence_interval_weeks smallint,
  recurrence_until date,
  skipped_dates date[] not null default '{}',
  migrated_from_plan_id bigint,
  created_at timestamptz not null default now()
);
create index if not exists planner_items_profile_date_idx on planner_items(profile_id, date);
create index if not exists planner_items_migrated_idx on planner_items(migrated_from_plan_id);

create table if not exists planner_completions (
  item_id bigint not null references planner_items(id) on delete cascade,
  profile_id text not null references profiles(id) on delete cascade,
  completed_date date not null,
  completed_at timestamptz not null default now(),
  doc_id text generated always as (
    item_id::text || '_' ||
    lpad(extract(year from completed_date)::text, 4, '0') || '-' ||
    lpad(extract(month from completed_date)::text, 2, '0') || '-' ||
    lpad(extract(day from completed_date)::text, 2, '0')
  ) stored,
  primary key (item_id, completed_date)
);
create index if not exists planner_completions_profile_date_idx on planner_completions(profile_id, completed_date);

alter table weekly_plans add column if not exists migrated_at timestamptz;
alter table weekly_plans add column if not exists migrated_to text check (migrated_to in ('planner_item'));

-- Fixed daily mission: "Durma antes das 22h" check-in (18:00-21:59 SP window).
-- Unique (user_id, checkin_date) is the idempotency guard for the reward.
create table if not exists daily_sleep_checkins (
  id bigserial primary key,
  user_id text not null references profiles(id) on delete cascade,
  checkin_date date not null,
  created_at timestamptz not null default now(),
  unique (user_id, checkin_date)
);

create index if not exists daily_sleep_checkins_user_date_idx
  on daily_sleep_checkins(user_id, checkin_date);

-- ── Admin dashboard: bans, soft delete e auditoria ───────────────────────────
alter table profiles add column if not exists banned_until timestamptz;
alter table profiles add column if not exists ban_reason text;
alter table profiles add column if not exists banned_by text references profiles(id) on delete set null;
create index if not exists profiles_banned_until_idx on profiles (banned_until) where banned_until is not null;
alter table profiles add column if not exists deleted_at timestamptz;
alter table profiles add column if not exists deleted_by text references profiles(id) on delete set null;
create index if not exists profiles_deleted_at_idx on profiles (deleted_at) where deleted_at is not null;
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

-- ── Premium Smart Reminders (mirrors migrations/2026-12-19-premium-smart-reminders.sql) ──
alter table user_settings add column if not exists premium_reminders_enabled boolean not null default false;
alter table user_settings alter column premium_reminders_enabled set default false;
alter table user_settings add column if not exists reminder_quiet_start time not null default '22:30';
update user_settings set reminder_quiet_start = '22:30' where reminder_quiet_start is null;
alter table user_settings alter column reminder_quiet_start set default '22:30';
alter table user_settings alter column reminder_quiet_start set not null;
alter table user_settings add column if not exists reminder_quiet_end time not null default '05:00';
update user_settings set reminder_quiet_end = '05:00' where reminder_quiet_end is null;
alter table user_settings alter column reminder_quiet_end set default '05:00';
alter table user_settings alter column reminder_quiet_end set not null;
alter table user_settings add column if not exists reminder_daily_cap integer not null default 8;
update user_settings
   set reminder_daily_cap = 8
 where reminder_daily_cap is null or reminder_daily_cap < 4 or reminder_daily_cap > 12;
alter table user_settings alter column reminder_daily_cap set default 8;
alter table user_settings alter column reminder_daily_cap set not null;
alter table user_settings add column if not exists vacation_mode boolean not null default false;
alter table user_settings alter column vacation_mode set default false;
do $$ begin
  if not exists (
    select 1 from pg_constraint c
     where c.conrelid = 'user_settings'::regclass
       and c.conname = 'user_settings_reminder_daily_cap_range'
  ) then
    alter table user_settings
      add constraint user_settings_reminder_daily_cap_range
      check (reminder_daily_cap between 4 and 12);
  end if;
end $$;
create index if not exists idx_user_settings_premium_reminders
  on user_settings(premium_reminders_enabled);

create table if not exists premium_reminder_slots (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  reminder_type text not null,
  slot_index int not null check (slot_index in (1, 2)),
  enabled boolean not null default true,
  slot_time time not null,
  ignored_streak int not null default 0,
  acted_within_10m_count int not null default 0,
  suggested_time time,
  suggested_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (profile_id, reminder_type, slot_index)
);
create index if not exists premium_reminder_slots_profile_idx
  on premium_reminder_slots(profile_id);

create table if not exists push_subscriptions (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  device_name text,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  active boolean not null default true,
  failure_count int not null default 0,
  disabled_at timestamptz
);
alter table push_subscriptions add column if not exists device_name text;
alter table push_subscriptions add column if not exists active boolean not null default true;
alter table push_subscriptions add column if not exists user_agent text;
alter table push_subscriptions add column if not exists failure_count int not null default 0;
alter table push_subscriptions add column if not exists disabled_at timestamptz;
update push_subscriptions set failure_count = 0 where failure_count is null;
alter table push_subscriptions alter column failure_count set default 0;
alter table push_subscriptions alter column failure_count set not null;
create unique index if not exists push_subscriptions_endpoint_idx on push_subscriptions(endpoint);
create index if not exists push_subscriptions_profile_active_idx
  on push_subscriptions(profile_id) where disabled_at is null;
create index if not exists push_subscriptions_profile_idx
  on push_subscriptions(profile_id, active);

create table if not exists premium_reminder_events (
  id bigserial primary key,
  profile_id text not null references profiles(id) on delete cascade,
  reminder_type text not null,
  slot_index int not null check (slot_index in (1, 2)),
  event_date date not null,
  slot_time time not null,
  delivery_key text not null unique,
  channel text not null check (channel in ('push', 'local', 'in_app')),
  title text not null,
  body text not null,
  url text,
  scheduled_for timestamptz not null,
  sent_at timestamptz not null default now(),
  opened_at timestamptz,
  clicked_at timestamptz,
  dismissed_at timestamptz,
  acted_at timestamptz
);
create index if not exists premium_reminder_events_profile_date_idx
  on premium_reminder_events(profile_id, event_date desc);
create index if not exists premium_reminder_events_slot_idx
  on premium_reminder_events(profile_id, reminder_type, slot_index, sent_at desc);

-- Per-user daily quota for signed Cloudinary upload grants (media-sign route).
create table if not exists media_sign_grants (
  profile_id text not null references profiles(id) on delete cascade,
  day date not null,
  grant_count integer not null default 0,
  primary key (profile_id, day)
);

-- Shared fixed-window rate-limit counters (RATE_LIMIT_SHARED_STORE=postgres).
create table if not exists rate_limit_buckets (
  bucket_key text primary key,
  window_start bigint not null,
  count integer not null default 0
);

-- Task sharing (Phase 2): friend/group collaborators with role-based access.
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
