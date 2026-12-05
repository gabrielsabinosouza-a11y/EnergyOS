/**
 * Regras de negócio dos escudos de streak — fonte ÚNICA de verdade para o
 * servidor (compra validada em `src/lib/db/store.ts`) e para o cliente
 * (Loja e UI de compra no modal de sequência). Não duplicar estes valores.
 */
export const SHIELD_COST = 200;
export const MAX_SHIELDS = 3;
