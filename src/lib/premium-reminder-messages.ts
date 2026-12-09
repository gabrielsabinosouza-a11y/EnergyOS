/**
 * Premium Smart Reminders — message generator.
 *
 * Pure and isomorphic: given user context + slot kind + a rotation seed it
 * picks a variation from the library below. Rotation is deterministic per
 * (user, day, slot) so the same slot shows the same message all day but
 * changes daily — no repetition fatigue.
 *
 * Copy rules: one clear action, deep link to the right page, encouraging
 * tone, never guilt-tripping, title + body under 90 characters combined.
 */

import { rotationIndex } from "./premium-reminder-schedule";

export type PremiumReminderLanguage = "pt-BR" | "en";

/** 'es' falls back to PT-BR copy until the reminder library is translated. */
export function reminderLanguage(language: string | null | undefined): PremiumReminderLanguage {
  return language === "en" ? "en" : "pt-BR";
}

export type PremiumReminderSlotKind =
  | "focus-morning"
  | "focus-afternoon"
  | "checkin-morning"
  | "checkin-evening"
  | "sleep-winddown"
  | "sleep-final";

export const SLOT_URLS: Record<PremiumReminderSlotKind, string> = {
  "focus-morning": "/salas-de-foco",
  "focus-afternoon": "/salas-de-foco",
  "checkin-morning": "/dashboard",
  "checkin-evening": "/relatorio",
  "sleep-winddown": "/sono",
  "sleep-final": "/sono",
};

export interface ReminderUserContext {
  language: PremiumReminderLanguage;
  streak: number;
  level: number;
  /** XP missing for the next level; null at max level. */
  xpToNextLevel: number | null;
  /** Position in the current league group; null when not in one. */
  leaguePosition: number | null;
  shieldsLeft: number;
  focusMinutesToday: number;
  /** Hours of sleep from the most recent check-in; null when never logged. */
  lastSleepHours: number | null;
  checkinDoneToday: boolean;
}

export interface PremiumReminderMessage {
  title: string;
  body: string;
  url: string;
}

interface Variation {
  /** Eligibility gate — a variation without data is skipped, not shown broken. */
  requires?: (ctx: ReminderUserContext) => boolean;
  title: (ctx: ReminderUserContext) => string;
  body: (ctx: ReminderUserContext) => string;
}

const MAX_TOTAL_CHARS = 90;

/** pt-BR decimal comma, en dot; trims a trailing ",0" to keep copy short. */
function sleepHours(ctx: ReminderUserContext): string {
  if (ctx.lastSleepHours === null) return "";
  const value = Number.isInteger(ctx.lastSleepHours) ? ctx.lastSleepHours : Number(ctx.lastSleepHours.toFixed(1));
  const text = String(value);
  return ctx.language === "en" ? text : text.replace(".", ",");
}

function xp(ctx: ReminderUserContext): string {
  return ctx.xpToNextLevel === null ? "" : String(ctx.xpToNextLevel);
}

// ── Variation libraries (≥10 per slot kind, per language) ───────────────────

const FOCUS_MORNING: Record<PremiumReminderLanguage, Variation[]> = {
  "pt-BR": [
    { title: () => "Bom dia, hora de focar 🎯", body: () => "Uma sessão agora deixa a noite livre." },
    { requires: (c) => c.streak > 0, title: (c) => `Seu streak está em ${c.streak} dias 🔥`, body: () => "Uma sessão de foco mantém ele vivo." },
    { requires: (c) => c.xpToNextLevel !== null, title: (c) => `Faltam ${xp(c)} XP pro próximo nível ⚡`, body: () => "Bora de 25 minutos?" },
    { requires: (c) => c.leaguePosition !== null, title: (c) => `Você está em ${c.leaguePosition}º na Liga 🏆`, body: () => "Uma sessão hoje protege sua posição." },
    { requires: (c) => c.shieldsLeft > 0, title: (c) => `${c.shieldsLeft} escudos de streak disponíveis 🛡️`, body: () => "Comece o dia com 25 minutos de foco." },
    { requires: (c) => c.focusMinutesToday === 0, title: () => "Nenhum minuto de foco ainda hoje 🎯", body: () => "Comece com uma sessão curta na Sala de Foco." },
    { requires: (c) => c.lastSleepHours !== null, title: (c) => `Você dormiu ${sleepHours(c)}h 😴`, body: () => "Energia carregada — aproveite na Sala de Foco." },
    { title: () => "Pronto para focar? 🎯", body: () => "Uma sessão de 25 minutos basta para hoje." },
    { title: () => "O dia começou ⚡", body: () => "Seu primeiro bloco de foco te espera." },
    { requires: (c) => c.streak > 0, title: () => "Constância vence intensidade 🔥", body: (c) => `Dia ${c.streak}: mantenha a corrente ativa.` },
    { title: () => "Café pronto, foco a caminho ☕", body: () => "Reserve 25 minutos para sua sessão." },
    { title: () => "Metas não descansam 🎯", body: () => "Comece forte com uma sessão de foco." },
  ],
  en: [
    { title: () => "Good morning, time to focus 🎯", body: () => "One session now frees up your evening." },
    { requires: (c) => c.streak > 0, title: (c) => `Your streak is at ${c.streak} days 🔥`, body: () => "A focus session keeps it alive." },
    { requires: (c) => c.xpToNextLevel !== null, title: (c) => `${xp(c)} XP to the next level ⚡`, body: () => "How about 25 minutes?" },
    { requires: (c) => c.leaguePosition !== null, title: (c) => `You're #${c.leaguePosition} in the League 🏆`, body: () => "A session today protects your spot." },
    { requires: (c) => c.shieldsLeft > 0, title: (c) => `${c.shieldsLeft} streak shields available 🛡️`, body: () => "Start the day with 25 minutes of focus." },
    { requires: (c) => c.focusMinutesToday === 0, title: () => "No focus minutes yet today 🎯", body: () => "Start with a short session in the Focus Room." },
    { requires: (c) => c.lastSleepHours !== null, title: (c) => `You slept ${sleepHours(c)}h 😴`, body: () => "Fully charged — put it to use in the Focus Room." },
    { title: () => "Ready to focus? 🎯", body: () => "One 25-minute session is all it takes today." },
    { title: () => "The day has started ⚡", body: () => "Your first focus block is waiting." },
    { requires: (c) => c.streak > 0, title: () => "Consistency beats intensity 🔥", body: (c) => `Day ${c.streak}: keep the chain going.` },
    { title: () => "Coffee's ready, focus is next ☕", body: () => "Save 25 minutes for a session." },
    { title: () => "Goals don't rest 🎯", body: () => "Start strong with a focus session." },
  ],
};

const FOCUS_AFTERNOON: Record<PremiumReminderLanguage, Variation[]> = {
  "pt-BR": [
    { requires: (c) => c.focusMinutesToday === 0, title: () => "O dia ainda tem foco 🎯", body: () => "Uma sessão agora salva seu progresso." },
    { requires: (c) => c.focusMinutesToday === 0 && c.streak > 0, title: (c) => `Seu streak de ${c.streak} dias agradece 🔥`, body: () => "Uma sessão curta antes do fim do dia." },
    { requires: (c) => c.focusMinutesToday > 0, title: (c) => `${c.focusMinutesToday} min de foco hoje 🎯`, body: () => "Quer fechou? Mais uma sessão curta." },
    { requires: (c) => c.xpToNextLevel !== null, title: (c) => `Só faltam ${xp(c)} XP para o próximo nível ⚡`, body: () => "Uma sessão à tarde aproxima você." },
    { requires: (c) => c.leaguePosition !== null, title: () => "A Liga está quente 🏆", body: (c) => `${c.leaguePosition}º lugar — um bloco de foco te eleva.` },
    { title: () => "Pausa consciente 🎯", body: () => "25 minutos de foco valem mais que 1h distraída." },
    { title: () => "Tarde produtiva ⚡", body: () => "Escolha uma tarefa e entre na Sala de Foco." },
    { title: () => "Ainda dá tempo 🎯", body: () => "Uma sessão agora e o dia fica completo." },
    { requires: (c) => c.shieldsLeft > 0, title: (c) => `${c.shieldsLeft} escudos guardados 🛡️`, body: () => "Mas o melhor escudo é uma sessão de hoje." },
    { title: () => "Segundo fôlego 💪", body: () => "Um bloco de 25 minutos recarrega seu ritmo." },
    { title: () => "Foco agora, descanso depois 🌙", body: () => "Entre na Sala de Foco por 25 minutos." },
    { title: () => "Seu eu do futuro agradece 🎯", body: () => "Uma sessão agora deixa a noite leve." },
  ],
  en: [
    { requires: (c) => c.focusMinutesToday === 0, title: () => "The day still has focus in it 🎯", body: () => "One session now saves your progress." },
    { requires: (c) => c.focusMinutesToday === 0 && c.streak > 0, title: (c) => `Your ${c.streak}-day streak is counting on you 🔥`, body: () => "A short session before the day ends." },
    { requires: (c) => c.focusMinutesToday > 0, title: (c) => `${c.focusMinutesToday} focus minutes today 🎯`, body: () => "Want to top it off? One more short session." },
    { requires: (c) => c.xpToNextLevel !== null, title: (c) => `Only ${xp(c)} XP to the next level ⚡`, body: () => "An afternoon session gets you closer." },
    { requires: (c) => c.leaguePosition !== null, title: () => "The League is heating up 🏆", body: (c) => `#${c.leaguePosition} place — one focus block lifts you.` },
    { title: () => "Mindful break 🎯", body: () => "25 focused minutes beat 1 distracted hour." },
    { title: () => "Productive afternoon ⚡", body: () => "Pick one task and enter the Focus Room." },
    { title: () => "Still time 🎯", body: () => "One session now and the day feels complete." },
    { requires: (c) => c.shieldsLeft > 0, title: (c) => `${c.shieldsLeft} shields saved up 🛡️`, body: () => "But today's session is the best shield." },
    { title: () => "Second wind 💪", body: () => "A 25-minute block recharges your rhythm." },
    { title: () => "Focus now, rest later 🌙", body: () => "Hop into the Focus Room for 25 minutes." },
    { title: () => "Your future self says thanks 🎯", body: () => "One session now keeps the evening light." },
  ],
};

const CHECKIN_MORNING: Record<PremiumReminderLanguage, Variation[]> = {
  "pt-BR": [
    { title: () => "Hora do check-in ⚡", body: () => "Registre sono, estudo e energia." },
    { requires: (c) => !c.checkinDoneToday, title: () => "Comece o dia com 1 minuto 📝", body: () => "Registre seu sono e energia no check-in." },
    { requires: (c) => c.streak > 0, title: (c) => `Streak de ${c.streak} dias 🔥`, body: () => "O check-in de hoje mantém o histórico vivo." },
    { title: () => "Como está sua energia hoje? ⚡", body: () => "Responda no check-in e acompanhe a tendência." },
    { requires: (c) => c.lastSleepHours !== null, title: (c) => `Você dormiu ${sleepHours(c)}h 😴`, body: () => "Confirme no check-in de hoje." },
    { requires: (c) => c.lastSleepHours === null, title: () => "Quantas horas você dormiu? 😴", body: () => "Registre no primeiro check-in da manhã." },
    { title: () => "1 minuto agora, dados para sempre 📊", body: () => "Faça o check-in matinal." },
    { requires: (c) => c.leaguePosition !== null, title: () => "A Liga acompanha seu dia 🏆", body: () => "O check-in matinal mantém você na disputa." },
    { title: () => "Bom dia! Registre a base 📝", body: () => "Sono e energia primeiro, o resto vem depois." },
    { requires: (c) => !c.checkinDoneToday, title: () => "Seu histórico agradece 📊", body: () => "Check-in de manhã leva 1 minuto." },
    { title: () => "Padrões se revelam com dados 📈", body: () => "Registre sua manhã no check-in." },
    { title: () => "Dia registrado, dia aproveitado ⚡", body: () => "Comece com o check-in matinal." },
  ],
  en: [
    { title: () => "Check-in time ⚡", body: () => "Log your sleep, study and energy." },
    { requires: (c) => !c.checkinDoneToday, title: () => "Start the day with 1 minute 📝", body: () => "Log your sleep and energy in the check-in." },
    { requires: (c) => c.streak > 0, title: (c) => `${c.streak}-day streak 🔥`, body: () => "Today's check-in keeps your history alive." },
    { title: () => "How's your energy today? ⚡", body: () => "Answer the check-in and track the trend." },
    { requires: (c) => c.lastSleepHours !== null, title: (c) => `You slept ${sleepHours(c)}h 😴`, body: () => "Confirm it in today's check-in." },
    { requires: (c) => c.lastSleepHours === null, title: () => "How many hours did you sleep? 😴", body: () => "Log it in your first morning check-in." },
    { title: () => "1 minute now, data forever 📊", body: () => "Do your morning check-in." },
    { requires: (c) => c.leaguePosition !== null, title: () => "The League follows your day 🏆", body: () => "The morning check-in keeps you in the race." },
    { title: () => "Good morning! Log the basics 📝", body: () => "Sleep and energy first, the rest follows." },
    { requires: (c) => !c.checkinDoneToday, title: () => "Your history says thanks 📊", body: () => "A morning check-in takes 1 minute." },
    { title: () => "Patterns show up in the data 📈", body: () => "Log your morning in the check-in." },
    { title: () => "Day logged, day well used ⚡", body: () => "Start with the morning check-in." },
  ],
};

const CHECKIN_EVENING: Record<PremiumReminderLanguage, Variation[]> = {
  "pt-BR": [
    { title: () => "Fecha o dia com chave de ouro 🌆", body: () => "Registre o estudo de hoje no check-in." },
    { requires: (c) => !c.checkinDoneToday, title: () => "Faltou o check-in de hoje? 📝", body: () => "2 minutos registram estudo e energia." },
    { title: () => "Revisão do dia 📊", body: () => "Veja seu progresso e registre o que fez." },
    { requires: (c) => c.focusMinutesToday > 0, title: (c) => `${c.focusMinutesToday} minutos de foco hoje 🎯`, body: () => "Feche o dia registrando no check-in." },
    { requires: (c) => c.streak > 0, title: (c) => `Dia ${c.streak} do seu streak 🔥`, body: () => "Registre o que fez hoje antes de dormir." },
    { title: () => "Quanto você estudou hoje? 📚", body: () => "Registre no check-in e veja a evolução." },
    { title: () => "O dia virou dado 📊", body: () => "Check-in noturno: estudo, treino e energia." },
    { requires: (c) => c.leaguePosition !== null, title: (c) => `${c.leaguePosition}º na Liga 🏆`, body: () => "O check-in noturno garante seu XP na conta." },
    { title: () => "Antes de relaxar 🛋️", body: () => "1 minuto de check-in e o dia está completo." },
    { title: () => "Progresso se celebra 🎉", body: () => "Registre as vitórias de hoje no check-in." },
    { requires: (c) => c.xpToNextLevel !== null, title: () => "Termina o dia em frente ⚡", body: (c) => `Faltam ${xp(c)} XP — registre o dia no check-in.` },
    { title: () => "Sua história diária 📖", body: () => "Registre hoje: estudo, treino e energia." },
  ],
  en: [
    { title: () => "Close the day on a high note 🌆", body: () => "Log today's study in the check-in." },
    { requires: (c) => !c.checkinDoneToday, title: () => "Missed today's check-in? 📝", body: () => "2 minutes logs study and energy." },
    { title: () => "Day review 📊", body: () => "See your progress and log what you did." },
    { requires: (c) => c.focusMinutesToday > 0, title: (c) => `${c.focusMinutesToday} focus minutes today 🎯`, body: () => "Wrap up the day in the check-in." },
    { requires: (c) => c.streak > 0, title: (c) => `Day ${c.streak} of your streak 🔥`, body: () => "Log today before you turn in." },
    { title: () => "How much did you study today? 📚", body: () => "Log it in the check-in and watch it grow." },
    { title: () => "The day becomes data 📊", body: () => "Evening check-in: study, training, energy." },
    { requires: (c) => c.leaguePosition !== null, title: (c) => `#${c.leaguePosition} in the League 🏆`, body: () => "The evening check-in secures your XP." },
    { title: () => "Before you unwind 🛋️", body: () => "1 minute of check-in completes the day." },
    { title: () => "Progress deserves a moment 🎉", body: () => "Log today's wins in the check-in." },
    { requires: (c) => c.xpToNextLevel !== null, title: () => "End the day ahead ⚡", body: (c) => `${xp(c)} XP to go — log the day in the check-in.` },
    { title: () => "Your daily story 📖", body: () => "Log today: study, training and energy." },
  ],
};

const SLEEP_WIND_DOWN: Record<PremiumReminderLanguage, Variation[]> = {
  "pt-BR": [
    { title: () => "Hora de desacelerar 🌙", body: () => "Registre seu dia e durma melhor." },
    { title: () => "Dormir em 1 hora 🌙", body: () => "Comece a desacelerar agora." },
    { title: () => "O sono alimenta o amanhã 😴", body: () => "Luzes baixas e tela longe a partir de agora." },
    { requires: (c) => c.focusMinutesToday > 0, title: (c) => `${c.focusMinutesToday} min de foco hoje 🎯`, body: () => "Merece um bom descanso. Desacelere." },
    { title: () => "Modo descanso ativado 🌙", body: () => "Registre o dia e prepare o sono." },
    { title: () => "Uma hora antes da cama 🛏️", body: () => "Rotina calma agora = manhã melhor depois." },
    { requires: (c) => c.streak > 0, title: (c) => `Streak de ${c.streak} dias 🔥`, body: () => "Durma bem para amanhã continuar." },
    { title: () => "Desligue o modo produtivo 🌙", body: () => "Seu cérebro agradece o aviso antecipado." },
    { title: () => "Orelha do sono levantando 🥱", body: () => "Respire fundo, feche o dia, relaxe." },
    { title: () => "Prepare o terreno do sono 🌙", body: () => "Registro feito? Agora é relaxar." },
    { title: () => "Noite calma, dia forte 😴", body: () => "Uma hora para desacelerar sem culpa." },
    { title: () => "Amanhã começa hoje 🌙", body: () => "Com um bom vento de desaceleração." },
  ],
  en: [
    { title: () => "Time to wind down 🌙", body: () => "Log your day and sleep better." },
    { title: () => "Bedtime in 1 hour 🌙", body: () => "Start slowing down now." },
    { title: () => "Sleep fuels tomorrow 😴", body: () => "Lights low and screens away from here on." },
    { requires: (c) => c.focusMinutesToday > 0, title: (c) => `${c.focusMinutesToday} focus minutes today 🎯`, body: () => "You've earned good rest. Wind down." },
    { title: () => "Rest mode activated 🌙", body: () => "Log the day and get ready to sleep." },
    { title: () => "One hour before bed 🛏️", body: () => "A calm routine now means a better morning." },
    { requires: (c) => c.streak > 0, title: (c) => `${c.streak}-day streak 🔥`, body: () => "Sleep well so tomorrow keeps going." },
    { title: () => "Switch off productive mode 🌙", body: () => "Your brain appreciates the heads-up." },
    { title: () => "Feeling sleepy yet? 🥱", body: () => "Breathe, close the day, relax." },
    { title: () => "Set the stage for sleep 🌙", body: () => "Check-in done? Now it's relax time." },
    { title: () => "Calm night, strong day 😴", body: () => "One hour to wind down, guilt-free." },
    { title: () => "Tomorrow starts tonight 🌙", body: () => "With a proper wind-down." },
  ],
};

const SLEEP_FINAL: Record<PremiumReminderLanguage, Variation[]> = {
  "pt-BR": [
    { title: () => "Hora de dormir 😴", body: () => "Um bom sono alimenta sua energia amanhã." },
    { requires: (c) => !c.checkinDoneToday, title: () => "Antes de fechar os olhos 📝", body: () => "Falta o check-in de hoje — 1 minuto." },
    { title: () => "Boa noite! 🌙", body: () => "Desligue as telas e aproveite o descanso." },
    { requires: (c) => c.streak > 0, title: (c) => `Dia ${c.streak} concluído 🔥`, body: () => "Durma bem: o streak continua amanhã." },
    { title: () => "Sua cama te espera 🛏️", body: () => "Sono bom = XP de energia amanhã." },
    { title: () => "Último chamado 😴", body: () => "Hora de descansar e recarregar." },
    { title: () => "Missão do dia: completa ✅", body: () => "Agora a missão é dormir bem." },
    { requires: (c) => c.lastSleepHours !== null, title: (c) => `Ontem foram ${sleepHours(c)}h 😴`, body: () => "Que tal repetir a dose hoje?" },
    { title: () => "Desconecte para recarregar 🔋", body: () => "Boa noite e até amanhã." },
    { title: () => "O descanso também é treino 😴", body: () => "Vá dormir no seu horário." },
    { title: () => "Telas off, sonhos on 🌙", body: () => "Tenha uma ótima noite." },
    { requires: (c) => !c.checkinDoneToday, title: () => "Check-in rápido e dormir 📝", body: () => "Registre o dia em 1 minuto e descanse." },
  ],
  en: [
    { title: () => "Bedtime 😴", body: () => "Good sleep fuels tomorrow's energy." },
    { requires: (c) => !c.checkinDoneToday, title: () => "Before you close your eyes 📝", body: () => "Today's check-in is pending — 1 minute." },
    { title: () => "Good night! 🌙", body: () => "Screens off, enjoy your rest." },
    { requires: (c) => c.streak > 0, title: (c) => `Day ${c.streak} complete 🔥`, body: () => "Sleep well: the streak continues tomorrow." },
    { title: () => "Your bed is waiting 🛏️", body: () => "Good sleep means energy XP tomorrow." },
    { title: () => "Final call 😴", body: () => "Time to rest and recharge." },
    { title: () => "Today's mission: complete ✅", body: () => "Now the mission is a good night's sleep." },
    { requires: (c) => c.lastSleepHours !== null, title: (c) => `Last night was ${sleepHours(c)}h 😴`, body: () => "How about a repeat tonight?" },
    { title: () => "Disconnect to recharge 🔋", body: () => "Good night, see you tomorrow." },
    { title: () => "Rest is training too 😴", body: () => "Head to bed at your usual time." },
    { title: () => "Screens off, dreams on 🌙", body: () => "Have a great night." },
    { requires: (c) => !c.checkinDoneToday, title: () => "Quick check-in, then sleep 📝", body: () => "Log the day in 1 minute and rest." },
  ],
};

const LIBRARY: Record<PremiumReminderSlotKind, Record<PremiumReminderLanguage, Variation[]>> = {
  "focus-morning": FOCUS_MORNING,
  "focus-afternoon": FOCUS_AFTERNOON,
  "checkin-morning": CHECKIN_MORNING,
  "checkin-evening": CHECKIN_EVENING,
  "sleep-winddown": SLEEP_WIND_DOWN,
  "sleep-final": SLEEP_FINAL,
};

export function slotKindFor(type: "focus" | "checkin" | "sleep", slotIndex: 1 | 2): PremiumReminderSlotKind {
  if (type === "focus") return slotIndex === 1 ? "focus-morning" : "focus-afternoon";
  if (type === "checkin") return slotIndex === 1 ? "checkin-morning" : "checkin-evening";
  return slotIndex === 1 ? "sleep-winddown" : "sleep-final";
}

/** Deterministic seed for daily rotation: same day+slot → same message. */
export function rotationSeed(profileId: string, dateKey: string, kind: PremiumReminderSlotKind): string {
  return `${profileId}:${dateKey}:${kind}`;
}

/**
 * Pick a message variation. Always falls back to the first eligible variation
 * and ultimately to a neutral one, so a delivery never fails because of copy.
 */
export function generatePremiumReminder(
  type: "focus" | "checkin" | "sleep",
  slotIndex: 1 | 2,
  ctx: ReminderUserContext,
  seed: string,
): PremiumReminderMessage {
  const kind = slotKindFor(type, slotIndex);
  const language = ctx.language;
  const pool = LIBRARY[kind][language];
  const eligible = pool.filter((v) => !v.requires || v.requires(ctx));
  const variations = eligible.length > 0 ? eligible : pool;
  const variation = variations[rotationIndex(seed, variations.length)] ?? pool[0];

  let title = variation.title(ctx);
  let body = variation.body(ctx);
  if (Array.from(title + body).length >= MAX_TOTAL_CHARS) {
    // Long numbers can inflate a template past the limit; fall back to the
    // first static (no requires) variation, then truncate defensively.
    const staticVariation = pool.find((v) => !v.requires) ?? pool[0];
    title = staticVariation.title(ctx);
    body = staticVariation.body(ctx);
    const total = Array.from(title + body).length;
    if (total >= MAX_TOTAL_CHARS) {
      body = Array.from(body).slice(0, MAX_TOTAL_CHARS - 1 - title.length).join("") + "…";
    }
  }
  return { title, body, url: SLOT_URLS[kind] };
}
