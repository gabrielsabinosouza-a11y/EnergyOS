/**
 * Frases motivacionais do rodapé da sidebar.
 *
 * Uma por dia, escolhida de forma determinística:
 *   `dayOfYear(localDate) % SIDEBAR_PHRASES.length`
 * no fuso horário LOCAL do usuário. Todos veem a mesma frase no mesmo dia;
 * não muda no refresh; troca à meia-noite local.
 *
 * Tom: curta, calorosa, sem cringe, sobre foco, descanso, constância e
 * pequenos passos. Máx ~40 caracteres, uma linha. Fácil de editar aqui.
 */
export const SIDEBAR_PHRASES: readonly string[] = [
  "Um dia de cada vez.",
  "Pequenos passos contam.",
  "Descansar também é progredir.",
  "Foco hoje, orgulho amanhã.",
  "Seu ritmo, suas regras.",
  "Feito é melhor que perfeito.",
  "Um pouco por dia.",
  "Continue de onde parou.",
  "Você não precisa de milagre.",
  "Comece pelo mais simples.",
  "Progresso, não perfeição.",
  "Confiança se constrói devagar.",
  "Cada dia conta.",
  "Respire. Comece.",
  "O caminho se faz andando.",
  "Menos pressa, mais clareza.",
  "Você já está no caminho.",
  "Consistência vence intensidade.",
  "Hoje já é um bom dia.",
  "Pequenas vitórias, grande resultado.",
  "Cuide de você também.",
  "Descanso também é produtividade.",
  "Menos ruído, mais você.",
  "Seu melhor momento é agora.",
  "Foco no que importa.",
  "Errar faz parte. Seguir também.",
  "Mais leve, mais longe.",
  "Um hábito por vez.",
  "Seu esforço de hoje importa.",
  "Calma também é força.",
  "Você chega lá no seu tempo.",
  "Comece devagar, siga firme.",
  "O que vale é continuar.",
  "Não precisa ser tudo hoje.",
  "Foco por pedaços.",
  "Você é capaz.",
  "Passo a passo.",
  "Faça o que puder hoje.",
  "Orgulho está no processo.",
  "Menos perfeição, mais presença.",
  "Sua constância constrói.",
  "Dia comum, resultado extraordinário.",
  "Pequeno progresso ainda é progresso.",
  "Você já fez o mais difícil: começar.",
  "Sem pressa, com propósito.",
  "Seja gentil consigo mesmo.",
  "Descansar também conta.",
  "Clareza vem com calma.",
  "Mantenha a chama acesa.",
  "Hoje você está no controle.",
  "Seu ritmo é suficiente.",
  "Foco curto, efeito longo.",
  "Continue, mesmo devagar.",
  "O segredo é não parar.",
  "Você está se construindo.",
  "Bom dia, bom trabalho.",
  "Escolha o próximo passo.",
  "Pequeno esforço, grande diferença.",
  "Você vale o esforço.",
  "Faça hoje, descanse à noite.",
  "Progresso discreto conta.",
  "Esteja onde você está.",
  "Avance um pouquinho.",
  "Você não está atrasado.",
  "Comece simples.",
  "Sua jornada é sua.",
  "Persistência paga.",
] as const;

/** Dia do ano (1–366) no calendário LOCAL do usuário. */
export function dayOfYearLocal(date: Date = new Date()): number {
  const start = new Date(date.getFullYear(), 0, 1);
  const today = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.floor((today.getTime() - start.getTime()) / 86_400_000) + 1;
}

/** Frase do dia (determinística, fuso local). */
export function phraseForDate(date: Date = new Date()): string {
  const len = SIDEBAR_PHRASES.length;
  if (len === 0) return "";
  const idx = ((dayOfYearLocal(date) % len) + len) % len;
  return SIDEBAR_PHRASES[idx];
}

/** Instante (ms) da próxima meia-noite LOCAL. */
export function msUntilLocalMidnight(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return Math.max(0, next.getTime() - now.getTime());
}
