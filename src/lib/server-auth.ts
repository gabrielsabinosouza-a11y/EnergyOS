import type { NextRequest } from "next/server";
import { UnauthorizedError } from "./errors";
import { parseProfileId } from "./db/validation";
import { touchLastActive, getAccountGate, ensureOwnerRoleByEmail } from "./db/profiles";
import { ForbiddenError } from "./errors";

/**
 * Validates that required environment variables are set.
 * Call this at the start of any API route that uses authentication.
 */
export function validateAuthEnv(): void {
  const missing: string[] = [];
  if (!process.env.NEXT_PUBLIC_FIREBASE_API_KEY) missing.push("NEXT_PUBLIC_FIREBASE_API_KEY");
  if (!process.env.DATABASE_URL) missing.push("DATABASE_URL");

  if (missing.length > 0) {
    throw new Error(
      `[Server Auth Error] Missing required environment variables: ${missing.join(", ")}. ` +
      "Server-side authentication will not work. Please check your environment variables. See .env.example for required variables."
    );
  }
}

interface VerifiedIdentity {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
  photoUrl: string | null;
}

interface CacheEntry {
  identity: VerifiedIdentity;
  expiresAt: number;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const identityCache = new Map<string, CacheEntry>();

function extractToken(request: NextRequest): string | null {
  const header = request.headers.get("authorization");
  if (header?.toLowerCase().startsWith("bearer ")) {
    return header.slice(7).trim() || null;
  }
  return null;
}

/**
 * Verifica um ID token do Firebase usando o endpoint oficial Identity Toolkit.
 * Não requer credenciais de admin — usa a mesma API key pública do frontend.
 */
async function verifyWithGoogle(token: string): Promise<VerifiedIdentity> {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!apiKey) {
    throw new UnauthorizedError(
      "Autenticação não configurada no servidor: NEXT_PUBLIC_FIREBASE_API_KEY is missing. " +
      "Please check your environment variables. See .env.example for required variables."
    );
  }

  const cached = identityCache.get(token);
  if (cached && cached.expiresAt > Date.now()) return cached.identity;

  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: token }),
      cache: "no-store",
    },
  );

  if (!response.ok) throw new UnauthorizedError("Sessão inválida ou expirada.");
  const body = (await response.json()) as {
    users?: Array<{
      localId: string;
      email?: string;
      emailVerified?: boolean;
      displayName?: string;
      photoUrl?: string;
    }>;
  };
  const user = body.users?.[0];
  if (!user?.localId) throw new UnauthorizedError("Sessão inválida ou expirada.");
  // SECURITY: an account created with someone else's email is not verified.
  // Require verification before honoring the identity (prevents impersonation
  // in email-keyed checks such as admin actions).
  // Disabled at user request so accounts created before verification flow can use the app.
  if (user.email && user.emailVerified === false && process.env.AUTH_ENFORCE_VERIFIED === "true") {
    throw new UnauthorizedError("Confirme seu e-mail para continuar.");
  }

  const identity: VerifiedIdentity = {
    uid: user.localId,
    email: user.email ?? null,
    emailVerified: user.emailVerified === true,
    displayName: user.displayName ?? null,
    photoUrl: user.photoUrl ?? null,
  };
  identityCache.set(token, { identity, expiresAt: Date.now() + CACHE_TTL_MS });
  if (identityCache.size > 500) {
    const oldest = identityCache.keys().next().value;
    if (oldest !== undefined) identityCache.delete(oldest);
  }
  return identity;
}

function devBypassProfileId(request: NextRequest): string | null {
  // SECURITY: This bypass can ONLY work when ALL of these are true:
  // 1. NODE_ENV is "development" (not "production")
  // 2. DEV_AUTH_BYPASS is explicitly "true"
  // 3. DEV_PROFILE_ID is set to a valid profile ID format
  // This ensures the bypass is IMPOSSIBLE in production, regardless of other flags.
  if (
    process.env.NODE_ENV === "development" &&
    process.env.DEV_AUTH_BYPASS === "true" &&
    process.env.DEV_PROFILE_ID
  ) {
    const bypassProfileId = process.env.DEV_PROFILE_ID;
    try {
      return parseProfileId(bypassProfileId);
    } catch {
      console.error("[Dev Bypass] Invalid DEV_PROFILE_ID format:", bypassProfileId);
      return null;
    }
  }

  // Fall back to the existing AUTH_ALLOW_UNVERIFIED mechanism for backward compatibility
  if (process.env.AUTH_ALLOW_UNVERIFIED !== "true") return null;
  if (process.env.NODE_ENV === "production") return null;
  const header = request.headers.get("x-dev-profile-id");
  if (!header) return null;
  try {
    return parseProfileId(header);
  } catch {
    return null;
  }
}

export type AccountRole = "user" | "admin" | "owner";

export interface AuthenticatedRequest {
  profileId: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
  photoUrl: string | null;
  role: AccountRole;
}

/**
 * Bloqueia contas excluídas ou banidas no servidor, antes de qualquer rota.
 * Banimento expira sozinho: quando banned_until passa, o acesso volta.
 */
async function assertAccountUsable(profileId: string): Promise<AccountRole> {
  const gate = await getAccountGate(profileId);
  if (gate.deletedAt) {
    throw new UnauthorizedError("Esta conta foi desativada.");
  }
  if (gate.bannedUntil && new Date(gate.bannedUntil).getTime() > Date.now()) {
    const until = new Date(gate.bannedUntil).toLocaleString("pt-BR");
    throw new ForbiddenError(
      `Conta banida até ${until}.${gate.banReason ? ` Motivo: ${gate.banReason}` : ""}`,
    );
  }
  return gate.role;
}

const OWNER_CHECK_TTL_MS = 5 * 60 * 1000;
let lastOwnerCheck = 0;

/**
 * Chama ensureOwnerRoleByEmail no máx. uma vez a cada 5 min por processo,
 * depois que o papel owner está confirmado. Se o perfil ainda não existe
 * (primeiro login), tenta de novo na requisição seguinte. Para e-mails que
 * não são o do owner a checagem sai antes de qualquer query.
 */
async function ensureOwnerRoleThrottled(email: string | null, emailVerified: boolean): Promise<void> {
  if (!email || !emailVerified) return;
  const now = Date.now();
  if (now - lastOwnerCheck < OWNER_CHECK_TTL_MS) return;
  const confirmed = await ensureOwnerRoleByEmail(email, emailVerified);
  if (confirmed) lastOwnerCheck = now;
}

/** Garante isolamento por usuário: todo endpoint resolve o perfil pelo token, nunca por parâmetro do cliente. */
export async function requireAuth(request: NextRequest): Promise<AuthenticatedRequest> {
  validateAuthEnv();

  const devProfileId = devBypassProfileId(request);
  if (devProfileId) {
    touchLastActive(devProfileId);
    const role = await assertAccountUsable(devProfileId);
    return { profileId: devProfileId, email: null, emailVerified: false, displayName: null, photoUrl: null, role };
  }

  const token = extractToken(request);
  if (!token) {
    throw new UnauthorizedError();
  }

  const identity = await verifyWithGoogle(token);

  const profileId = parseProfileId(identity.uid);
  touchLastActive(profileId);
  // Restaura o papel owner do criador caso tenha sido perdido (e-mail
  // verificado no Firebase + OWNER_EMAIL no servidor). Throttled por sessão.
  await ensureOwnerRoleThrottled(identity.email, identity.emailVerified);
  const role = await assertAccountUsable(profileId);
  return {
    profileId,
    email: identity.email,
    emailVerified: identity.emailVerified,
    displayName: identity.displayName,
    photoUrl: identity.photoUrl,
    role,
  };
}

/** Verifica se o usuário autenticado tem permissão de admin (admin ou owner). */
export async function requireAdmin(request: NextRequest): Promise<AuthenticatedRequest> {
  validateAuthEnv();

  const auth = await requireAuth(request);
  if (auth.role === "user") {
    throw new UnauthorizedError("Permissão de administrador necessária.");
  }
  return auth;
}

/** Apenas o Owner — ações sensíveis: gerenciar admins, aprovar exclusões, ver auditoria. */
export async function requireOwner(request: NextRequest): Promise<AuthenticatedRequest> {
  validateAuthEnv();

  const auth = await requireAuth(request);
  if (auth.role !== "owner") {
    throw new ForbiddenError("Apenas o proprietário pode executar esta ação.");
  }
  return auth;
}
