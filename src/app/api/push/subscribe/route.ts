import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import {
  getActiveSubscriptions,
  removeSubscription,
  upsertSubscription,
} from "@/lib/db/push-subscriptions";
import { isPushConfigured, vapidPublicKeyForClient } from "@/lib/push/web-push";

/** Reports push availability + the VAPID public key for PushManager.subscribe. */
export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    await requireAuth(request);
    return jsonOk({
      configured: isPushConfigured(),
      publicKey: vapidPublicKeyForClient(),
    });
  });
}

export async function POST(request: NextRequest) {
  return handleRoute(request, async (ctx) => {
    const { profileId } = await requireAuth(request);
    ctx.profileId = profileId;
    const body = await readJsonBody(request);
    const endpoint = typeof body.endpoint === "string" ? body.endpoint : null;
    const keys = body.keys as { p256dh?: unknown; auth?: unknown } | undefined;
    const p256dh = keys?.p256dh;
    const auth = keys?.auth;
    if (!endpoint || typeof p256dh !== "string" || typeof auth !== "string") {
      return jsonOk({ error: "Inscrição de push inválida." }, 400);
    }
    await upsertSubscription({
      profileId,
      endpoint,
      p256dh,
      auth,
      userAgent: request.headers.get("user-agent"),
    });
    return jsonOk({ ok: true, subscriptions: (await getActiveSubscriptions(profileId)).length });
  });
}

export async function DELETE(request: NextRequest) {
  return handleRoute(request, async (ctx) => {
    const { profileId } = await requireAuth(request);
    ctx.profileId = profileId;
    const body = await readJsonBody(request);
    if (typeof body.endpoint !== "string") {
      return jsonOk({ error: "Endpoint inválido." }, 400);
    }
    await removeSubscription(profileId, body.endpoint);
    return jsonOk({ ok: true });
  });
}
