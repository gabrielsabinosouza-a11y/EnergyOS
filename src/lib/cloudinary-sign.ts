import { createHash } from "node:crypto";
import { AppError } from "./errors";

/**
 * Server-side Cloudinary signed-upload helpers.
 *
 * The browser never receives the API secret: clients ask /api/media/sign for
 * a short-lived signature over {folder, timestamp}, then upload directly to
 * Cloudinary with api_key + timestamp + signature + folder. Because every
 * non-file parameter must be covered by the signature, clients cannot add
 * their own params (public_id, transformations, etc.).
 */

export const CLOUDINARY_UPLOAD_FOLDER = "energyos-uploads";

export type CloudinaryResourceType = "image" | "video";

export function cloudinarySignature(
  params: Record<string, string>,
  apiSecret: string,
): string {
  const payload =
    Object.keys(params)
      .sort()
      .map((key) => `${key}=${params[key]}`)
      .join("&") + apiSecret;
  return createHash("sha1").update(payload).digest("hex");
}

export interface CloudinaryCredentials {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export function getCloudinaryCredentials(): CloudinaryCredentials {
  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) {
    throw new AppError("O serviço de imagens não está configurado.", 503);
  }
  return { cloudName, apiKey, apiSecret };
}
