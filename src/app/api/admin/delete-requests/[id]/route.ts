import type { NextRequest } from "next/server";
import { requireOwner } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { ValidationError } from "@/lib/db/validation";
import { decideDeleteRequest } from "@/lib/db/admin";

/** Owner aprova (soft delete) ou recusa um pedido de exclusão. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handleRoute(request, async () => {
    const owner = await requireOwner(request);
    const { id } = await params;
    const body = await readJsonBody(request);
    const decision = body.decision;
    if (decision !== "approve" && decision !== "reject") {
      throw new ValidationError('Decisão inválida. Use "approve" ou "reject".');
    }
    const note = typeof body.note === "string" ? body.note : undefined;
    const req = await decideDeleteRequest(
      { id: owner.profileId, role: "owner" },
      Number(id),
      decision === "approve",
      note,
    );
    return jsonOk({ ok: true, request: req });
  });
}
