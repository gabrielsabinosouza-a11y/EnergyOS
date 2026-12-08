import { redirect } from "next/navigation";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AmigosRedirect({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const target = new URLSearchParams({ panel: "friends" });
  const chatId = params.chat ?? params.friendId;
  const chat = Array.isArray(chatId) ? chatId[0] : chatId;
  if (chat) target.set("chat", chat);
  redirect(`/social?${target.toString()}`);
}
