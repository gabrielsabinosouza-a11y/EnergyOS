import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { ValidationError } from "@/lib/db/validation";
import { adminAddGroupMember, adminRemoveGroupMember } from "@/lib/db/admin";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    const admin = await requireAdmin(request);
    const { id } = await params;
    const body = await readJsonBody(request);
    const memberId = typeof body.memberId === "string" ? body.memberId : "";
    if (!memberId) throw new ValidationError("Informe o usuário a adicionar.");
    await adminAddGroupMember(admin.profileId, Number(id), memberId);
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
    const memberId = request.nextUrl.searchParams.get("memberId") ?? "";
    if (!memberId) throw new ValidationError("Informe o usuário a remover.");
    await adminRemoveGroupMember(admin.profileId, Number(id), memberId);
    return jsonOk({ ok: true });
  });
}
