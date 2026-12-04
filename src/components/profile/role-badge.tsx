import type { UserRole } from "@/types";

/**
 * Contas com tag CREATOR em vez de ADMIN. Hoje só a conta do produto
 * (CAFÉ / @gabriel); o role no banco continua "admin" para não perder
 * permissões — a tag é apenas uma camada de exibição.
 */
const CREATOR_USERNAMES = new Set(["gabriel"]);

export function isCreatorAccount(username: string | null | undefined): boolean {
  return !!username && CREATOR_USERNAMES.has(username.trim().toLowerCase());
}

export function ProfileRoleBadge({
  role,
  username,
}: {
  role?: UserRole | string | null;
  username?: string | null;
}) {
  if (role !== "admin") return null;
  const creator = isCreatorAccount(username);
  return (
    <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-[var(--accent)] text-[var(--bg-primary)] rounded-full">
      {creator ? "Creator" : "Admin"}
    </span>
  );
}
