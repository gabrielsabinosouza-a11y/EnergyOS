export const protectedRoutes = [
  "/dashboard",
  "/dashboard/consistencia",
  "/sono",
  "/salas-de-foco",
  "/planner",
  "/social",
  "/premium",
  "/amigos",
  "/liga",
  "/grupos",
  "/loja",
  "/jardim",
  "/perfil",
  "/perfil/[id]",
  "/configuracoes",
  "/admin",
  "/relatorio",
] as const;

export const guestOnlyRoutes = ["/", "/login", "/cadastro"] as const;

export function isProtectedRoute(pathname: string) {
  return protectedRoutes.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

export function isGuestOnlyRoute(pathname: string) {
  return (guestOnlyRoutes as readonly string[]).includes(pathname);
}

export function getAuthCookieName() {
  return "energyos_session";
}
