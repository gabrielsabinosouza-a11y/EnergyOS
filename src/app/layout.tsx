import type { Metadata, Viewport } from "next";
import { DM_Mono, IBM_Plex_Mono, Instrument_Serif, Inter, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/lib/auth-context";
import { ProfileProvider } from "@/lib/profile-context";
import { ThemeProvider } from "@/lib/theme-provider";
import { LanguageProvider } from "@/lib/language-context";
import { SeasonProvider } from "@/components/seasonal/season-provider";
import { RewardNotificationProvider } from "@/lib/reward-notification-context";
import { AnalyticsProvider } from "@/components/analytics/analytics-provider";
import { AppFooter } from "@/components/app-footer";

const inter = Inter({ subsets: ["latin"], variable: "--font-landing-body", display: "swap" });
const instrumentSerif = Instrument_Serif({ subsets: ["latin"], weight: "400", variable: "--font-landing-display", display: "swap" });
const plexMono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-landing-mono", display: "swap" });
const dmMono = DM_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono", display: "swap" });
const spaceGrotesk = Space_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-space-grotesk", display: "swap" });
const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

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
    icon: "/premium_icons/logo.png",
    shortcut: "/premium_icons/logo.png",
    apple: "/premium_icons/logo.png",
  },
  verification: {
    google: "NE75A4jW77TzzK-PhzKTPnZ01j40fFKYbK-LK_sNeSk",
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
            <ProfileProvider>
              <LanguageProvider>
                <AnalyticsProvider>
                <SeasonProvider>
                  <RewardNotificationProvider>
                    {children}
                    <AppFooter />
                  </RewardNotificationProvider>
                </SeasonProvider>
                </AnalyticsProvider>
              </LanguageProvider>
            </ProfileProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
