import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { ValidationError } from "@/lib/db/validation";
import {
  adminRenameUser,
  adminSoftDeleteUser,
  adminRestoreUser,
  getAdminUserDetail,
  requestUserDeletion,
} from "@/lib/db/admin";

const actorOf = (auth: { profileId: string; role: "user" | "admin" | "owner" }) => ({
  id: auth.profileId,
  role: auth.role === "owner" ? ("owner" as const) : ("admin" as const),
});

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    await requireAdmin(request);
    const { id } = await params;
    return jsonOk({ user: await getAdminUserDetail(id) });
  });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    const admin = await requireAdmin(request);
    const { id } = await params;
    const body = await readJsonBody(request);
    if (body.action === "restore") {
      await adminRestoreUser(actorOf(admin), id);
      return jsonOk({ ok: true, user: await getAdminUserDetail(id) });
    }
    if (typeof body.displayName === "string") {
      await adminRenameUser(actorOf(admin), id, body.displayName);
      return jsonOk({ ok: true, user: await getAdminUserDetail(id) });
    }
    throw new ValidationError("Nada para atualizar.");
  });
}

/**
 * Owner: exclusão direta (soft delete). Admin: cria solicitação pendente que
 * só o Owner pode aprovar — nada é excluído aqui.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    const admin = await requireAdmin(request);
    const { id } = await params;
    if (admin.role === "owner") {
      await adminSoftDeleteUser(actorOf(admin), id);
      return jsonOk({ ok: true, mode: "deleted" });
    }
    const body = (await readJsonBody(request).catch(() => ({}))) as { reason?: unknown };
    const reason = typeof body.reason === "string" ? body.reason : "";
    if (!reason.trim()) {
      throw new ValidationError("Informe o motivo da exclusão.");
    }
    const req = await requestUserDeletion(actorOf(admin), id, reason);
    return jsonOk({ ok: true, mode: "requested", request: req }, 202);
  });
}
