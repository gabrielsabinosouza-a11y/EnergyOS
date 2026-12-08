import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { ValidationError } from "@/lib/db/validation";
import { adminSetUserRole, getAdminUserDetail } from "@/lib/db/admin";

/** Promove a admin (role: "admin") ou remove admin (role: "user"). */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(async () => {
    const admin = await requireAdmin(request);
    const { id } = await params;
    const body = await readJsonBody(request);
    const role = body.role;
    if (role !== "admin" && role !== "user") {
      throw new ValidationError('Papel inválido. Use "admin" ou "user".');
    }
    await adminSetUserRole(admin.profileId, id, role);
    return jsonOk({ ok: true, user: await getAdminUserDetail(id) });
  });
}
