import type { Metadata } from "next";
import "../legal.css";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = {
  title: "Política de Privacidade | energyOS",
  description:
    "Saiba quais dados o energyOS coleta, como os armazena, com quem compartilha e como exercer seus direitos previstos na LGPD.",
};

export default function PrivacyPage() {
  return <LegalPage kind="privacy" />;
}
