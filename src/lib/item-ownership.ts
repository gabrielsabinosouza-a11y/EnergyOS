export function isOwned(itemId: string, ownedItemIds: readonly string[]): boolean {
  return ownedItemIds.includes(itemId);
}
