import type { Metadata } from "next";
import "../legal.css";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = {
  title: "Termos de Uso | energyOS",
  description:
    "Conheça as regras de uso do energyOS, responsabilidades da conta, condições do Premium, cancelamento e reembolsos.",
};

export default function TermsPage() {
  return <LegalPage kind="terms" />;
}
