import { SHIELD_SLOTS_FREE } from "@/config/premium";

/**
 * Regras de negócio dos escudos de streak — fonte ÚNICA de verdade para o
 * servidor (compra validada em `src/lib/db/store.ts`) e para o cliente
 * (Loja e UI de compra no modal de sequência). Não duplicar estes valores.
 *
 * MAX_SHIELDS é o teto do plano GRATUITO; o servidor aplica o teto real via
 * entitlements (Premium = SHIELD_SLOTS_PREMIUM). A UI deve ler o máximo de
 * /api/premium para refletir o plano do usuário.
 */
export const SHIELD_COST = 200;
export const MAX_SHIELDS = SHIELD_SLOTS_FREE;
