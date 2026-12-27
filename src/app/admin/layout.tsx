import type { Metadata } from "next";
import AdminLayoutClient from "./admin-layout-client";

// Favicon for /admin routes only; the rest of the site keeps the root
// layout's icons (/premium_icons/logo.png in src/app/layout.tsx).
export const metadata: Metadata = {
  icons: {
    icon: "/admin-icons/logo.png",
    shortcut: "/admin-icons/logo.png",
    apple: "/admin-icons/logo.png",
  },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AdminLayoutClient>{children}</AdminLayoutClient>;
}
