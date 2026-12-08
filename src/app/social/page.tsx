import { redirect } from "next/navigation";
import SocialHome from "@/components/social/social-home";
import { FriendsFullPage } from "@/components/social/friends-full";
import { GroupsFullPage } from "@/components/social/groups-full";

type SocialSearchParams = Promise<Record<string, string | string[] | undefined>>;

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function buildTarget(entries: Record<string, string | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(entries)) {
    if (value) params.set(key, value);
  }
  const query = params.toString();
  return query ? `/social?${query}` : "/social";
}

export default async function SocialPage({ searchParams }: { searchParams: SocialSearchParams }) {
  const params = await searchParams;
  const view = firstParam(params.view);
  const panel = firstParam(params.panel);
  const chatId = firstParam(params.chat);
  const groupParam = firstParam(params.group);
  const rawGroupId = Number(groupParam);
  const groupId = Number.isSafeInteger(rawGroupId) && rawGroupId > 0 ? rawGroupId : undefined;

  // Legacy ?view= URLs redirect to the panel-based flows (bookmarks keep working).
  if (view === "friends") redirect(buildTarget({ panel: "friends", chat: chatId }));
  if (view === "groups") redirect(buildTarget({ panel: "groups", group: groupId ? String(groupId) : undefined }));
  if (view && view !== "overview") redirect("/social");

  // Bare deep links open the owning panel.
  if (chatId && panel !== "friends") redirect(buildTarget({ panel: "friends", chat: chatId }));
  if (groupId && panel !== "groups") redirect(buildTarget({ panel: "groups", group: String(groupId) }));

  if (panel === "friends") return <FriendsFullPage initialChatId={chatId} />;
  if (panel === "groups") return <GroupsFullPage initialGroupId={groupId} />;
  if (panel) redirect("/social");
  return <SocialHome />;
}
