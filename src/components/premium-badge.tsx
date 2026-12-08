import { PremiumIcon } from "@/components/premium-icon";

/**
 * Selo Premium — mesma família visual dos badges TOP 1 / CREATOR:
 * pill pequena, uppercase, bold. Identidade própria: gradiente violeta→ciano,
 * glow suave, um brilho (shine sweep) lento a cada poucos segundos e o
 * ícone EnergyOS Premium (/Icons_energy_OS/premium_energy.png).
 * `compact` mostra apenas o ícone com tooltip "Premium".
 */
export function PremiumBadge({ compact = false, className = "" }: { compact?: boolean; className?: string }) {
  if (compact) {
    return (
      <span
        title="Premium"
        aria-label="Premium"
        role="img"
        className={`premium-badge premium-badge--compact ${className}`}
      >
        <PremiumIcon size={18} alt="" className="premium-badge__icon" />
      </span>
    );
  }
  return (
    <span className={`premium-badge ${className}`}>
      <PremiumIcon size={13} alt="" className="premium-badge__icon" />
      <span className="premium-badge__label">Premium</span>
      <span className="premium-badge__shine" aria-hidden="true" />
    </span>
  );
}
