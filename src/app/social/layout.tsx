import type { ReactNode } from "react";
import { SocialChatProvider } from "@/components/social/social-chat-provider";

export default function SocialLayout({ children }: { children: ReactNode }) {
  return <SocialChatProvider>{children}</SocialChatProvider>;
}
