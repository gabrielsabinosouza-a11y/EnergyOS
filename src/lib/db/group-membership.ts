import pool from "../db";
import { ForbiddenError } from "../errors";
import { parseProfileId, ValidationError } from "./validation";

/**
 * Throws unless `profileId` is a non-banned member of `groupId`.
 * Shared by group subresource readers (achievements, milestones, weekly
 * quest, contributions) that previously trusted any authenticated caller.
 */
export async function assertActiveGroupMember(
  groupId: number,
  profileId: string,
): Promise<void> {
  parseProfileId(profileId);
  if (!Number.isInteger(groupId) || groupId <= 0) {
    throw new ValidationError("Grupo inválido.");
  }
  const result = await pool.query(
    `select 1 from group_members
      where group_id = $1 and profile_id = $2
        and coalesce(is_banned, false) = false`,
    [groupId, profileId],
  );
  if (!result.rows[0]) {
    throw new ForbiddenError("Você não faz parte deste grupo.");
  }
}
