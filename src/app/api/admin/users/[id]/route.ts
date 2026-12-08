import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { ValidationError } from "@/lib/db/validation";
import {
  adminRenameUser,
  adminSoftDeleteUser,
  adminRestoreUser,
  getAdminUserDetail,
} from "@/lib/db/admin";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(async () => {
    await requireAdmin(request);
    const { id } = await params;
    return jsonOk({ user: await getAdminUserDetail(id) });
  });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(async () => {
    const admin = await requireAdmin(request);
    const { id } = await params;
    const body = await readJsonBody(request);
    if (body.action === "restore") {
      await adminRestoreUser(admin.profileId, id);
      return jsonOk({ ok: true, user: await getAdminUserDetail(id) });
    }
    if (typeof body.displayName === "string") {
      await adminRenameUser(admin.profileId, id, body.displayName);
      return jsonOk({ ok: true, user: await getAdminUserDetail(id) });
    }
    throw new ValidationError("Nada para atualizar.");
  });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(async () => {
    const admin = await requireAdmin(request);
    const { id } = await params;
    await adminSoftDeleteUser(admin.profileId, id);
    return jsonOk({ ok: true });
  });
}
