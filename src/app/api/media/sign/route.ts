import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { rateLimitForProfile } from "@/lib/rate-limit";
import { AppError } from "@/lib/errors";
import { consumeMediaSignGrant } from "@/lib/db/media-quota";
import {
  CLOUDINARY_ALLOWED_FORMATS,
  cloudinarySignature,
  cloudinaryUploadFolder,
  getCloudinaryCredentials,
  type CloudinaryResourceType,
} from "@/lib/cloudinary-sign";

/**
 * POST /api/media/sign — issues a short-lived Cloudinary upload signature.
 * Clients then upload the file straight to Cloudinary (browser → CDN) with
 * api_key + timestamp + signature + folder; no unsigned preset is involved.
 */
export async function POST(request: NextRequest) {
  return handleRoute(request, async () => {
    const { profileId } = await requireAuth(request);
    await rateLimitForProfile(profileId, "media-sign", 30, 60_000);

    const body = await readJsonBody(request);
    const resourceType: CloudinaryResourceType =
      body.resourceType === "video" ? "video" : "image";

    // Persistent per-user quota: bounds total uploads per account per day
    // across all server instances (the rate limiter above is per-instance).
    const granted = await consumeMediaSignGrant(profileId);
    if (!granted) {
      throw new AppError("Limite diário de uploads atingido. Tente novamente amanhã.", 429);
    }

    const { cloudName, apiKey, apiSecret } = getCloudinaryCredentials();
    const timestamp = Math.floor(Date.now() / 1000);
    // allowed_formats and the per-user folder are covered by the signature,
    // so Cloudinary enforces them on the upload itself.
    const folder = cloudinaryUploadFolder(profileId);
    const params: Record<string, string> = {
      folder,
      timestamp: String(timestamp),
      allowed_formats: CLOUDINARY_ALLOWED_FORMATS[resourceType],
    };
    const signature = cloudinarySignature(params, apiSecret);

    return jsonOk({
      cloudName,
      apiKey,
      timestamp,
      signature,
      folder,
      allowedFormats: CLOUDINARY_ALLOWED_FORMATS[resourceType],
      resourceType,
    });
  });
}
