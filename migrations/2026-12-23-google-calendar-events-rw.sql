-- Google Calendar write scope tracking (Phase 1: create/edit/delete events).
--
-- `granted_scopes` stores the space-delimited scope list returned by Google's
-- token endpoint. Rows created before this migration have NULL here and are
-- treated as legacy read-only grants: the planner keeps them read-only and
-- shows "Reconnect Google Calendar" until the user re-authorizes with
-- https://www.googleapis.com/auth/calendar.events.
--
-- Run `npm run db:migrate` only after backing up the database. This migration
-- is additive (nullable column, no data rewrite) and has not been applied
-- automatically by the app.

alter table calendar_connections add column if not exists granted_scopes text;
