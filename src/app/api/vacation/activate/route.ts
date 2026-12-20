import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { activateVacation } from "@/lib/db/vacation";
import { assertObject, parseDate, ValidationError } from "@/lib/db/validation";

export async function POST(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const body = assertObject(await readJsonBody(request));
    const endDate = parseDate(body.endDate, "Vacation end date");
    if (typeof body.activationKey !== "string") {
      throw new ValidationError("Activation key is required.");
    }
    return jsonOk(await activateVacation(profileId, endDate, body.activationKey), 201);
  });
}
