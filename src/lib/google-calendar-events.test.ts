import assert from "node:assert/strict";
import test from "node:test";
import {
  buildGoogleEventBody,
  buildGoogleEventTimes,
  calendarEventFromCacheRow,
  googleEventFromRaw,
  googleWriteAccessError,
  GoogleCalendarEventError,
  mapGoogleHttpError,
  parseGoogleEventInput,
  parseGoogleEventScope,
  rawEventMetadata,
  resolveMutationTarget,
  zonedDateTimeToUtcIso,
  type ExternalEventCacheRow,
} from "./google-calendar-events";
import { GOOGLE_CALENDAR_WRITE_SCOPE } from "./calendar-sync";

const validTimed = {
  title: "  Reunião  ",
  description: "  Pauta  ",
  date: "2026-12-25",
  allDay: false,
  startTime: "09:00",
  endTime: "10:30",
};

test("parseGoogleEventInput validates and normalizes event payloads", () => {
  assert.deepEqual(parseGoogleEventInput(validTimed), {
    title: "Reunião",
    description: "Pauta",
    date: "2026-12-25",
    allDay: false,
    startTime: "09:00",
    endTime: "10:30",
  });

  assert.deepEqual(
    parseGoogleEventInput({ title: "Feriado", date: "2026-12-25", allDay: true, startTime: "09:00" }),
    {
      title: "Feriado",
      description: "",
      date: "2026-12-25",
      allDay: true,
      startTime: null,
      endTime: null,
    },
  );

  assert.throws(() => parseGoogleEventInput({ ...validTimed, title: "   " }), /título/);
  assert.throws(() => parseGoogleEventInput({ ...validTimed, title: "x".repeat(201) }), /200/);
  assert.throws(() => parseGoogleEventInput({ ...validTimed, date: "2026-02-30" }), /Data/);
  assert.throws(() => parseGoogleEventInput({ ...validTimed, allDay: "yes" }), /dia inteiro/);
  assert.throws(() => parseGoogleEventInput({ ...validTimed, startTime: null }), /horários/);
  assert.throws(() => parseGoogleEventInput({ ...validTimed, startTime: "9:00" }), /HH:MM/);
  assert.throws(() => parseGoogleEventInput({ ...validTimed, endTime: "09:00" }), /posterior/);
  assert.throws(() => parseGoogleEventInput({ ...validTimed, description: "x".repeat(5001) }), /5000/);
});

test("parseGoogleEventScope accepts only this/all and ignores empty values", () => {
  assert.equal(parseGoogleEventScope(undefined), undefined);
  assert.equal(parseGoogleEventScope(null), undefined);
  assert.equal(parseGoogleEventScope(""), undefined);
  assert.equal(parseGoogleEventScope("this"), "this");
  assert.equal(parseGoogleEventScope("all"), "all");
  assert.throws(() => parseGoogleEventScope("series"), /recorrência/);
});

test("all-day events use exclusive UTC dates and timed events convert Sao Paulo wall clock to UTC", () => {
  const allDay = buildGoogleEventTimes({
    title: "Feriado",
    description: "",
    date: "2026-12-25",
    allDay: true,
    startTime: null,
    endTime: null,
  });
  assert.deepEqual(allDay, {
    start: { date: "2026-12-25" },
    end: { date: "2026-12-26" },
  });

  // America/Sao_Paulo is UTC-3 year-round since 2019.
  assert.equal(zonedDateTimeToUtcIso("2026-12-25", "09:00"), "2026-12-25T12:00:00.000Z");
  assert.equal(zonedDateTimeToUtcIso("2026-12-25", "10:30"), "2026-12-25T13:30:00.000Z");

  const timed = buildGoogleEventTimes({
    title: "Reunião",
    description: "",
    date: "2026-12-25",
    allDay: false,
    startTime: "09:00",
    endTime: "10:30",
  });
  assert.deepEqual(timed, {
    start: { dateTime: "2026-12-25T12:00:00.000Z", timeZone: "America/Sao_Paulo" },
    end: { dateTime: "2026-12-25T13:30:00.000Z", timeZone: "America/Sao_Paulo" },
  });

  const body = buildGoogleEventBody(parseGoogleEventInput(validTimed));
  assert.equal(body.summary, "Reunião");
  assert.equal(body.description, "Pauta");
  assert.deepEqual(body.start, timed.start);
  assert.deepEqual(body.end, timed.end);
});

test("raw metadata extracts etag and recurrence identity from cached JSON", () => {
  assert.deepEqual(rawEventMetadata(null), { etag: null, recurringEventId: null, isRecurring: false });
  assert.deepEqual(
    rawEventMetadata({ etag: '"abc"', recurringEventId: "master-1" }, "instance-1"),
    { etag: '"abc"', recurringEventId: "master-1", isRecurring: true },
  );
  // Master event carries recurrence rules but no recurringEventId; its own id identifies the series.
  assert.deepEqual(
    rawEventMetadata(JSON.stringify({ etag: '"m"', recurrence: ["RRULE:FREQ=WEEKLY"] }), "master-1"),
    { etag: '"m"', recurringEventId: "master-1", isRecurring: true },
  );
});

test("event DTOs map raw and cached rows including all-day and recurring instances", () => {
  const rawEvent = googleEventFromRaw(
    {
      id: "inst-1",
      summary: "Reunião semanal",
      description: "Pauta",
      start: { dateTime: "2026-12-25T12:00:00.000Z" },
      end: { dateTime: "2026-12-25T13:00:00.000Z" },
      htmlLink: "https://calendar.google.com/event?eid=1",
      etag: '"etag-1"',
      recurringEventId: "master-1",
    },
    "fallback",
  );
  assert.equal(rawEvent.id, "inst-1");
  assert.equal(rawEvent.title, "Reunião semanal");
  assert.equal(rawEvent.description, "Pauta");
  assert.equal(rawEvent.startAt, "2026-12-25T12:00:00.000Z");
  assert.equal(rawEvent.endAt, "2026-12-25T13:00:00.000Z");
  assert.equal(rawEvent.isAllDay, false);
  assert.equal(rawEvent.etag, '"etag-1"');
  assert.equal(rawEvent.recurringEventId, "master-1");
  assert.equal(rawEvent.isRecurring, true);

  const row: ExternalEventCacheRow = {
    google_event_id: "all-day-1",
    title: "Feriado",
    description: null,
    start_at: "2026-12-25T00:00:00.000Z",
    end_at: "2026-12-26T00:00:00.000Z",
    is_all_day: true,
    html_link: null,
    raw: { etag: '"etag-2"', start: { date: "2026-12-25" }, end: { date: "2026-12-26" } },
  };
  const cached = calendarEventFromCacheRow(row);
  assert.equal(cached.id, "all-day-1");
  assert.equal(cached.title, "Feriado");
  assert.equal(cached.isAllDay, true);
  assert.equal(cached.startAt, "2026-12-25T00:00:00.000Z");
  assert.equal(cached.endAt, "2026-12-26T00:00:00.000Z");
  assert.equal(cached.etag, '"etag-2"');
  assert.equal(cached.isRecurring, false);
});

test("resolveMutationTarget edits the occurrence for this and the series master for all", () => {
  const single = { id: "ev-1", recurringEventId: null, isRecurring: false };
  assert.deepEqual(resolveMutationTarget(single), { targetEventId: "ev-1", scope: "this" });
  assert.deepEqual(resolveMutationTarget(single, "all"), { targetEventId: "ev-1", scope: "this" });

  const recurring = { id: "inst-1", recurringEventId: "master-1", isRecurring: true };
  assert.deepEqual(resolveMutationTarget(recurring, "this"), { targetEventId: "inst-1", scope: "this" });
  assert.deepEqual(resolveMutationTarget(recurring, "all"), { targetEventId: "master-1", scope: "all" });

  for (const scope of [undefined, "invalid"] as const) {
    assert.throws(
      () => resolveMutationTarget(recurring, scope as never),
      (error: unknown) => {
        assert.ok(error instanceof GoogleCalendarEventError);
        assert.equal(error.code, "scope_required");
        assert.equal(error.status, 400);
        assert.equal(error.responseExtras.code, "scope_required");
        return true;
      },
    );
  }
});

test("googleWriteAccessError enforces Premium, connection, reconnect and full write scope", () => {
  const writeConn = { granted_scopes: GOOGLE_CALENDAR_WRITE_SCOPE, last_sync_error: null };
  assert.equal(googleWriteAccessError(writeConn, true), null);

  assert.deepEqual(
    googleWriteAccessError(writeConn, false),
    {
      status: 403,
      code: "premium_required",
      message: "A integração com o Google Calendar requer Premium.",
    },
  );
  assert.equal(googleWriteAccessError(null, true)?.code, "not_connected");
  assert.equal(
    googleWriteAccessError({ granted_scopes: GOOGLE_CALENDAR_WRITE_SCOPE, last_sync_error: "reconnect_required" }, true)?.code,
    "reconnect_required",
  );
  assert.equal(
    googleWriteAccessError({ granted_scopes: null, last_sync_error: null }, true)?.code,
    "reconnect_required",
  );
  assert.equal(
    googleWriteAccessError(
      { granted_scopes: "openid email https://www.googleapis.com/auth/calendar.events.owned.readonly", last_sync_error: null },
      true,
    )?.code,
    "reconnect_required",
  );
  assert.equal(
    googleWriteAccessError(
      { granted_scopes: "openid email https://www.googleapis.com/auth/calendar", last_sync_error: null },
      true,
    ),
    null,
  );
});

test("mapGoogleHttpError maps Google failures to structured client error codes", () => {
  const expectCode = (status: number, payload: unknown, code: string, httpStatus: number) => {
    const error = mapGoogleHttpError(status, payload);
    assert.ok(error instanceof GoogleCalendarEventError);
    assert.equal(error.code, code);
    assert.equal(error.status, httpStatus);
    assert.equal(error.responseExtras.code, code);
  };

  // ETag mismatch → edit conflict.
  expectCode(412, { error: { message: "Precondition Failed" } }, "conflict", 409);
  expectCode(401, { error: { message: "Invalid Credentials" } }, "reconnect_required", 403);
  expectCode(403, { error: { errors: [{ reason: "insufficientPermissions" }] } }, "reconnect_required", 403);
  expectCode(403, { error: { errors: [{ reason: "rateLimitExceeded" }] } }, "google_unavailable", 503);
  expectCode(403, { error: { message: "Forbidden" } }, "forbidden", 403);
  expectCode(404, {}, "not_found", 404);
  expectCode(410, { error: { message: "Gone" } }, "not_found", 404);
  expectCode(400, { error: { message: "Bad Request" } }, "google_rejected", 400);
  expectCode(429, {}, "google_unavailable", 503);
  expectCode(500, {}, "google_unavailable", 503);
  expectCode(418, {}, "google_unavailable", 502);
});
