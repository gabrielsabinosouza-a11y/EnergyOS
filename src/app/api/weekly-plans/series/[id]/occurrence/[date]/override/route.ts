import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { markCalendarDirty } from "@/lib/calendar-sync";
import { ensureWeeklyPlanSeriesSchema, updateOccurrenceOverride } from "@/lib/db/weekly-plans-series";

/** PATCH /api/weekly-plans/series/:id/occurrence/:date/override — edit single occurrence */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string; date: string }> }) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    await ensureWeeklyPlanSeriesSchema();
    await markCalendarDirty(profileId);
    const { id, date } = await params;
    const body = await readJsonBody(request);
    await updateOccurrenceOverride(profileId, Number(id), date, {
      title: body.title as string | undefined,
      categoryId: body.categoryId as number | undefined,
      startTime: body.startTime as string | null | undefined,
      reminderOffsetMin: body.reminderOffsetMin as number | null | undefined,
    });
    return jsonOk({ ok: true });
  });
}
