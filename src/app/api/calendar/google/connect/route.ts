import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonError } from "@/lib/http";
import { getEntitlements } from "@/lib/db/subscriptions";
import { buildAuthUrl, missingGoogleOAuthVariables } from "@/lib/calendar-sync";
import {
  GOOGLE_OAUTH_STATE_COOKIE,
  oauthStateSecretConfigured,
  signOAuthState,
} from "@/lib/calendar-oauth-state";

function addStateCookie(response: NextResponse, state: string) {
  response.cookies.set(GOOGLE_OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/calendar/google/callback",
    maxAge: 10 * 60,
  });
  return response;
}

async function getPremiumProfileId(request: NextRequest): Promise<string | null> {
  const { profileId } = await requireAuth(request);
  const entitlement = await getEntitlements(profileId);
  return entitlement.canSyncGoogleCalendar ? profileId : null;
}

async function startOAuth(request: NextRequest, redirect: boolean) {
  const profileId = await getPremiumProfileId(request);
  if (!profileId) return jsonError(403, "Google Calendar sync requires Premium.");

  const missing = missingGoogleOAuthVariables();
  if (missing.length || !oauthStateSecretConfigured()) {
    const names = missing.length ? missing : ["GOOGLE_OAUTH_STATE_SECRET"];
    console.error("[calendar-oauth] missing configuration:", names.join(", "));
    return jsonError(503, "Google Calendar is temporarily unavailable. Please try again later.");
  }

  const state = signOAuthState(profileId);
  const authUrl = buildAuthUrl(state);
  if (!authUrl) return jsonError(503, "Google Calendar is temporarily unavailable. Please try again later.");

  const response = redirect
    ? NextResponse.redirect(authUrl, 302)
    : NextResponse.json({ url: authUrl });
  return addStateCookie(response, state);
}

/** Starts the user-authorized OAuth flow. */
export async function GET(request: NextRequest) {
  return handleRoute(request, () => startOAuth(request, true));
}

/** Returns the consent URL and sets an HttpOnly state cookie for the callback. */
export async function POST(request: NextRequest) {
  return handleRoute(request, () => startOAuth(request, false));
}
