-- Add language preference to user_settings
alter table user_settings add column if not exists language text not null default 'pt-BR' check (language in ('pt-BR', 'es', 'en'));
create index if not exists user_settings_language_idx on user_settings(language);
