import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import { getEntitlements } from "@/lib/db/subscriptions";
import {
  getConnection,
  disconnectCalendar,
  runSync,
  setSyncEnabled,
  hasCalendarWriteScope,
  isGoogleOAuthConfigured,
  missingGoogleOAuthVariables,
} from "@/lib/calendar-sync";

let loggedMissingGoogleConfig = false;

function logMissingGoogleConfigOnce() {
  if (loggedMissingGoogleConfig) return;
  loggedMissingGoogleConfig = true;
  const missing = missingGoogleOAuthVariables();
  if (missing.length) console.error("[calendar-status] Google Calendar not configured; missing:", missing.join(", "));
}

function statusPayload(conn: Awaited<ReturnType<typeof getConnection>>, canSync: boolean) {
  const connected = conn !== null;
  const needsReconnect = conn?.last_sync_error === "reconnect_required";
  const needsWriteScope = connected && !hasCalendarWriteScope(conn?.granted_scopes ?? null);
  return {
    configured: isGoogleOAuthConfigured(),
    connected,
    email: conn?.google_email ?? null,
    needsReconnect,
    needsWriteScope,
    canWrite: canSync && connected && !needsReconnect && !needsWriteScope,
    enabled: conn?.sync_enabled ?? false,
    premium: canSync,
    lastSyncAt: conn?.last_sync_at ?? null,
    lastSyncError: conn?.last_sync_error ?? null,
  };
}

/** GET — estado da conexão + entitlement. */
export async function GET(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const ent = await getEntitlements(profileId);
    const conn = await getConnection(profileId);
    if (!isGoogleOAuthConfigured()) logMissingGoogleConfigOnce();
    return jsonOk(statusPayload(conn, ent.canSyncGoogleCalendar));
  });
}

/** POST {action: "sync"|"pause"|"resume"|"disconnect"} */
export async function POST(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    const body = await readJsonBody(request);
    const action = body.action as string;
    const ent = await getEntitlements(profileId);

    if (action === "disconnect") {
      await disconnectCalendar(profileId);
      return jsonOk({ ok: true });
    }
    if (action === "pause" || action === "resume") {
      await setSyncEnabled(profileId, action === "resume");
      return jsonOk({ ok: true });
    }
    if (action === "sync") {
      if (!ent.canSyncGoogleCalendar) return jsonOk({ ok: false, error: "premium_required" });
      const conn = await getConnection(profileId);
      if (!conn) return jsonOk({ ok: false, error: "not_connected" });
      return jsonOk(await runSync(profileId, { force: true }));
    }
    return jsonOk({ ok: false, error: "unknown_action" });
  });
}
