import type { Metadata } from "next";
import { NotFoundScene } from "@/components/not-found-scene";

export const metadata: Metadata = {
  title: "Página não encontrada · energyOS",
  description: "A página que você procura não existe.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function NotFound() {
  return <NotFoundScene />;
}
