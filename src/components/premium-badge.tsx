import { Gem } from "lucide-react";

/**
 * Selo Premium — mesma família visual dos badges TOP 1 / CREATOR:
 * pill pequena, uppercase, bold. Identidade própria: gradiente violeta→ciano,
 * glow suave e um brilho (shine sweep) lento a cada poucos segundos.
 * `compact` mostra apenas o ícone com tooltip "Premium".
 */
export function PremiumBadge({ compact = false, className = "" }: { compact?: boolean; className?: string }) {
  if (compact) {
    return (
      <span
        title="Premium"
        aria-label="Premium"
        className={`premium-badge premium-badge--compact ${className}`}
      >
        <Gem size={10} strokeWidth={2.4} />
      </span>
    );
  }
  return (
    <span className={`premium-badge ${className}`}>
      <Gem size={10} strokeWidth={2.4} className="premium-badge__gem" />
      <span className="premium-badge__label">Premium</span>
      <span className="premium-badge__shine" aria-hidden="true" />
    </span>
  );
}
