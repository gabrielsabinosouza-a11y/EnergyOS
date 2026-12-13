"use client";

import { createContext, useContext } from "react";
import type { AdminRole } from "@/lib/api-client";

/** Papel do usuário logado dentro do painel admin (user nunca chega aqui). */
export const AdminRoleContext = createContext<AdminRole>("admin");

export function useAdminRole(): AdminRole {
  return useContext(AdminRoleContext);
}
