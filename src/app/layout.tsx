import type { Metadata, Viewport } from "next";
import { DM_Mono, IBM_Plex_Mono, Instrument_Serif, Inter, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/lib/auth-context";
import { ThemeProvider } from "@/lib/theme-provider";
import { SeasonProvider } from "@/components/seasonal/season-provider";
import { RewardNotificationProvider } from "@/lib/reward-notification-context";
import { LanguageProvider } from "@/lib/language-context";

const inter = Inter({ subsets: ["latin"], variable: "--font-landing-body", display: "swap" });
const instrumentSerif = Instrument_Serif({ subsets: ["latin"], weight: "400", variable: "--font-landing-display", display: "swap" });
const plexMono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-landing-mono", display: "swap" });
const dmMono = DM_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono", display: "swap" });
const spaceGrotesk = Space_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-space-grotesk", display: "swap" });
const jetbrainsMono = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-jetbrains-mono", display: "swap" });

export const metadata: Metadata = {
  title: "energyOS | Entenda seu ritmo. Organize seu dia.",
  description: "Registre energia, sono e foco. Organize tarefas, acompanhe metas e cuide da sua rotina no seu próprio ritmo.",
  applicationName: "energyOS",
  appleWebApp: {
    capable: true,
    title: "energyOS",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/Icons_energy_OS/favicon-16.png", sizes: "16x16", type: "image/png" },
      { url: "/Icons_energy_OS/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/Icons_energy_OS/logo.png", sizes: "500x500", type: "image/png" },
    ],
    shortcut: "/Icons_energy_OS/favicon-32.png",
    apple: "/Icons_energy_OS/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#07111f" },
    { media: "(prefers-color-scheme: light)", color: "#f8fafc" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="pt-BR"
      data-theme="dark"
      suppressHydrationWarning
      className={`${inter.variable} ${instrumentSerif.variable} ${plexMono.variable} ${dmMono.variable} ${spaceGrotesk.variable} ${jetbrainsMono.variable}`}
    >
      <head>
      </head>
      <body className={inter.className} suppressHydrationWarning>
        <ThemeProvider>
          <AuthProvider>
            <LanguageProvider>
              <SeasonProvider>
                <RewardNotificationProvider>
                  {children}
                </RewardNotificationProvider>
              </SeasonProvider>
            </LanguageProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
