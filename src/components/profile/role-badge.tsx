import type { UserRole } from "@/types";

/**
 * Contas com tag CREATOR em vez de ADMIN/OWNER. Hoje só a conta do produto
 * (CAFÉ / @gabriel, role "owner" no banco) — a tag é apenas uma camada de
 * exibição; as permissões reais vêm do role (admin ou owner).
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
  if (role !== "admin" && role !== "owner") return null;
  const label = isCreatorAccount(username) ? "Creator" : role === "owner" ? "Owner" : "Admin";
  return (
    <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-[var(--accent)] text-[var(--bg-primary)] rounded-full">
      {label}
    </span>
  );
}
