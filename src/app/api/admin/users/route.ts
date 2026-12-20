import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { ValidationError } from "@/lib/db/validation";
import {
  adminCreateUser,
  listAdminUsers,
  type UserStatusFilter,
} from "@/lib/db/admin";

const STATUSES: UserStatusFilter[] = ["all", "active", "banned", "deleted", "premium", "admin"];

export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    await requireAdmin(request);
    const search = request.nextUrl.searchParams.get("search") ?? undefined;
    const statusParam = request.nextUrl.searchParams.get("status") ?? "all";
    const status = STATUSES.includes(statusParam as UserStatusFilter)
      ? (statusParam as UserStatusFilter)
      : "all";
    const page = Number(request.nextUrl.searchParams.get("page")) || 1;
    const pageSize = Number(request.nextUrl.searchParams.get("pageSize")) || 25;
    return jsonOk(await listAdminUsers({ search, status, page, pageSize }));
  });
}

export async function POST(request: NextRequest) {
  return handleRoute(request, async () => {
    await requireAdmin(request);
    const body = await readJsonBody(request);
    const email = typeof body.email === "string" ? body.email : "";
    const password = typeof body.password === "string" ? body.password : "";
    const displayName = typeof body.displayName === "string" ? body.displayName : "";
    if (!email || !password || !displayName) {
      throw new ValidationError("Informe nome, e-mail e senha iniciais.");
    }
    const user = await adminCreateUser({ email, password, displayName });
    return jsonOk({ user }, 201);
  });
}
