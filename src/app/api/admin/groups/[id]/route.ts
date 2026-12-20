import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { ValidationError } from "@/lib/db/validation";
import { adminRenameGroup, adminDeleteGroup, listAdminGroups } from "@/lib/db/admin";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    await requireAdmin(request);
    const { id } = await params;
    const groupId = Number(id);
    const groups = await listAdminGroups();
    const group = groups.find((g) => g.id === groupId);
    if (!group) throw new ValidationError("Grupo não encontrado.");
    return jsonOk({ group });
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
    if (typeof body.name !== "string" || !body.name.trim()) {
      throw new ValidationError("Informe o novo nome do grupo.");
    }
    await adminRenameGroup(admin.profileId, Number(id), body.name);
    return jsonOk({ ok: true });
  });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    const admin = await requireAdmin(request);
    const { id } = await params;
    await adminDeleteGroup(admin.profileId, Number(id));
    return jsonOk({ ok: true });
  });
}
