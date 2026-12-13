import type { NextRequest } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { handleRoute, jsonOk, readJsonBody } from "@/lib/http";
import { rateLimitForProfile } from "@/lib/rate-limit";
import {
  CLOUDINARY_UPLOAD_FOLDER,
  cloudinarySignature,
  getCloudinaryCredentials,
  type CloudinaryResourceType,
} from "@/lib/cloudinary-sign";

/**
 * POST /api/media/sign — issues a short-lived Cloudinary upload signature.
 * Clients then upload the file straight to Cloudinary (browser → CDN) with
 * api_key + timestamp + signature + folder; no unsigned preset is involved.
 */
export async function POST(request: NextRequest) {
  return handleRoute(async () => {
    const { profileId } = await requireAuth(request);
    rateLimitForProfile(profileId, "media-sign", 30, 60_000);

    const body = await readJsonBody(request);
    const resourceType: CloudinaryResourceType =
      body.resourceType === "video" ? "video" : "image";

    const { cloudName, apiKey, apiSecret } = getCloudinaryCredentials();
    const timestamp = Math.floor(Date.now() / 1000);
    const params: Record<string, string> = {
      folder: CLOUDINARY_UPLOAD_FOLDER,
      timestamp: String(timestamp),
    };
    const signature = cloudinarySignature(params, apiSecret);

    return jsonOk({
      cloudName,
      apiKey,
      timestamp,
      signature,
      folder: CLOUDINARY_UPLOAD_FOLDER,
      resourceType,
    });
  });
}
