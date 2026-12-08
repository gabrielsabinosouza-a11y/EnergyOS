import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { ensureUserBootstrap } from "@/lib/db/bootstrap";
import {
  getAllStreakShieldDesigns,
  getOwnedStreakShieldDesigns,
  getEquippedShieldDesignId,
  purchaseStreakShieldDesign,
  equipStreakShieldDesign,
} from "@/lib/db/store";
import { AppError } from "@/lib/errors";
import { readJsonBody } from "@/lib/http";
import { tryCreateNotification } from "@/lib/db/notifications";

// GET /api/store/shield-designs - Get all available shield designs
export async function GET(request: NextRequest) {
  try {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    
    const [designs, owned, equipped] = await Promise.all([
      getAllStreakShieldDesigns(),
      getOwnedStreakShieldDesigns(profileId),
      getEquippedShieldDesignId(profileId),
    ]);

    return NextResponse.json({
      designs,
      owned,
      equipped,
    });
  } catch (error) {
    console.error("Error fetching streak shield designs:", error);
    return NextResponse.json(
      { error: "Erro ao carregar designs de escudos" },
      { status: 500 },
    );
  }
}

// POST /api/store/shield-designs - Purchase a shield design
export async function POST(request: NextRequest) {
  try {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    
    const body = await readJsonBody(request);
    const { shieldDesignId } = body;

    if (!shieldDesignId || typeof shieldDesignId !== "string") {
      return NextResponse.json(
        { error: "ID do design do escudo é obrigatório" },
        { status: 400 },
      );
    }

    const result = await purchaseStreakShieldDesign(profileId, shieldDesignId);
    await tryCreateNotification({
      userId: profileId,
      type: "store_event",
      title: "Compra confirmada",
      body: "O design do escudo foi adicionado à sua coleção.",
      data: { url: "/loja", itemType: "shield_design", itemId: shieldDesignId },
      idempotencyKey: `store-shield-design:${shieldDesignId}`,
    });

    return NextResponse.json({
      success: true,
      balance: result.balance,
      ownedDesigns: result.ownedDesigns,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Error purchasing streak shield design:", error);
    return NextResponse.json(
      { error: "Erro ao comprar design do escudo" },
      { status: 500 },
    );
  }
}

// PATCH /api/store/shield-designs - Equip a shield design
export async function PATCH(request: NextRequest) {
  try {
    const { profileId } = await requireAuth(request);
    await ensureUserBootstrap(profileId);
    
    const body = await readJsonBody(request);
    const { shieldDesignId } = body;

    if (!shieldDesignId || typeof shieldDesignId !== "string") {
      return NextResponse.json(
        { error: "ID do design do escudo é obrigatório" },
        { status: 400 },
      );
    }

    const result = await equipStreakShieldDesign(profileId, shieldDesignId);

    return NextResponse.json({
      success: result.success,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Error equipping streak shield design:", error);
    return NextResponse.json(
      { error: "Erro ao equipar design do escudo" },
      { status: 500 },
    );
  }
}