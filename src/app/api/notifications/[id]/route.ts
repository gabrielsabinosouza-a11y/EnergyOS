import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { handleRoute, jsonOk } from "@/lib/http";
import { dismissNotification, markNotificationRead } from "@/lib/db/notifications";
import { BadRequestError, NotFoundError } from "@/lib/errors";

type RouteContext = { params: Promise<{ id: string }> };

function parseId(value: string): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new BadRequestError("Notificação inválida.");
  return id;
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const id = parseId((await params).id);
    if (!(await markNotificationRead(profileId, id))) throw new NotFoundError("Notificação não encontrada.");
    return jsonOk({ ok: true });
  }, { route: "/api/notifications/[id]", method: "PATCH" });
}

export async function DELETE(request: NextRequest, { params }: RouteContext) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const id = parseId((await params).id);
    if (!(await dismissNotification(profileId, id))) throw new NotFoundError("Notificação não encontrada.");
    return jsonOk({ ok: true });
  }, { route: "/api/notifications/[id]", method: "DELETE" });
}
