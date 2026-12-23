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

/**
 * File extensions Cloudinary will accept for each resource type. These are
 * signed into every upload grant, so a caller cannot bypass them — Cloudinary
 * rejects any upload whose format is not listed.
 *
 * The "video" resource type also carries chat documents (PDF/Office/ZIP), so
 * its list includes document extensions alongside video containers.
 */
export const CLOUDINARY_ALLOWED_FORMATS: Record<CloudinaryResourceType, string> = {
  image: "jpg,jpeg,png,webp,gif",
  video: "mp4,webm,mov,m4v,avi,mkv,pdf,doc,docx,xls,xlsx,ppt,pptx,zip,txt,csv",
};

/** Per-user upload folder — signed, so uploads cannot escape their owner's prefix. */
export function cloudinaryUploadFolder(profileId: string): string {
  return `${CLOUDINARY_UPLOAD_FOLDER}/${profileId}`;
}

/**
 * Returns true only for HTTPS URLs that point at an image uploaded through
 * this app's Cloudinary account and upload folder — the same shape produced
 * by uploadToCloudinary. Used to validate user-supplied media URLs before
 * they are stored and rendered to other users.
 */
export function isAllowedCloudinaryImageUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.hostname !== "res.cloudinary.com") return false;
  let cloudName: string;
  try {
    cloudName = getCloudinaryCredentials().cloudName;
  } catch {
    return false;
  }
  // secure_url always carries a /v<timestamp>/ segment between "upload" and
  // the folder (e.g. /<cloud>/image/upload/v1736…/energyos-uploads/<uid>/x.jpg).
  const pattern = new RegExp(
    `^/${cloudName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/image/upload/(?:v\\d+/)?${CLOUDINARY_UPLOAD_FOLDER.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/`,
  );
  return pattern.test(url.pathname);
}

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
