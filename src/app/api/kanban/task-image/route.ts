import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server-auth";
import { AppError } from "@/lib/errors";
import { ValidationError } from "@/lib/db/validation";
import { handleRoute, routeContext } from "@/lib/http";
import { rateLimitForProfile } from "@/lib/rate-limit";
import { MAX_IMAGE_SIZE, validateTaskImage } from "@/lib/kanban-image-upload";
import {
  CLOUDINARY_UPLOAD_FOLDER,
  cloudinarySignature,
  getCloudinaryCredentials,
} from "@/lib/cloudinary-sign";

// Multipart bodies carry the file plus boundary/field overhead; allow ~1 MB
// of slack on top of the image cap so legitimate uploads are not rejected.
const MAX_MULTIPART_BODY_BYTES = MAX_IMAGE_SIZE + 1024 * 1024;

/**
 * Reads the request body with a hard byte limit so an oversized multipart
 * payload is never fully buffered by formData(). Throws AppError(413).
 */
async function readBodyWithLimit(request: NextRequest): Promise<ArrayBuffer> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_MULTIPART_BODY_BYTES) {
    throw new AppError("A imagem excede o tamanho máximo permitido.", 413);
  }
  if (!request.body) return new ArrayBuffer(0);

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_MULTIPART_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new AppError("A imagem excede o tamanho máximo permitido.", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return buffer.buffer;
}

export async function POST(request: NextRequest) {
  const context = routeContext(request);
  return handleRoute(request, async (ctx) => {
    const { profileId } = await requireAuth(request);
    ctx.profileId = profileId;
    await rateLimitForProfile(profileId, "kanban-image-upload", 12, 60_000);

    let form: FormData;
    try {
      const body = await readBodyWithLimit(request);
      const contentType = request.headers.get("content-type");
      form = await new Response(body, {
        headers: contentType ? { "content-type": contentType } : {},
      }).formData();
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new ValidationError("Envie um arquivo de imagem válido.");
    }
    const entry = form.get("file");
    if (!entry || typeof entry === "string" || !(entry instanceof File)) {
      throw new ValidationError("Selecione uma imagem para enviar.");
    }
    const validationError = validateTaskImage(entry);
    if (validationError) throw new ValidationError(validationError);

    // The client can spoof MIME metadata; verify the actual file signature too.
    const bytes = new Uint8Array(await entry.arrayBuffer());
    const isPng = bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => bytes[index] === byte);
    const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isWebp = bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
    const validSignature = entry.type === "image/png" ? isPng
      : entry.type === "image/webp" ? isWebp
        : (entry.type === "image/jpeg" || entry.type === "image/jpg") && isJpeg;
    if (!validSignature || bytes.length > MAX_IMAGE_SIZE) {
      throw new ValidationError("O conteúdo do arquivo não corresponde a um PNG, JPG ou WebP válido.");
    }

    const { cloudName, apiKey, apiSecret } = getCloudinaryCredentials();
    const timestamp = Math.floor(Date.now() / 1000);
    const signParams: Record<string, string> = {
      folder: CLOUDINARY_UPLOAD_FOLDER,
      timestamp: String(timestamp),
    };

    const upload = new FormData();
    upload.append("file", new Blob([bytes], { type: entry.type }), entry.name);
    upload.append("api_key", apiKey);
    upload.append("timestamp", String(timestamp));
    upload.append("signature", cloudinarySignature(signParams, apiSecret));
    upload.append("folder", CLOUDINARY_UPLOAD_FOLDER);
    const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, { method: "POST", body: upload });
    const result = await response.json().catch(() => ({})) as { secure_url?: string; public_id?: string; error?: { message?: string } };
    if (!response.ok || !result.secure_url || !result.public_id) {
      throw new AppError(result.error?.message ?? "Não foi possível enviar a imagem. Tente novamente.", 502);
    }

    let url: URL;
    try { url = new URL(result.secure_url); } catch { throw new AppError("O serviço retornou uma URL inválida.", 502); }
    if (url.protocol !== "https:" || url.hostname !== "res.cloudinary.com" || !url.pathname.startsWith(`/${cloudName}/image/upload/`)) {
      throw new AppError("O serviço retornou uma imagem inválida.", 502);
    }

    return NextResponse.json({ imageUrl: result.secure_url, imagePath: result.public_id });
  }, context);
}
