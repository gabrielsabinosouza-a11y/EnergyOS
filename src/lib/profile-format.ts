export function formatFocusMinutes(minutes: number): string {
  const safeMinutes = Math.max(0, Math.floor(Number.isFinite(minutes) ? minutes : 0));
  const hours = Math.floor(safeMinutes / 60);
  const remainder = safeMinutes % 60;
  if (remainder === 0) return `${hours}h`;
  if (hours === 0) return `${remainder}min`;
  return `${hours}h ${remainder}min`;
}
