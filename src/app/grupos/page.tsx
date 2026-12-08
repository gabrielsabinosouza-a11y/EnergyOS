import { redirect } from "next/navigation";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function GruposRedirect({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const target = new URLSearchParams({ panel: "groups" });
  const groupValue = params.group ?? params.groupId;
  const groupId = Array.isArray(groupValue) ? groupValue[0] : groupValue;
  if (groupId && /^\d+$/.test(groupId)) target.set("group", groupId);
  redirect(`/social?${target.toString()}`);
}
