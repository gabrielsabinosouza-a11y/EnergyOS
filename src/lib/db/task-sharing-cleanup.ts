import type { PoolClient } from "pg";
import pool from "@/lib/db";
import type { TaskShareResourceType } from "@/types";

type Queryable = Pick<PoolClient, "query">;

function db(client?: Queryable): Queryable {
  return client ?? pool;
}

/**
 * Removes task shares between two profiles after a friendship ends.
 * A friend target is always the profile that received access, so both
 * directions are cleared: A -> B and B -> A.
 */
export async function deleteFriendTaskShares(
  profileIdA: string,
  profileIdB: string,
  client?: Queryable,
): Promise<void> {
  await db(client).query(
    `delete from task_shares
      where target_type = 'friend'
        and ((owner_id = $1 and target_id = $2) or (owner_id = $2 and target_id = $1))`,
    [profileIdA, profileIdB],
  );
}

/**
 * Removes shares a member created toward a group when they leave, are removed
 * from, or are banned from that group. Dangling group-target rows would
 * otherwise silently regain access if the member rejoined later.
 */
export async function deleteGroupMemberTaskShares(
  profileId: string,
  groupId: number,
  client?: Queryable,
): Promise<void> {
  await db(client).query(
    `delete from task_shares
      where owner_id = $1 and target_type = 'group' and target_id = $2`,
    [profileId, String(groupId)],
  );
}

/** Removes every share targeting a deleted group. */
export async function deleteGroupTaskShares(
  groupId: number,
  client?: Queryable,
): Promise<void> {
  await db(client).query(
    `delete from task_shares
      where target_type = 'group' and target_id = $1`,
    [String(groupId)],
  );
}

/**
 * Clears shares and comments attached to a deleted/archived task resource.
 * Resource ids are only meaningful within (owner_id, resource_type).
 */
export async function deleteTaskSharingForResource(
  ownerId: string,
  resourceType: TaskShareResourceType,
  resourceId: number,
  client?: Queryable,
): Promise<void> {
  const executor = db(client);
  await executor.query(
    `delete from task_comments
      where owner_id = $1 and resource_type = $2 and resource_id = $3`,
    [ownerId, resourceType, resourceId],
  );
  await executor.query(
    `delete from task_shares
      where owner_id = $1 and resource_type = $2 and resource_id = $3`,
    [ownerId, resourceType, resourceId],
  );
}
