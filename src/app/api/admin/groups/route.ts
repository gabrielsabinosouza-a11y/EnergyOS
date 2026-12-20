import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { ValidationError } from "@/lib/db/validation";
import { adminCreateGroup, listAdminGroups } from "@/lib/db/admin";

export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    await requireAdmin(request);
    return jsonOk({ groups: await listAdminGroups() });
  });
}

export async function POST(request: NextRequest) {
  return handleRoute(request, async () => {
    const admin = await requireAdmin(request);
    const body = await readJsonBody(request);
    const name = typeof body.name === "string" ? body.name : "";
    if (!name) throw new ValidationError("Informe o nome do grupo.");
    const description = typeof body.description === "string" ? body.description : null;
    const isPublic = body.isPublic === true;
    const group = await adminCreateGroup(admin.profileId, name, description, isPublic);
    return jsonOk({ group }, 201);
  });
}
