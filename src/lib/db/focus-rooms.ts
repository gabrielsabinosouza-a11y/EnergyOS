import pool from "../db";
import { NotFoundError, ConflictError, ForbiddenError } from "../errors";
import { ValidationError, parseProfileId } from "./validation";
import { recordMissionProgress } from "./daily-quests";
import { todayIso } from "./dates";
import { endFocusSession } from "./focus";
import { clearAllGroupRoomPresence, clearGroupRoomPresence, ensureGroupRoomPresenceSchema } from "./group-room-presence";
import { FOCUS_DURATION_MIN_MINUTES, FOCUS_DURATION_MAX_MINUTES, isValidFocusDurationMinutes } from "../focus-duration";
import { assertPremiumAuraAccess } from "./store";
import {
  canCancelFocusSession,
  focusPhaseAt,
} from "@/../apps/mobile/src/shared/focus-session-state";

// Types matching the database schema
export type RoomStatus = "waiting" | "active" | "paused" | "completed" | "expired" | "restarting" | "confirming";
export type RestartChoice = "pending" | "confirmed" | "declined";
export type ParticipantSessionStatus = "waiting" | "focusing" | "completed" | "left";

function timestampMs(value: Date | string): number {
  return typeof value === "string" ? new Date(value).getTime() : value.getTime();
}

export interface FocusRoomRow {
  id: string | number;
  code: string;
  host_profile_id: string;
  status: RoomStatus;
  duration_minutes: number;
  energy_type: string | null;
  created_at: Date | string;
  started_at: Date | string | null;
  ended_at: Date | string | null;
  ends_at: Date | string | null;
  paused_at: Date | string | null;
  remaining_seconds: number;
  elapsed_seconds: number;
  last_resumed_at: Date | string | null;
}

export interface RoomParticipantRow {
  id: string | number;
  room_id: string | number;
  profile_id: string;
  joined_at: Date | string;
  session_status: ParticipantSessionStatus;
  selected_energy_type: string | null;
  completed_at: Date | string | null;
  gave_up_at: Date | string | null;
  restart_choice: string | null;
}

export interface FocusRoom {
  id: number;
  code: string;
  hostProfileId: string;
  host?: { id: string; displayName: string; photoUrl?: string };
  status: RoomStatus;
  durationMinutes: number;
  energyType: string | null;
  createdAt: string;
  startedAt?: string;
  endedAt?: string;
  endsAt?: string;
  pausedAt?: string;
  remainingSeconds?: number;
  elapsedSeconds: number;
  lastResumedAt?: string;
  participants: RoomParticipant[];
}

export interface RoomParticipant {
  id: number;
  profileId: string;
  profile?: { id: string; displayName: string; photoUrl?: string; equippedDecorationId?: string };
  joinedAt: string;
  sessionStatus: ParticipantSessionStatus;
  selectedEnergyType: string | null;
  completedAt?: string;
  gaveUpAt?: string;
  /** Restart-request answer: 'pending' until the user acts, 'confirmed' to
   *  play again, 'declined' when the user chose to leave instead. */
  restartChoice: RestartChoice;
}

export type RoomJoinRequestStatus = "pending" | "accepted" | "rejected";
export interface RoomJoinRequest {
  id: number;
  roomId: number;
  roomCode: string;
  requesterProfileId: string;
  requester?: { id: string; displayName: string; photoUrl?: string; equippedDecorationId?: string };
  selectedEnergyType: string | null;
  status: RoomJoinRequestStatus;
  requestedAt: string;
  respondedAt?: string;
  respondedByProfileId?: string;
}

// Helper to map database row to domain object
function mapFocusRoom(row: FocusRoomRow, participants: RoomParticipant[] = []): FocusRoom {
  return {
    id: Number(row.id),
    code: row.code,
    hostProfileId: row.host_profile_id,
    status: row.status,
    durationMinutes: row.duration_minutes,
    energyType: row.energy_type ?? null,
    createdAt: typeof row.created_at === "string" ? row.created_at : row.created_at.toISOString(),
    startedAt: row.started_at ? (typeof row.started_at === "string" ? row.started_at : row.started_at.toISOString()) : undefined,
    endedAt: row.ended_at ? (typeof row.ended_at === "string" ? row.ended_at : row.ended_at.toISOString()) : undefined,
    endsAt: row.ends_at ? (typeof row.ends_at === "string" ? row.ends_at : row.ends_at.toISOString()) : undefined,
    pausedAt: row.paused_at ? (typeof row.paused_at === "string" ? row.paused_at : row.paused_at.toISOString()) : undefined,
    remainingSeconds: row.remaining_seconds,
    elapsedSeconds: row.elapsed_seconds,
    lastResumedAt: row.last_resumed_at ? (typeof row.last_resumed_at === "string" ? row.last_resumed_at : row.last_resumed_at.toISOString()) : undefined,
    participants,
  };
}

function mapRoomParticipant(row: RoomParticipantRow, profile?: { id: string; displayName: string; photoUrl?: string; equippedDecorationId?: string }): RoomParticipant {
  return {
    id: Number(row.id),
    profileId: row.profile_id,
    profile,
    joinedAt: typeof row.joined_at === "string" ? row.joined_at : row.joined_at.toISOString(),
    sessionStatus: row.session_status,
    selectedEnergyType: row.selected_energy_type ?? null,
    completedAt: row.completed_at ? (typeof row.completed_at === "string" ? row.completed_at : row.completed_at.toISOString()) : undefined,
    gaveUpAt: row.gave_up_at ? (typeof row.gave_up_at === "string" ? row.gave_up_at : row.gave_up_at.toISOString()) : undefined,
    restartChoice: (row.restart_choice || "pending") as RestartChoice,
  };
}

// Generate a unique 6-character room code
function generateRoomCode(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

// Check if a room code already exists
export async function roomCodeExists(code: string): Promise<boolean> {
  const result = await pool.query<{ count: string }>(
    `select count(*)::int as count from focus_rooms where code = $1`,
    [code]
  );
  return Number(result.rows[0]?.count ?? 0) > 0;
}

// Create a new focus room
export async function createFocusRoom(
  hostProfileId: string,
  durationMinutes: number,
  energyType?: string
): Promise<FocusRoom> {
  parseProfileId(hostProfileId);
  await assertPremiumAuraAccess(hostProfileId, energyType);
  if (!hostProfileId) throw new ValidationError("Host profile ID is required");
  if (!isValidFocusDurationMinutes(durationMinutes)) {
    throw new ValidationError(`Duração deve ser entre ${FOCUS_DURATION_MIN_MINUTES} e ${FOCUS_DURATION_MAX_MINUTES} minutos, em passos de 5.`);
  }

  // Generate a unique code
  let code = generateRoomCode();
  let attempts = 0;
  const maxAttempts = 10;

  while (await roomCodeExists(code) && attempts < maxAttempts) {
    code = generateRoomCode();
    attempts++;
  }

  if (attempts >= maxAttempts) {
    throw new ConflictError("Failed to generate a unique room code");
  }

  const client = await pool.connect();
  try {
    await client.query("begin");
    const result = await client.query<FocusRoomRow>(
      `insert into focus_rooms (code, host_profile_id, status, duration_minutes, energy_type)
       values ($1, $2, $3, $4, $5)
       returning id, code, host_profile_id, status, duration_minutes, energy_type, created_at, started_at, ended_at, ends_at, paused_at, remaining_seconds, elapsed_seconds, last_resumed_at`,
      [code, hostProfileId, "waiting", durationMinutes, energyType ?? null]
    );

    // Add host as first participant
    await client.query<RoomParticipantRow>(
      `insert into room_participants (room_id, profile_id, session_status, selected_energy_type)
       values ($1, $2, $3, $4)`,
      [result.rows[0].id, hostProfileId, "waiting", energyType ?? null]
    );

    await client.query("commit");

    // Fetch the created room with participants
    const room = await getFocusRoomById(hostProfileId, Number(result.rows[0].id));
    return room!;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

// Get a focus room by ID
export async function getFocusRoomById(profileId: string, roomId: number): Promise<FocusRoom | null> {
  const parsedProfileId = parseProfileId(profileId);
  
  const result = await pool.query<FocusRoomRow>(
    `select id, code, host_profile_id, status, duration_minutes, energy_type, created_at, started_at, ended_at, ends_at, paused_at, remaining_seconds, elapsed_seconds, last_resumed_at
     from focus_rooms where id = $1`,
    [roomId]
  );

  if (!result.rows[0]) return null;

  const row = result.rows[0];
  
  // Authorization check: user must be the host or a participant
  if (row.host_profile_id !== parsedProfileId) {
    const participants = await getRoomParticipants(roomId);
    const isParticipant = participants.some((p) => p.profileId === parsedProfileId);
    if (!isParticipant) {
      throw new ForbiddenError("Você não tem permissão para acessar esta sala.");
    }
  }

  const participants = await getRoomParticipants(roomId);
  return mapFocusRoom(row, participants);
}

    function mapJoinRequest(row: {
      id: string | number; room_id: string | number; room_code: string;
      requester_profile_id: string; display_name: string; photo_url: string | null;
      equipped_decoration_id: string | null;
      selected_energy_type: string | null; status: RoomJoinRequestStatus;
      requested_at: Date | string; responded_at: Date | string | null;
      responded_by_profile_id: string | null;
    }): RoomJoinRequest {
      return {
        id: Number(row.id), roomId: Number(row.room_id), roomCode: row.room_code,
        requesterProfileId: row.requester_profile_id,
        requester: { id: row.requester_profile_id, displayName: row.display_name || "Anônimo", photoUrl: row.photo_url ?? undefined, equippedDecorationId: row.equipped_decoration_id ?? undefined },
        selectedEnergyType: row.selected_energy_type,
        status: row.status,
        requestedAt: typeof row.requested_at === "string" ? row.requested_at : row.requested_at.toISOString(),
        respondedAt: row.responded_at ? (typeof row.responded_at === "string" ? row.responded_at : row.responded_at.toISOString()) : undefined,
        respondedByProfileId: row.responded_by_profile_id ?? undefined,
      };
    }

    const joinRequestSelect = `select r.id, r.room_id, fr.code as room_code, r.requester_profile_id,
      p.display_name, p.photo_url, p.equipped_decoration_id, r.selected_energy_type, r.status, r.requested_at,
      r.responded_at, r.responded_by_profile_id
      from room_join_requests r join focus_rooms fr on fr.id = r.room_id
      left join profiles p on p.id = r.requester_profile_id`;

    async function closePendingJoinRequests(roomId: number): Promise<void> {
      await pool.query(`update room_join_requests set status = 'rejected', responded_at = coalesce(responded_at, now())
        where room_id = $1 and status = 'pending'`, [roomId]);
    }

    export async function getOwnPendingJoinRequests(profileId: string): Promise<RoomJoinRequest[]> {
      parseProfileId(profileId);
      const result = await pool.query(joinRequestSelect + ` where r.requester_profile_id = $1 and r.status = 'pending' order by r.requested_at desc`, [profileId]);
      return result.rows.map(mapJoinRequest);
    }

    export async function getJoinRequestStatus(profileId: string, requestId: number): Promise<RoomJoinRequest | null> {
      parseProfileId(profileId);
      const result = await pool.query(joinRequestSelect + ` where r.id = $1 and r.requester_profile_id = $2`, [requestId, profileId]);
      return result.rows[0] ? mapJoinRequest(result.rows[0]) : null;
    }

    export async function getOwnerPendingJoinRequests(profileId: string, roomId: number): Promise<RoomJoinRequest[]> {
      parseProfileId(profileId);
      const result = await pool.query(joinRequestSelect + ` where r.room_id = $1 and fr.host_profile_id = $2 and r.status = 'pending' order by r.requested_at`, [roomId, profileId]);
      return result.rows.map(mapJoinRequest);
    }

    export type PendingJoinRequestCount = { roomId: number; pendingCount: number };

    // Count pending join requests for every room the current user hosts. Used
    // by the salas list view so host approval prompts stay visible even when
    // the host is not sitting on the room screen.
    export async function getPendingJoinRequestCounts(profileId: string): Promise<PendingJoinRequestCount[]> {
      parseProfileId(profileId);
      const result = await pool.query<{ room_id: string | number; count: string }>(
        `select r.room_id, count(*)::int as count
         from room_join_requests r
         join focus_rooms fr on fr.id = r.room_id
         where fr.host_profile_id = $1 and r.status = 'pending'
         group by r.room_id`,
        [profileId]
      );
      return result.rows.map((row) => ({ roomId: Number(row.room_id), pendingCount: Number(row.count) }));
    }

    export async function createJoinRequest(roomId: number, profileId: string, selectedEnergyType?: string): Promise<RoomJoinRequest> {
      parseProfileId(profileId);
      await assertPremiumAuraAccess(profileId, selectedEnergyType);
      const client = await pool.connect();
      try {
        await client.query("begin");
        const room = await client.query<{ status: RoomStatus; duration_minutes: number; elapsed_seconds: number; last_resumed_at: Date | string | null }>(
          `select status, duration_minutes, elapsed_seconds, last_resumed_at from focus_rooms where id = $1 for update`, [roomId]);
        if (!room.rows[0]) throw new NotFoundError("Room not found");
        const state = room.rows[0];
        if (!["waiting", "active", "paused"].includes(state.status)) throw new ConflictError("Cannot join a room that has already started or completed");
        if (state.status === "active" || state.status === "paused") {
          let elapsed = state.elapsed_seconds ?? 0;
          if (state.status === "active" && state.last_resumed_at) elapsed += Math.max(0, Math.floor((Date.now() - new Date(state.last_resumed_at).getTime()) / 1000));
          if (Math.max(0, state.duration_minutes * 60 - elapsed) < state.duration_minutes * 30) throw new ConflictError("O tempo está muito curto para focar, tente outra sala");
        }
        const existing = await client.query<{ id: string | number }>(`select id from room_participants where room_id = $1 and profile_id = $2`, [roomId, profileId]);
        if (existing.rows[0]) {
          throw new ConflictError("Você já participa desta sala.");
        }
        const admitted = await client.query<{ count: string }>(`select count(*)::int as count from room_participants where room_id = $1`, [roomId]);
        if (Number(admitted.rows[0]?.count ?? 0) >= 10) throw new ConflictError("Esta sala está cheia, tente outra ou crie a sua");
        await client.query(`insert into room_join_requests (room_id, requester_profile_id, selected_energy_type)
          values ($1, $2, $3) on conflict (room_id, requester_profile_id) where status = 'pending'
          do update set selected_energy_type = coalesce(excluded.selected_energy_type, room_join_requests.selected_energy_type)
          returning id`, [roomId, profileId, selectedEnergyType ?? null]);
        await client.query("commit");
        const request = await pool.query(joinRequestSelect + ` where r.room_id = $1 and r.requester_profile_id = $2 and r.status = 'pending'`, [roomId, profileId]);
        return mapJoinRequest(request.rows[0]);
      } catch (error) { await client.query("rollback"); throw error; } finally { client.release(); }
    }

    export async function respondToJoinRequest(requestId: number, ownerProfileId: string, accept: boolean): Promise<RoomJoinRequest> {
      parseProfileId(ownerProfileId);
      const client = await pool.connect();
      try {
        await client.query("begin");
        const found = await client.query<{ room_id: string | number; host_profile_id: string; status: RoomJoinRequestStatus; duration_minutes: number; room_status: RoomStatus; elapsed_seconds: number; last_resumed_at: Date | string | null }>(
          `select r.room_id, fr.host_profile_id, r.status, fr.duration_minutes, fr.status as room_status, fr.elapsed_seconds, fr.last_resumed_at
           from room_join_requests r join focus_rooms fr on fr.id = r.room_id where r.id = $1 for update`, [requestId]);
        if (!found.rows[0]) throw new NotFoundError("Solicitação não encontrada.");
        const row = found.rows[0];
        if (row.host_profile_id !== ownerProfileId) throw new ForbiddenError("Somente o anfitrião pode decidir.");
        if (row.status !== "pending") {
          const current = await client.query(joinRequestSelect + ` where r.id = $1`, [requestId]);
          await client.query("commit"); return mapJoinRequest(current.rows[0]);
        }
        if (!accept) {
          await client.query(`update room_join_requests set status = 'rejected', responded_at = now(), responded_by_profile_id = $2 where id = $1`, [requestId, ownerProfileId]);
        } else {
          if (!["waiting", "active", "paused"].includes(row.room_status)) {
            await client.query(`update room_join_requests set status = 'rejected', responded_at = now(), responded_by_profile_id = $2 where id = $1`, [requestId, ownerProfileId]);
            await client.query("commit");
            throw new ConflictError("A sala não está mais disponível.");
          }
          const count = await client.query<{ count: string }>(`select count(*)::int as count from room_participants where room_id = $1`, [row.room_id]);
          if (Number(count.rows[0]?.count ?? 0) >= 10) {
            await client.query(`update room_join_requests set status = 'rejected', responded_at = now(), responded_by_profile_id = $2 where id = $1`, [requestId, ownerProfileId]);
            await client.query("commit");
            throw new ConflictError("Esta sala está cheia, tente outra ou crie a sua");
          }
          if (row.room_status === "active" || row.room_status === "paused") {
            let elapsed = row.elapsed_seconds ?? 0;
            if (row.room_status === "active" && row.last_resumed_at) elapsed += Math.max(0, Math.floor((Date.now() - new Date(row.last_resumed_at).getTime()) / 1000));
            if (Math.max(0, row.duration_minutes * 60 - elapsed) < row.duration_minutes * 30) {
              await client.query(`update room_join_requests set status = 'rejected', responded_at = now(), responded_by_profile_id = $2 where id = $1`, [requestId, ownerProfileId]);
              await client.query("commit");
              throw new ConflictError("O tempo está muito curto para focar, tente outra sala");
            }
          }
          const req = await client.query<{ requester_profile_id: string; selected_energy_type: string | null }>(`select requester_profile_id, selected_energy_type from room_join_requests where id = $1`, [requestId]);
          await assertPremiumAuraAccess(req.rows[0].requester_profile_id, req.rows[0].selected_energy_type);
          const participantStatus = row.room_status === "waiting" ? "waiting" : "focusing";
          await client.query(`insert into room_participants (room_id, profile_id, session_status, selected_energy_type) values ($1, $2, $3, $4) on conflict (room_id, profile_id) do update set selected_energy_type = coalesce(excluded.selected_energy_type, room_participants.selected_energy_type)`, [row.room_id, req.rows[0].requester_profile_id, participantStatus, req.rows[0].selected_energy_type]);
          await client.query(`update room_join_requests set status = 'accepted', responded_at = now(), responded_by_profile_id = $2 where id = $1`, [requestId, ownerProfileId]);
        }
        const result = await client.query(joinRequestSelect + ` where r.id = $1`, [requestId]);
        await client.query("commit");
        return mapJoinRequest(result.rows[0]);
      } catch (error) { await client.query("rollback"); throw error; } finally { client.release(); }
    }

// Look up a room by its 6-character code WITHOUT the membership authorization
// check. Used by the join flows, which must add a brand-new participant to the
// room BEFORE any auth gate runs — otherwise first-time joiners would always be
// rejected for not yet being participants.
export async function findFocusRoomByCode(code: string): Promise<FocusRoom | null> {
  const result = await pool.query<FocusRoomRow>(
    `select id, code, host_profile_id, status, duration_minutes, energy_type, created_at, started_at, ended_at, ends_at, paused_at, remaining_seconds, elapsed_seconds, last_resumed_at
     from focus_rooms where code = $1`,
    [code]
  );

  if (!result.rows[0]) return null;

  const participants = await getRoomParticipants(Number(result.rows[0].id));
  return mapFocusRoom(result.rows[0], participants);
}

// Get a focus room by code (auth-restricted: host or participant only)
export async function getFocusRoomByCode(profileId: string, code: string): Promise<FocusRoom | null> {
  const parsedProfileId = parseProfileId(profileId);
  const room = await findFocusRoomByCode(code);

  if (!room) return null;
  
  // Authorization check: user must be the host or a participant
  if (room.hostProfileId !== parsedProfileId) {
    const isParticipant = room.participants.some((p) => p.profileId === parsedProfileId);
    if (!isParticipant) {
      throw new ForbiddenError("Você não tem permissão para acessar esta sala.");
    }
  }

  return room;
}

// Get all room participants
export async function getRoomParticipants(roomId: number): Promise<RoomParticipant[]> {
  const result = await pool.query<RoomParticipantRow & { display_name: string; photo_url: string | null; equipped_decoration_id: string | null }>(
    `select 
       rp.id, rp.room_id, rp.profile_id, rp.joined_at, rp.session_status, rp.selected_energy_type, rp.completed_at, rp.gave_up_at, rp.restart_choice,
       p.display_name, p.photo_url, p.equipped_decoration_id
     from room_participants rp
     left join profiles p on rp.profile_id = p.id
     where rp.room_id = $1
     order by rp.joined_at`,
    [roomId]
  );

  return result.rows.map((row) =>
    mapRoomParticipant(row, row.display_name ? { id: row.profile_id, displayName: row.display_name, photoUrl: row.photo_url ?? undefined, equippedDecorationId: row.equipped_decoration_id ?? undefined } : undefined)
  );
}

// Update a participant's selected energy type
export async function updateParticipantEnergyType(roomId: number, profileId: string, energyType: string): Promise<RoomParticipant> {
  parseProfileId(profileId);
  await assertPremiumAuraAccess(profileId, energyType);
  
  const result = await pool.query<RoomParticipantRow>(
    `update room_participants 
     set selected_energy_type = $1 
     where room_id = $2 and profile_id = $3 
     returning id, room_id, profile_id, joined_at, session_status, selected_energy_type, completed_at, gave_up_at, restart_choice`,
    [energyType, roomId, profileId]
  );

  if (!result.rows[0]) {
    throw new NotFoundError("Participant not found");
  }

  return mapRoomParticipant(result.rows[0]);
}

// Update the room's duration (host only)
export async function updateRoomDuration(roomId: number, hostProfileId: string, durationMinutes: number): Promise<FocusRoom> {
  parseProfileId(hostProfileId);
  if (!isValidFocusDurationMinutes(durationMinutes)) {
    throw new ValidationError(`Duração deve ser entre ${FOCUS_DURATION_MIN_MINUTES} e ${FOCUS_DURATION_MAX_MINUTES} minutos, em passos de 5.`);
  }

  const client = await pool.connect();
  try {
    await client.query("begin");
    
    // Verify host and room state
    const room = await client.query<{ host_profile_id: string; status: RoomStatus }>(
      `select host_profile_id, status from focus_rooms where id = $1 for update`,
      [roomId]
    );

    if (!room.rows[0]) {
      await client.query("rollback");
      throw new NotFoundError("Room not found");
    }

    if (room.rows[0].host_profile_id !== hostProfileId) {
      await client.query("rollback");
      throw new ForbiddenError("Only the host can update the room duration");
    }

    // Can only update duration when room is waiting or completed (not during a session)
    if (room.rows[0].status !== "waiting" && room.rows[0].status !== "completed" && room.rows[0].status !== "confirming") {
      await client.query("rollback");
      throw new ConflictError("Cannot update duration once the room has started");
    }

    // If in confirming state, cancel the confirmation and reset responses
    if (room.rows[0].status === "confirming") {
      await client.query(
        `update focus_rooms set status = 'waiting' where id = $1`,
        [roomId]
      );
      await client.query(
        `update room_participants set restart_choice = 'pending' where room_id = $1 and session_status <> 'left'`,
        [roomId]
      );
    }

    const result = await client.query<FocusRoomRow>(
      `update focus_rooms set duration_minutes = $1 where id = $2 returning *`,
      [durationMinutes, roomId]
    );

    await client.query("commit");

    const participants = await getRoomParticipants(roomId);
    return mapFocusRoom(result.rows[0], participants);
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

// Add a participant to a room (idempotent).
// Re-joining a room the user is already in (e.g. the host, or a duplicate
// join) returns the existing participant instead of throwing, and refreshes
// their selected energy type if one was provided.
export async function addParticipantToRoom(roomId: number, profileId: string, selectedEnergyType?: string): Promise<RoomParticipant> {
  parseProfileId(profileId);
  await assertPremiumAuraAccess(profileId, selectedEnergyType);

  // Lock the room row so concurrent join attempts cannot both pass the
  // capacity check and admit an eleventh participant.
  const client = await pool.connect();
  try {
    await client.query("begin");

    const room = await client.query<{
      status: RoomStatus;
      duration_minutes: number;
      elapsed_seconds: number;
      last_resumed_at: Date | string | null;
    }>(
      `select status, duration_minutes, elapsed_seconds, last_resumed_at
       from focus_rooms where id = $1 for update`,
      [roomId]
    );

    if (!room.rows[0]) {
      throw new NotFoundError("Room not found");
    }

    const roomState = room.rows[0];
    if (roomState.status === "active" || roomState.status === "paused") {
      const totalSeconds = roomState.duration_minutes * 60;
      let elapsedSeconds = roomState.elapsed_seconds ?? 0;
      if (roomState.status === "active" && roomState.last_resumed_at) {
        const resumedAt = new Date(roomState.last_resumed_at).getTime();
        elapsedSeconds += Math.max(0, Math.floor((Date.now() - resumedAt) / 1000));
      }

      const remainingSeconds = Math.max(0, totalSeconds - elapsedSeconds);
      if (remainingSeconds < totalSeconds / 2) {
        throw new ConflictError("O tempo está muito curto para focar, tente outra sala");
      }
    }

    if (roomState.status !== "waiting") {
      throw new ConflictError("Cannot join a room that has already started or completed");
    }

    const existing = await client.query<{ id: string | number }>(
      `select id from room_participants where room_id = $1 and profile_id = $2`,
      [roomId, profileId]
    );
    if (existing.rows.length === 0) {
      const count = await client.query<{ count: string }>(
        `select count(*)::int as count from room_participants where room_id = $1`,
        [roomId]
      );
      if (Number(count.rows[0]?.count ?? 0) >= 10) {
        throw new ConflictError("Esta sala está cheia, tente outra ou crie a sua");
      }
    }

    // Upsert: if the user is already a participant, just update their
    // selected energy type.
    const result = await client.query<RoomParticipantRow>(
      `insert into room_participants (room_id, profile_id, session_status, selected_energy_type)
       values ($1, $2, $3, $4)
       on conflict (room_id, profile_id)
       do update set selected_energy_type = coalesce(excluded.selected_energy_type, room_participants.selected_energy_type)
       returning id, room_id, profile_id, joined_at, session_status, selected_energy_type, completed_at, gave_up_at, restart_choice`,
      [roomId, profileId, "waiting", selectedEnergyType ?? null]
    );

    await client.query("commit");
    return mapRoomParticipant(result.rows[0]);
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

// Remove a participant from a room
export async function removeParticipantFromRoom(roomId: number, profileId: string): Promise<void> {
  parseProfileId(profileId);

  const room = await pool.query<{ host_profile_id: string }>(
    `select host_profile_id from focus_rooms where id = $1`,
    [roomId],
  );
  if (room.rows[0]?.host_profile_id === profileId) {
    const next = await pool.query<{ profile_id: string }>(
      `select profile_id from room_participants
       where room_id = $1 and profile_id <> $2 and session_status <> 'left'
       order by joined_at asc limit 1`,
      [roomId, profileId],
    );
    if (next.rows[0]) {
      await pool.query(
        `update focus_rooms set host_profile_id = $2 where id = $1`,
        [roomId, next.rows[0].profile_id],
      );
    }
  }

  await clearGroupRoomPresence(roomId, profileId);
  await pool.query(
    `delete from room_participants where room_id = $1 and profile_id = $2`,
    [roomId, profileId]
  );
}

// Start a focus room (host only) - enters confirming state for group sessions
export async function startFocusRoom(roomId: number, hostProfileId: string): Promise<FocusRoom> {
  parseProfileId(hostProfileId);

  const client = await pool.connect();
  try {
    await client.query("begin");

    const room = await client.query<{ host_profile_id: string; status: RoomStatus; duration_minutes: number }>(
      `select host_profile_id, status, duration_minutes from focus_rooms where id = $1 for update`,
      [roomId],
    );

    if (!room.rows[0]) {
      await client.query("rollback");
      throw new NotFoundError("Sala não encontrada.");
    }

    if (room.rows[0].host_profile_id !== hostProfileId) {
      await client.query("rollback");
      throw new ForbiddenError("Apenas o anfitrião pode iniciar a sala.");
    }

    // Idempotent handling of already-started rooms: returning success (not
    // a conflict) keeps double-clicks and concurrent requests safe.
    if (room.rows[0].status === "active" || room.rows[0].status === "paused" ||
        room.rows[0].status === "confirming" || room.rows[0].status === "restarting") {
      await client.query("commit");
      const existing = await getFocusRoomById(hostProfileId, roomId);
      return existing!;
    }

    if (room.rows[0].status === "completed" || room.rows[0].status === "expired") {
      await client.query("rollback");
      throw new ConflictError("A sala já foi concluída.");
    }

    if (room.rows[0].status !== "waiting") {
      await client.query("rollback");
      throw new ConflictError("A sala não está aguardando início.");
    }

    const participantCount = await client.query<{ count: string }>(
      `select count(*)::int as count from room_participants where room_id = $1`,
      [roomId],
    );
    if (Number(participantCount.rows[0]?.count ?? 0) < 1) {
      await client.query("rollback");
      throw new ConflictError("A sala precisa de pelo menos um participante para iniciar.");
    }

    const durationMinutes = room.rows[0].duration_minutes;
    const now = new Date();
    const nowIso = now.toISOString();
    const endsAt = new Date(now.getTime() + durationMinutes * 60 * 1000).toISOString();

    const updated = await client.query(
      `update focus_rooms
          set status = 'active',
              started_at = $1,
              ends_at = $2,
              paused_at = null,
              remaining_seconds = $3,
              elapsed_seconds = 0,
              last_resumed_at = $1
        where id = $4 and status = 'waiting'`,
      [nowIso, endsAt, durationMinutes * 60, roomId],
    );

    if ((updated.rowCount ?? 0) === 0) {
      // Lost the race to another start request — accept the already-started state.
      await client.query("commit");
      const raced = await getFocusRoomById(hostProfileId, roomId);
      if (raced && (raced.status === "active" || raced.status === "paused" ||
                    raced.status === "confirming" || raced.status === "restarting")) {
        return raced;
      }
      throw new ConflictError("A sala não está aguardando início.");
    }

    await client.query(
      `update room_participants set session_status = 'focusing' where room_id = $1`,
      [roomId],
    );

    await client.query("commit");

    const startedRoom = await getFocusRoomById(hostProfileId, roomId);
    return startedRoom!;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

// Pause an active focus room (host only)
export async function pauseFocusRoom(roomId: number, hostProfileId: string): Promise<FocusRoom> {
  parseProfileId(hostProfileId);

  // Transaction with a row lock: two concurrent pauses can no longer both pass
  // the 'active' guard and each add their elapsed segment (double-counting).
  // The lock serializes them — the loser re-reads status='paused' and throws.
  const client = await pool.connect();
  try {
    await client.query("begin");
    const room = await client.query<{ host_profile_id: string; status: string; started_at: Date | string | null; last_resumed_at: Date | string | null; ends_at: Date | string | null; duration_minutes: number; elapsed_seconds: number }>(
      `select host_profile_id, status, started_at, last_resumed_at, ends_at, duration_minutes, elapsed_seconds from focus_rooms where id = $1 for update`,
      [roomId]
    );

    if (!room.rows[0]) {
      await client.query("rollback");
      throw new NotFoundError("Room not found");
    }

    if (room.rows[0].host_profile_id !== hostProfileId) {
      await client.query("rollback");
      throw new ForbiddenError("Only the host can pause the room");
    }

    if (room.rows[0].status !== "active") {
      await client.query("rollback");
      throw new ConflictError("Room is not in an active state");
    }

    const now = Date.now();
    if (room.rows[0].started_at &&
        focusPhaseAt(timestampMs(room.rows[0].started_at), now) === "grace_period") {
      await client.query("rollback");
      throw new ConflictError("A pausa estará disponível após o período de cancelamento.");
    }
    const lastResumed = room.rows[0].last_resumed_at
      ? new Date(
          typeof room.rows[0].last_resumed_at === "string"
            ? room.rows[0].last_resumed_at
            : room.rows[0].last_resumed_at.toISOString()
        ).getTime()
      : now;

    const currentSegment = Math.max(0, Math.round((now - lastResumed) / 1000));
    const endsAt = room.rows[0].ends_at ? new Date(typeof room.rows[0].ends_at === "string" ? room.rows[0].ends_at : room.rows[0].ends_at.toISOString()).getTime() : now + room.rows[0].duration_minutes * 60 * 1000;
    const remainingSeconds = Math.max(0, Math.round((endsAt - now) / 1000));

    await client.query(
      `update focus_rooms
         set status = 'paused',
             elapsed_seconds = elapsed_seconds + $1,
             remaining_seconds = $2,
             paused_at = $3,
             ends_at = null,
             last_resumed_at = null
       where id = $4`,
      [currentSegment, remainingSeconds, new Date(now).toISOString(), roomId]
    );
    await client.query(
      `update focus_sessions
          set paused_at = now(), paused_count = coalesce(paused_count, 0) + 1
        where room_id = $1 and ended_at is null and paused_at is null`,
      [roomId],
    );

    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }

  const pausedRoom = await getFocusRoomById(hostProfileId, roomId);
  return pausedRoom!;
}

// Resume a paused focus room (host only)
export async function resumeFocusRoom(roomId: number, hostProfileId: string): Promise<FocusRoom> {
  parseProfileId(hostProfileId);

  // Same row-lock pattern as pause: guards pause→resume and resume→resume
  // interleavings so `last_resumed_at` can't be written out of order.
  const client = await pool.connect();
  try {
    await client.query("begin");
    const room = await client.query<{ host_profile_id: string; status: string; remaining_seconds: number; duration_minutes: number }>(
      `select host_profile_id, status, remaining_seconds, duration_minutes from focus_rooms where id = $1 for update`,
      [roomId]
    );

    if (!room.rows[0]) {
      await client.query("rollback");
      throw new NotFoundError("Room not found");
    }

    if (room.rows[0].host_profile_id !== hostProfileId) {
      await client.query("rollback");
      throw new ForbiddenError("Only the host can resume the room");
    }

    if (room.rows[0].status !== "paused") {
      await client.query("rollback");
      throw new ConflictError("Room is not paused");
    }

    const remainingSeconds = Math.max(1, Number(room.rows[0].remaining_seconds || room.rows[0].duration_minutes * 60));
    const now = new Date();
    const endsAt = new Date(now.getTime() + remainingSeconds * 1000).toISOString();

    await client.query(
      `update focus_rooms
          set status = 'active',
              ends_at = $1,
              paused_at = null,
              remaining_seconds = $2,
              last_resumed_at = $3,
              elapsed_seconds = duration_minutes * 60 - $2
        where id = $4`,
      [endsAt, remainingSeconds, now.toISOString(), roomId]
    );
    await client.query(
      `update focus_sessions
          set total_paused_seconds = coalesce(total_paused_seconds, 0)
                + greatest(0, floor(extract(epoch from (now() - paused_at)))::int),
              paused_at = null
        where room_id = $1 and ended_at is null and paused_at is not null`,
      [roomId],
    );

    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }

  const resumedRoom = await getFocusRoomById(hostProfileId, roomId);
  return resumedRoom!;
}

// End a focus room
export async function endFocusRoom(roomId: number): Promise<FocusRoom> {
  const now = new Date().toISOString();

  await pool.query(
    `update focus_rooms set status = 'completed', ended_at = $1 where id = $2 and status in ('active', 'paused')`,
    [now, roomId]
  );
  await clearAllGroupRoomPresence(roomId);
  await closePendingJoinRequests(roomId);

  // Update participants who are still focusing to completed
  await pool.query(
    `update room_participants 
     set session_status = 'completed', completed_at = $1
     where room_id = $2 and session_status = 'focusing'`,
    [now, roomId]
  );

  // Fetch room details - we need a profile_id to get the room
  const room = await pool.query<{ id: string | number; host_profile_id: string }>(
    `select id, host_profile_id from focus_rooms where id = $1`,
    [roomId]
  );

  if (!room.rows[0]) {
    throw new NotFoundError("Room not found");
  }

  const completedRoom = await getFocusRoomById(room.rows[0].host_profile_id, roomId);
  return completedRoom!;
}

// "Parar" (host only, verified by the route). This is a GIVE-UP action scoped
// to the HOST'S OWN energy/session outcome: it marks only the host as having
// left ("desistiu") so their energy becomes extinguished and they get no
// completion reward. It does NOT end the room for everyone — the shared room
// timer continues running for every other participant, who can therefore still
// complete the full duration and collect the reward.
export async function stopFocusRoom(roomId: number, hostProfileId: string): Promise<FocusRoom> {
  parseProfileId(hostProfileId);
  await participantGaveUp(roomId, hostProfileId);
  const room = await pool.query<{ host_profile_id: string }>(
    `select host_profile_id from focus_rooms where id = $1`,
    [roomId],
  );
  if (!room.rows[0]) throw new NotFoundError("Room not found");
  const updatedRoom = await getFocusRoomById(room.rows[0].host_profile_id, roomId);
  return updatedRoom!;
}


// Mark a participant as having given up
export async function participantGaveUp(roomId: number, profileId: string): Promise<void> {
  parseProfileId(profileId);

  const now = new Date().toISOString();

  const room = await pool.query<{ host_profile_id: string; status: RoomStatus; started_at: Date | string | null; server_now: Date | string }>(
    `select host_profile_id, status, started_at, now() as server_now from focus_rooms where id = $1`,
    [roomId],
  );
  if (!room.rows[0] || (room.rows[0].status !== "active" && room.rows[0].status !== "paused")) {
    throw new ConflictError("A sala não está em andamento.");
  }
  const focusSession = await pool.query<{ id: number; started_at: Date | string; paused_count: number | null }>(
    `select id, started_at, paused_count from focus_sessions
      where room_id = $1 and profile_id = $2 and ended_at is null
      order by started_at desc limit 1`,
    [roomId, profileId],
  );
  const sessionStartedAt = focusSession.rows[0]?.started_at ?? room.rows[0].started_at;
  if (sessionStartedAt &&
      focusPhaseAt(timestampMs(sessionStartedAt), timestampMs(room.rows[0].server_now)) === "grace_period") {
    throw new ConflictError("O período de cancelamento ainda está ativo.");
  }
  if (room.rows[0]?.host_profile_id === profileId) {
    const next = await pool.query<{ profile_id: string }>(
      `select profile_id from room_participants
       where room_id = $1 and profile_id <> $2 and session_status <> 'left'
       order by joined_at asc limit 1`,
      [roomId, profileId],
    );
    if (next.rows[0]) {
      await pool.query(
        `update focus_rooms set host_profile_id = $2 where id = $1`,
        [roomId, next.rows[0].profile_id],
      );
    }
  }

  await pool.query(
    `update room_participants
     set session_status = 'left', gave_up_at = $1
     where room_id = $2 and profile_id = $3`,
    [now, roomId, profileId]
  );
  await clearGroupRoomPresence(roomId, profileId);
  if (focusSession.rows[0]) {
    await endFocusSession(
      profileId,
      Number(focusSession.rows[0].id),
      0,
      true,
      Number(focusSession.rows[0].paused_count) || 0,
      undefined,
      "gave_up",
    );
  }

  // Note: Garden withering for focus rooms is handled separately
  // via the individual session completion flow
}

export async function cancelRoomParticipantGrace(roomId: number, profileId: string): Promise<void> {
  parseProfileId(profileId);
  const client = await pool.connect();
  try {
    await client.query("begin");
    const room = await client.query<{
      status: RoomStatus;
      started_at: Date | string | null;
      server_now: Date | string;
    }>(
      `select status, started_at, now() as server_now from focus_rooms where id = $1 for update`,
      [roomId],
    );
    if (!room.rows[0] || (room.rows[0].status !== "active" && room.rows[0].status !== "paused")) {
      throw new ConflictError("A sala não está em andamento.");
    }
    const participant = await client.query<{ session_status: ParticipantSessionStatus }>(
      `select session_status from room_participants where room_id = $1 and profile_id = $2 for update`,
      [roomId, profileId],
    );
    if (!participant.rows[0] || participant.rows[0].session_status !== "focusing") {
      throw new ConflictError("Você não está focando nesta sala.");
    }
    const session = await client.query<{ id: number; started_at: Date | string }>(
      `select id, started_at from focus_sessions
        where room_id = $1 and profile_id = $2 and ended_at is null
        order by started_at desc limit 1 for update`,
      [roomId, profileId],
    );
    const startedAt = session.rows[0]?.started_at ?? room.rows[0].started_at;
    if (!startedAt || !canCancelFocusSession(timestampMs(startedAt), timestampMs(room.rows[0].server_now))) {
      throw new ConflictError("O período de cancelamento terminou. Você pode desistir da sessão.");
    }
    if (session.rows[0]) {
      await client.query(
        `delete from focus_sessions where id = $1 and profile_id = $2 and ended_at is null`,
        [session.rows[0].id, profileId],
      );
    }
    await client.query(
      `update room_participants
          set session_status = 'waiting', completed_at = null, gave_up_at = null
        where room_id = $1 and profile_id = $2 and session_status = 'focusing'`,
      [roomId, profileId],
    );
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
  await clearGroupRoomPresence(roomId, profileId);
}


// Mark a participant as having completed their session
export async function participantCompleted(roomId: number, profileId: string): Promise<void> {
  parseProfileId(profileId);
  
  const now = new Date().toISOString();

  await pool.query(
    `update room_participants 
     set session_status = 'completed', completed_at = $1
     where room_id = $2 and profile_id = $3`,
    [now, roomId, profileId]
  );
  await clearGroupRoomPresence(roomId, profileId);
}

// Get all focus rooms for a user.
// When `forList` is true (default list view) we hide stale/archived rooms:
//  - EXPIRED rooms are always hidden.
//  - COMPLETED rooms older than `completedRetentionMs` (24h) are hidden so the
//    list doesn't accumulate clutter. Open/active/waiting rooms always show.
export async function getUserFocusRooms(
  profileId: string,
  forList: boolean = true,
  completedRetentionMs = 24 * 60 * 60 * 1000,
): Promise<FocusRoom[]> {
  parseProfileId(profileId);
  
  const ret = await pool.query<{ room_id: string | number }>(
    `select room_id from room_participants where profile_id = $1 order by joined_at desc`,
    [profileId],
  );

  // The user's own hosted rooms are always kept visible (even orphaned ones
  // where they no longer appear in room_participants, e.g. after leaving), so
  // they never lose the ability to see and delete rooms they created.
  const hosted = await pool.query<{ room_id: string | number }>(
    `select id as room_id from focus_rooms where host_profile_id = $1 order by created_at desc`,
    [profileId],
  );

  const roomIds = new Set<number>();
  for (const row of ret.rows) roomIds.add(Number(row.room_id));
  for (const row of hosted.rows) roomIds.add(Number(row.room_id));

  const rooms: FocusRoom[] = [];
  for (const id of roomIds) {
    const room = await getFocusRoomById(profileId, id);
    if (!room) continue;

    if (forList) {
      const IHost = room.hostProfileId === profileId;
      // Rooms this user created are always kept visible so they can be
      // reviewed and deleted, even once expired or completed.
      if (!IHost) {
        if (room.status === "expired") continue;
        if (room.status === "completed") {
          const reference = new Date(room.endedAt ?? room.createdAt).getTime();
          if (Date.now() - reference > completedRetentionMs) continue;
        }
      }
    }

    rooms.push(room);
  }

  return rooms;
}

// Get active rooms (for real-time display)
export async function getActiveRoomsForUser(profileId: string): Promise<FocusRoom[]> {
  parseProfileId(profileId);
  
  const result = await pool.query<{ room_id: string | number }>(
    `select room_id from room_participants 
     where profile_id = $1 and session_status in ('waiting', 'focusing')
     order by joined_at desc`,
    [profileId]
  );

  const rooms: FocusRoom[] = [];
  for (const row of result.rows) {
    const room = await getFocusRoomById(profileId, Number(row.room_id));
    if (room && (room.status === "active" || room.status === "paused")) rooms.push(room);
  }

  return rooms;
}

// Get a room's current status (no auth, no participant fetch). Used by
// status-sensitive helpers such as the leave route.
export async function getFocusRoomStatus(roomId: number): Promise<RoomStatus | null> {
  const result = await pool.query<{ status: RoomStatus }>(
    `select status from focus_rooms where id = $1`,
    [roomId],
  );
  return result.rows[0]?.status ?? null;
}

// Permanently delete a focus room and its participants (cascade).
// If the room is ACTIVE or PAUSED, it will be ended (completed) first.
export async function deleteFocusRoom(roomId: number, requesterProfileId: string, requesterRole?: string): Promise<void> {
  parseProfileId(requesterProfileId);
  
  const result = await pool.query<{ id: string | number; status: string; host_profile_id: string }>(
    `select id, status, host_profile_id from focus_rooms where id = $1`,
    [roomId],
  );
  if (!result.rows[0]) {
    throw new NotFoundError("Sala não encontrada.");
  }
  
  // Authorization check: only the host or an admin can delete the room
  if (result.rows[0].host_profile_id !== requesterProfileId && requesterRole !== "admin" && requesterRole !== "owner") {
    throw new ForbiddenError("Only the host or an admin can delete this room");
  }
  
  // If room is active or paused, end it first
  if (result.rows[0].status === "active" || result.rows[0].status === "paused") {
    await endFocusRoom(roomId);
  }

  const deleted = await pool.query<{ id: string | number }>(
    `delete from focus_rooms where id = $1 returning id`,
    [roomId],
  );
  if (!deleted.rows[0]) {
    throw new NotFoundError("Sala não encontrada.");
  }
}

// Mark a WAITING room as expired (stale, never started). No-op if not WAITING.
export async function expireFocusRoom(roomId: number): Promise<boolean> {
  const result = await pool.query<{ id: string | number }>(
    `update focus_rooms
     set status = 'expired',
         ended_at = coalesce(ended_at, now())
     where id = $1 and status = 'waiting'
     returning id`,
    [roomId],
  );
  if (result.rows[0]) await closePendingJoinRequests(roomId);
  return Boolean(result.rows[0]);
}

// Mark a room as completed (idempotent). Anyone who finished a session may call
// this — it transitions the room and marks any still-"focusing" participants as
// completed so the historical record is accurate.
export async function completeFocusRoom(roomId: number): Promise<FocusRoom | null> {
  const now = new Date().toISOString();

  // Get room info first to know the duration
  const roomInfo = await pool.query<{ duration_minutes: number; host_profile_id: string }>(
    `select duration_minutes, host_profile_id from focus_rooms where id = $1`,
    [roomId],
  );
  
  if (!roomInfo.rows[0]) return null;
  
  const durationMinutes = roomInfo.rows[0].duration_minutes;

  // Only an ACTIVE or PAUSED room can be completed, and side effects (mission
  // progress, garden plants) run exactly once — when the transition happens.
  // Re-calling this on an already-completed room returns the room unchanged,
  // closing the duplicate-garden-planting hole.
  const transition = await pool.query<{ id: string | number }>(
    `update focus_rooms
     set status = 'completed', ended_at = coalesce(ended_at, $1)
     where id = $2 and status in ('active', 'paused')
     returning id`,
    [now, roomId],
  );
  const transitioned = Boolean(transition.rows[0]);

  if (transitioned) {
    await clearAllGroupRoomPresence(roomId);
    await closePendingJoinRequests(roomId);
    await pool.query(
      `update room_participants
       set session_status = 'completed', completed_at = coalesce(completed_at, $1)
       where room_id = $2 and session_status = 'focusing'`,
      [now, roomId],
    );

    // Advance the "participate in N different rooms today" mission (DISTINCT_ROOMS)
    // for every participant who just finished in this room.
    const participants = await pool.query<{ profile_id: string; session_status: string; selected_energy_type: string | null }>(
      `select profile_id, session_status, selected_energy_type from room_participants
       where room_id = $1 and session_status = 'completed'`,
      [roomId],
    );
    const today = todayIso();
    const dayStart = new Date(`${today}T00:00:00-03:00`).toISOString();
    
    for (const p of participants.rows) {
      // Update DISTINCT_ROOMS mission
      const cnt = await pool.query<{ n: string | number }>(
        `select count(distinct room_id) as n from room_participants
         where profile_id = $1 and completed_at is not null and completed_at >= $2`,
        [p.profile_id, dayStart],
      );
      await recordMissionProgress(p.profile_id, "DISTINCT_ROOMS", { setTo: Number(cnt.rows[0]?.n || 0) });
      

    }

    // Finalize the individual open focus_sessions of every participant who just
    // completed the room. Each participant creates their own session via
    // startFocus when the room starts; normally their own client calls endFocus
    // when the countdown hits zero. If that never ran (tab closed, missed
    // tick), the session stays open (dur=0, ended_at null) and the participant
    // gets no XP, coins, streak or focus event — so rooms silently never
    // counted toward their streak. Billing those sessions at the full room
    // duration gives every completing participant the same payout, and makes a
    // single focus session — room or dashboard — advance the streak. Already
    // finalized sessions are skipped by endFocusSession's atomic claim, so
    // there is no double-award for the participant whose client ended first.
    const unbilled = await pool.query<{ profile_id: string; id: string | number }>(
      `select s.id, s.profile_id
         from focus_sessions s
         join room_participants rp
           on rp.profile_id = s.profile_id and rp.room_id = s.room_id
        where s.room_id = $1 and s.ended_at is null and rp.session_status = 'completed'`,
      [roomId],
    );
    for (const s of unbilled.rows) {
      try {
        // Bill at the room's actual completion instant (`now` was captured when
        // the transition fired) so the streak and daily missions are credited on
        // the day the focus really happened — not the day someone finally came
        // back and triggered this fallback.
        await endFocusSession(s.profile_id, Number(s.id), Math.round(durationMinutes * 60), true, 0, now);
      } catch (err) {
        console.error(`[completeFocusRoom] finalize open session ${s.id} for ${s.profile_id}:`, err);
      }
    }
  }

  const room = await pool.query<{ id: string | number; host_profile_id: string }>(
    `select id, host_profile_id from focus_rooms where id = $1`,
    [roomId],
  );
  if (!room.rows[0]) return null;

  return getFocusRoomById(room.rows[0].host_profile_id, roomId);
}

// Restart a COMPLETED focus room for another round (host only, "Play Again").
// Instead of immediately flipping the room back to ACTIVE, the restart now
// enters a "confirming" state: every still-present participant is notified and
// must answer the prompt (Confirm → join the new round, Cancel → leave). The
// room actually restarts (status 'active') only once EVERY non-left participant
// has confirmed — see maybeFinalizeConfirmation. Participants who already left stay
// out of the voting. The host is auto-confirmed (they were the one who asked).
export async function restartFocusRoom(roomId: number, hostProfileId: string): Promise<FocusRoom> {
  parseProfileId(hostProfileId);
  await ensureGroupRoomPresenceSchema();

  // Transaction with a row lock: guards restart vs restart/complete races so
  // the completed→confirming transition can't be double-applied.
  const client = await pool.connect();
  try {
    await client.query("begin");
    const room = await client.query<{ host_profile_id: string; status: RoomStatus }>(
      `select host_profile_id, status from focus_rooms where id = $1 for update`,
      [roomId],
    );

    if (!room.rows[0]) {
      await client.query("rollback");
      throw new NotFoundError("Sala não encontrada.");
    }

    if (room.rows[0].host_profile_id !== hostProfileId) {
      await client.query("rollback");
      throw new ForbiddenError("Only the host can restart the room");
    }

    if (room.rows[0].status !== "completed") {
      await client.query("rollback");
      throw new ConflictError("A sala só pode ser reiniciada após a conclusão");
    }

    // Mark the room as awaiting confirmation.
    await client.query(
      `update focus_rooms set status = 'confirming' where id = $1`,
      [roomId],
    );
    await client.query(`delete from group_focus_room_presence where room_id = $1`, [roomId]);

    // Everyone still in the room is pending; the host (the initiator) is
    // already confirmed. Participants who left stay out (declined).
    await client.query(
      `update room_participants
       set restart_choice = case
             when profile_id = $2 then 'confirmed'
             when session_status = 'left' then 'declined'
             else 'pending'
           end
       where room_id = $1`,
      [roomId, hostProfileId],
    );

    // If every participant already answered before this call flocked through
    // (e.g. the host is the only member), finalize the confirmation right away.
    await maybeFinalizeConfirmation(client, roomId);

    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }

  const restartedRoom = await getFocusRoomById(hostProfileId, roomId);
  return restartedRoom!;
}

/**
 * When no non-left participant is still 'pending', the restart request is
 * fulfilled: the room flips back to ACTIVE with a fresh countdown and every
 * confirmed participant is reset to "focusing" for the new round.
 * MUST be called inside an open transaction (client) with the room row locked.
 */
async function maybeFinalizeRestart(client: import("pg").PoolClient, roomId: number): Promise<void> {
  const waiting = await client.query<{ n: string | number }>(
    `select count(*)::int as n
     from room_participants
     where room_id = $1 and session_status <> 'left' and restart_choice <> 'confirmed'`,
    [roomId],
  );
  if (Number(waiting.rows[0]?.n ?? 0) > 0) return;

  const now = new Date().toISOString();
  await client.query(
    `update focus_rooms
     set status = 'active', started_at = $1, ended_at = null, elapsed_seconds = 0, last_resumed_at = $1
     where id = $2 and status = 'restarting'`,
    [now, roomId],
  );

  // Only confirmed participants join the fresh round; anyone who declined is
  // already marked 'left' and stays out.
  await client.query(
    `update room_participants
     set session_status = 'focusing', completed_at = null, gave_up_at = null
     where room_id = $1 and restart_choice = 'confirmed'`,
    [roomId],
  );
}

/**
 * When no non-left participant is still 'pending' in the confirming state,
 * the session starts: the room flips to ACTIVE with a fresh countdown and every
 * confirmed participant is reset to "focusing" for the new round.
 * MUST be called inside an open transaction (client) with the room row locked.
 */
async function maybeFinalizeConfirmation(client: import("pg").PoolClient, roomId: number): Promise<void> {
  const waiting = await client.query<{ n: string | number }>(
    `select count(*)::int as n
     from room_participants
     where room_id = $1 and session_status <> 'left' and restart_choice <> 'confirmed'`,
    [roomId],
  );
  if (Number(waiting.rows[0]?.n ?? 0) > 0) return;

  const now = new Date().toISOString();
  await client.query(
    `update focus_rooms
     set status = 'active', started_at = $1, ended_at = null, elapsed_seconds = 0, last_resumed_at = $1
     where id = $2 and status = 'confirming'`,
     [now, roomId],
  );

  // All confirmed participants start focusing
  await client.query(
    `update room_participants
     set session_status = 'focusing', completed_at = null, gave_up_at = null
     where room_id = $1 and restart_choice = 'confirmed'`,
    [roomId],
  );
}

/**
 * Answer the pending confirmation prompt (any participant). `accepted` = true keeps
 * the user in the room for the session; false marks them as left (they leave
 * the room). When every remaining participant has confirmed, the room flips
 * back to ACTIVE automatically.
 */
export async function respondToConfirmation(roomId: number, profileId: string, accepted: boolean): Promise<FocusRoom> {
  parseProfileId(profileId);

  const client = await pool.connect();
  try {
    await client.query("begin");
    const room = await client.query<{ status: RoomStatus }>(
      `select status from focus_rooms where id = $1 for update`,
      [roomId],
    );

    if (!room.rows[0]) {
      await client.query("rollback");
      throw new NotFoundError("Sala não encontrada.");
    }

    const mine = await client.query<{ id: string | number }>(
      `select id from room_participants where room_id = $1 and profile_id = $2`,
      [roomId, profileId],
    );
    if (!mine.rows[0]) {
      await client.query("rollback");
      throw new NotFoundError("Você não faz parte desta sala.");
    }

    if (room.rows[0].status !== "confirming") {
      await client.query("rollback");
      throw new ConflictError("Não há nenhuma confirmação pendente nesta sala.");
    }

    const now = new Date().toISOString();

    if (accepted) {
      await client.query(
        `update room_participants
         set restart_choice = 'confirmed'
         where room_id = $1 and profile_id = $2 and session_status <> 'left'`,
        [roomId, profileId],
      );
    } else {
      // Decline = leave the room; the participant sits out this session
      await client.query(
        `update room_participants
         set session_status = 'left', gave_up_at = coalesce(gave_up_at, $3), restart_choice = 'declined'
         where room_id = $1 and profile_id = $2`,
        [roomId, profileId, now],
      );
      await clearGroupRoomPresence(roomId, profileId);
    }

    await maybeFinalizeConfirmation(client, roomId);

    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }

  const room = await getFocusRoomById(profileId, roomId);
  return room!;
}

/**
 * Cancel a pending confirmation (host only): the room goes back to 'waiting' or 'completed'
 * and every answer is reset so the host can ask again later.
 */
export async function cancelConfirmation(roomId: number, hostProfileId: string): Promise<FocusRoom> {
  parseProfileId(hostProfileId);

  const client = await pool.connect();
  try {
    await client.query("begin");
    const room = await client.query<{ host_profile_id: string; status: RoomStatus }>(
      `select host_profile_id, status from focus_rooms where id = $1 for update`,
      [roomId],
    );

    if (!room.rows[0]) {
      await client.query("rollback");
      throw new NotFoundError("Sala não encontrada.");
    }

    if (room.rows[0].host_profile_id !== hostProfileId) {
      await client.query("rollback");
      throw new ForbiddenError("Only the host can cancel the confirmation");
    }

    if (room.rows[0].status !== "confirming") {
      await client.query("rollback");
      throw new ConflictError("Não há nenhuma confirmação pendente para cancelar");
    }

    // Revert to previous state (waiting if first session, completed if restart)
    await client.query(
      `update focus_rooms set status = 'waiting' where id = $1 and status = 'confirming'`,
      [roomId],
    );
    await client.query(
      `update room_participants set restart_choice = 'pending' where room_id = $1 and session_status <> 'left'`,
      [roomId],
    );

    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }

  const room = await getFocusRoomById(hostProfileId, roomId);
  return room!;
}

/**
 * Remove a participant from the room during confirmation (host only).
 * The participant is marked as 'left' and can rejoin later.
 */
export async function removeParticipantFromRoomDuringConfirmation(roomId: number, hostProfileId: string, participantProfileId: string): Promise<void> {
  parseProfileId(hostProfileId);
  parseProfileId(participantProfileId);

  const client = await pool.connect();
  try {
    await client.query("begin");
    const room = await client.query<{ host_profile_id: string; status: RoomStatus }>(
      `select host_profile_id, status from focus_rooms where id = $1 for update`,
      [roomId],
    );

    if (!room.rows[0]) {
      await client.query("rollback");
      throw new NotFoundError("Sala não encontrada.");
    }

    if (room.rows[0].host_profile_id !== hostProfileId) {
      await client.query("rollback");
      throw new ForbiddenError("Only the host can remove participants");
    }

    if (room.rows[0].status !== "confirming") {
      await client.query("rollback");
      throw new ConflictError("Só é possível remover participantes durante a confirmação pendente");
    }

    const now = new Date().toISOString();
    await client.query(
      `update room_participants
       set session_status = 'left', gave_up_at = coalesce(gave_up_at, $1), restart_choice = 'declined'
       where room_id = $2 and profile_id = $3`,
      [now, roomId, participantProfileId],
    );
    await clearGroupRoomPresence(roomId, participantProfileId);

    await maybeFinalizeConfirmation(client, roomId);

    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Answer the pending restart prompt (any participant). `accepted` = true keeps
 * the user in the room for the next round; false marks them as left (they leave
 * the room). When every remaining participant has confirmed, the room flips
 * back to ACTIVE automatically.
 */
export async function respondToRestart(roomId: number, profileId: string, accepted: boolean): Promise<FocusRoom> {
  parseProfileId(profileId);

  const client = await pool.connect();
  try {
    await client.query("begin");
    const room = await client.query<{ status: RoomStatus }>(
      `select status from focus_rooms where id = $1 for update`,
      [roomId],
    );

    if (!room.rows[0]) {
      await client.query("rollback");
      throw new NotFoundError("Sala não encontrada.");
    }

    const mine = await client.query<{ id: string | number }>(
      `select id from room_participants where room_id = $1 and profile_id = $2`,
      [roomId, profileId],
    );
    if (!mine.rows[0]) {
      await client.query("rollback");
      throw new NotFoundError("Você não faz parte desta sala.");
    }

    if (room.rows[0].status !== "restarting") {
      await client.query("rollback");
      throw new ConflictError("Não há nenhun reinício pendente nesta sala.");
    }

    const now = new Date().toISOString();

    if (accepted) {
      await client.query(
        `update room_participants
         set restart_choice = 'confirmed'
         where room_id = $1 and profile_id = $2 and session_status <> 'left'`,
        [roomId, profileId],
      );
    } else {
      // Decline = leave the room; the participant sits out all future rounds.
      await client.query(
        `update room_participants
         set session_status = 'left', gave_up_at = coalesce(gave_up_at, $3), restart_choice = 'declined'
         where room_id = $1 and profile_id = $2`,
        [roomId, profileId, now],
      );
    }

    await maybeFinalizeRestart(client, roomId);

    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }

  const room = await getFocusRoomById(profileId, roomId);
  return room!;
}

/**
 * Abort a pending restart (host only): the room goes back to 'completed' and
 * every answer is reset so the host can ask again later.
 */
export async function cancelRestart(roomId: number, hostProfileId: string): Promise<FocusRoom> {
  parseProfileId(hostProfileId);

  const client = await pool.connect();
  try {
    await client.query("begin");
    const room = await client.query<{ host_profile_id: string; status: RoomStatus }>(
      `select host_profile_id, status from focus_rooms where id = $1 for update`,
      [roomId],
    );

    if (!room.rows[0]) {
      await client.query("rollback");
      throw new NotFoundError("Sala não encontrada.");
    }

    if (room.rows[0].host_profile_id !== hostProfileId) {
      await client.query("rollback");
      throw new ForbiddenError("Only the host can cancel the restart");
    }

    if (room.rows[0].status !== "restarting" && room.rows[0].status !== "confirming") {
      await client.query("rollback");
      throw new ConflictError("Não há nenhun reinício pendente para cancelar");
    }

    await client.query(
      `update focus_rooms set status = 'completed' where id = $1`,
      [roomId],
    );
    await client.query(
      `update room_participants set restart_choice = 'pending' where room_id = $1 and session_status <> 'left'`,
      [roomId],
    );

    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }

  const room = await getFocusRoomById(hostProfileId, roomId);
  return room!;
}

/**
 * Clean up focus rooms:
 *  - WAITING rooms older than `waitingTimeoutMs` (default 45 min) are marked "expired"
 *    so stale rooms that were never started don't accumulate.
 *  - RESTARTING rooms are reverted to 'completed' after `waitingTimeoutMs`: a
 *    restart nobody ever answered shouldn't block the room forever — the host
 *    can simply ask again.
 *  - COMPLETED/EXPIRED rooms older than `retentionMs` (default 24h) are hard-deleted.
 *    (They are already hidden from the default list after `listRetentionMs`.)
 * Returns a summary for logging.
 */
export async function cleanupStaleRooms(
  waitingTimeoutMs = 45 * 60 * 1000,
  retentionMs = 24 * 60 * 60 * 1000,
): Promise<{ expired: number; deleted: number }> {
  const waitingCutoff = new Date(Date.now() - waitingTimeoutMs).toISOString();
  const retentionCutoff = new Date(Date.now() - retentionMs).toISOString();

  const exp = await pool.query(
    `update focus_rooms
     set status = 'expired', ended_at = coalesce(ended_at, now())
     where status = 'waiting' and created_at < $1`,
    [waitingCutoff],
  );
  await pool.query(`update room_join_requests r set status = 'rejected', responded_at = coalesce(responded_at, now())
    from focus_rooms f where r.room_id = f.id and f.status = 'expired' and r.status = 'pending'`);

  // Unanswered restart/confirmation requests are rolled back to the completed state.
  await pool.query(
    `update focus_rooms
     set status = 'completed'
     where status in ('restarting', 'confirming') and coalesce(ended_at, created_at) < $1`,
    [waitingCutoff],
  );

  const del = await pool.query(
    `delete from focus_rooms
     where status in ('completed', 'expired') and coalesce(ended_at, created_at) < $1`,
    [retentionCutoff],
  );

  return { expired: exp.rowCount ?? 0, deleted: del.rowCount ?? 0 };
}
