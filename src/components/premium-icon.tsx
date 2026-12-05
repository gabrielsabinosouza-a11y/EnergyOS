"use client";

import Image from "next/image";

export const PREMIUM_IMAGE = "/Icons_energy_OS/premium_energy.png";

/**
 * Ícone EnergyOS Premium usando o asset real (/Icons_energy_OS/premium_energy.png),
 * em vez de um ícone genérico (Gem/Crown do lucide). Substitui o marcador
 * Premium em todo lugar onde o plano/selo Premium é exibido.
 * O asset tem cantos transparentes, então funciona sobre qualquer fundo.
 */
export function PremiumIcon({ size = 14, className, style, alt = "Premium" }: {
  size?: number;
  className?: string;
  style?: React.CSSProperties;
  /** Passe alt="" quando o texto ao lado já diz "Premium" (decorativo). */
  alt?: string;
}) {
  return (
    <Image
      src={PREMIUM_IMAGE}
      alt={alt}
      width={size}
      height={size}
      unoptimized
      style={{ width: size, height: size, objectFit: "contain", display: "inline-block", flexShrink: 0, ...style }}
      className={className}
    />
  );
}
