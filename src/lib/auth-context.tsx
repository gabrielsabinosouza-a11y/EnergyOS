"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { onAuthStateChanged, signOut, type User as FirebaseUser } from "firebase/auth";
import { auth } from "./firebase";
import { getAuthCookieName } from "./route-access";
import { clearAllProfileCaches } from "./profile-cache";

const COOKIE = getAuthCookieName();
const COOKIE_MAX_AGE = 60 * 60 * 24 * 7; // 7 dias

export function setSessionCookie() {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${COOKIE}=1; path=/; max-age=${COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
}

function sanitizeNextPath(fallback: string): string {
  const destination = new URLSearchParams(window.location.search).get("next");
  if (!destination?.startsWith("/") || destination.startsWith("//") || destination.includes("\\")) {
    return fallback;
  }

  try {
    const target = new URL(destination, window.location.origin);
    if (target.origin !== window.location.origin) return fallback;
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return fallback;
  }
}

export function getPostAuthRedirect(fallback = "/dashboard") {
  return sanitizeNextPath(fallback);
}

function clearSessionCookie() {
  document.cookie = `${COOKIE}=; path=/; max-age=0`;
}

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

interface AuthContextValue {
  user: FirebaseUser | null;
  loading: boolean;
  status: AuthStatus;
  logout: (options?: { redirectTo?: string }) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  status: "loading",
  logout: async () => {},
});

function makeDevStubUser(): FirebaseUser | null {
  // Dev-only visual/E2E bypass: inert unless NEXT_PUBLIC_DEV_AUTH_BYPASS=true.
  // API calls still authenticate server-side via DEV_PROFILE_ID; this only
  // satisfies client-side auth gates (useAuthRedirect) for local testing.
  if (process.env.NEXT_PUBLIC_DEV_AUTH_BYPASS !== "true") return null;
  const uid = process.env.NEXT_PUBLIC_DEV_PROFILE_ID ?? "dev-profile";
  return {
    uid,
    email: "dev@energyos.local",
    displayName: process.env.NEXT_PUBLIC_DEV_DISPLAY_NAME ?? "CAFÉ",
    photoURL: null,
    phoneNumber: null,
    tenantId: null,
    providerId: "dev",
    providerData: [],
    refreshToken: "",
    metadata: { creationTime: new Date().toISOString(), lastSignInTime: new Date().toISOString(), lastRefreshTime: null },
    delete: async () => {},
    getIdToken: async () => "",
    getIdTokenResult: async () => ({ token: "", signInProvider: null, signInSecondFactor: null, expirationTime: "", authTime: "", issuedAtTime: "", claims: {} }),
    reload: async () => {},
    toJSON: () => ({}),
  } as unknown as FirebaseUser;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<FirebaseUser | null>(() => makeDevStubUser());
  const devStub = useRef<FirebaseUser | null>(null);
  // The dev stub is already an authenticated user on first render, so there is
  // nothing to wait for — start out of the loading state in that case.
  const [loading, setLoading] = useState(() => user === null);
  // Mirror of `user` kept outside the render cycle so `logout` can await the
  // actual null-user transition (see logout below).
  const userRef = useRef<FirebaseUser | null>(null);

  useEffect(() => {
    if (user) {
      // Dev stub active — skip Firebase entirely.
      devStub.current = user;
      userRef.current = user;
      setSessionCookie();
      return;
    }
    if (!auth) {
      // Firebase auth is not configured - log an error and set loading to false
      console.error(
        "[Auth Error] Firebase auth is not configured. Please check NEXT_PUBLIC_FIREBASE_* environment variables. See .env.example for required variables."
      );
      clearSessionCookie();
      const t = setTimeout(() => setLoading(false), 0);
      return () => clearTimeout(t);
    }
    const firebaseAuth = auth;
    return onAuthStateChanged(firebaseAuth, (u) => {
      userRef.current = u;
      try {
        setUser(u);
        if (u) setSessionCookie();
        else clearSessionCookie();
      } finally {
        setLoading(false);
      }
    });
  }, []);

  const logout = async ({ redirectTo = "/" } = {}) => {
    // Kill the session cookie first, synchronously. It must be gone before the
    // post-logout navigation runs — not just whenever Firebase's auth-state
    // listener happens to fire.
    clearSessionCookie();
    // Drop the cached profile(s) so the next account/session always starts
    // from the database instead of a stale cached avatar.
    clearAllProfileCaches();
    if (auth) {
      try {
        await signOut(auth);
      } catch {
        // A failed Firebase call must never strand the user with a live client
        // session; the local cleanup below still runs.
      }
    }
    // Give the null user a bounded window to propagate into this provider
    // before we resolve, so the state is settled when we redirect. Bounded so
    // logout can never hang, even if the Firebase listener ever stalls.
    const deadline = Date.now() + 2500;
    while (userRef.current !== null && Date.now() < deadline) {
      await new Promise<void>((resolve) => setTimeout(resolve, 16));
    }
    // Force the signed-out state regardless of the listener: a stale non-null
    // user here is what previously made the landing page's `ifAuthed` redirect
    // fire and drop the logged-out user onto "/dashboard".
    userRef.current = null;
    setUser(null);
    setLoading(false);
    clearSessionCookie();

    // Navigate to the right screen now that the cookie is cleared and the user
    // is null. This guarantees a logged-out user always lands on the index page,
    // independent of any client-side `ifGuest` redirect.
    router.replace(redirectTo);
  };

  const status: AuthStatus = loading ? "loading" : user ? "authenticated" : "unauthenticated";

  return (
    <AuthContext.Provider value={{ user, loading, status, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

/** Client-side fallback while the session cookie catches up with Firebase. */
export function useAuthRedirect(options?: { ifGuest?: string; ifAuthed?: string }) {
  const authValue = useAuth();
  const router = useRouter();
  const ifGuest = options?.ifGuest;
  const ifAuthed = options?.ifAuthed;
  const { status } = authValue;

  useEffect(() => {
    if (status === "loading") return;
    if (status === "unauthenticated" && ifGuest) {
      const target = ifGuest === "/"
        ? `/login?next=${encodeURIComponent(`${window.location.pathname}${window.location.search}${window.location.hash}`)}`
        : ifGuest;
      router.replace(target);
      return;
    }
    if (status === "authenticated" && ifAuthed) {
      router.replace(sanitizeNextPath(ifAuthed));
    }
  }, [status, router, ifGuest, ifAuthed]);

  return authValue;
}

export { auth } from "./firebase";
