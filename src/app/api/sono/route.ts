import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { handleRoute, jsonOk } from "@/lib/http";
import { getSonoData, SONO_WINDOW_DAYS } from "@/lib/db/sono";

/**
 * GET /api/sono — dados do card combinado de sono+foco + hábitos da página Sono.
 *
 * Um único round por usuário: janela contígua dos últimos 30 dias (fuso local
 * do usuário; `America/Sao_Paulo` por padrão). O cliente reaproveita o mesmo
 * payload para os segmentos "7 dias"/"30 dias" sem refetch. Card 2 ("Sono ×
 * Foco") e Card 3 ("O que seu sono revela") são calculados no servidor.
 */
export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const data = await getSonoData(profileId, SONO_WINDOW_DAYS);
    return jsonOk(data);
  });
}
