import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { acknowledgeVacationWelcomeBack } from "@/lib/db/vacation";
import { assertObject, ValidationError } from "@/lib/db/validation";

export async function POST(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const body = assertObject(await readJsonBody(request));
    if (typeof body.periodId !== "string") {
      throw new ValidationError("Vacation period is required.");
    }
    await acknowledgeVacationWelcomeBack(profileId, body.periodId);
    return jsonOk({ ok: true });
  });
}
