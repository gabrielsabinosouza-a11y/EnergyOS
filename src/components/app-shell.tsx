"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Sidebar, MobileNav } from "./navigation";
import { AppExtras } from "./app-extras";
import { RewardNotificationStack } from "./reward-notification-stack";
import { NotificationCenter } from "./notification-center";
import { FocusRoomWidget } from "./focus-room-widget";
import { PremiumAdProvider } from "./premium-ad/premium-ad-provider";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const reduced = useReducedMotion();

  return (
    <PremiumAdProvider>
    <div className="min-h-screen theme-bg">
      <AppExtras />
      <RewardNotificationStack />
      <FocusRoomWidget />
      <Sidebar pathname={pathname} />
      {/* Mobile: fixed bottom tab bar (with safe-area padding); the content
          reserves room for the tab bar below lg. */}
      <div className="lg:hidden">
        <MobileNav pathname={pathname} />
      </div>
      <div className="lg:pl-[252px]">
        <div className="mx-auto w-full max-w-[1500px] px-3 sm:px-4 pb-[calc(96px+env(safe-area-inset-bottom,0px))] pt-2 lg:px-6 lg:pb-0 lg:pt-4">
          {pathname !== "/dashboard" && (
            <div className="mb-1 flex justify-end">
              <NotificationCenter />
            </div>
          )}
          <motion.div
            key={pathname}
            initial={reduced ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          >
            {children}
          </motion.div>
        </div>
      </div>
    </div>
    </PremiumAdProvider>
  );
}
