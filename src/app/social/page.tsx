import { redirect } from "next/navigation";
import SocialHome from "@/components/social/social-home";
import { FriendsFullPage } from "@/components/social/friends-full";
import { GroupsFullPage } from "@/components/social/groups-full";

type SocialSearchParams = Promise<Record<string, string | string[] | undefined>>;

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function SocialPage({ searchParams }: { searchParams: SocialSearchParams }) {
  const params = await searchParams;
  const view = firstParam(params.view);

  if (view === "friends") {
    return <FriendsFullPage initialChatId={firstParam(params.chat)} />;
  }
  if (view === "groups") {
    const rawGroupId = Number(firstParam(params.group));
    return <GroupsFullPage initialGroupId={Number.isSafeInteger(rawGroupId) && rawGroupId > 0 ? rawGroupId : undefined} />;
  }
  if (view && view !== "overview") redirect("/social");
  return <SocialHome />;
}
