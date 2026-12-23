/** Chat media helpers shared by the DM and group composers (Amigos/Grupos).
 *  Uploads go straight to Cloudinary from the client (browser → CDN) using a
 *  short-lived signature issued by /api/media/sign — the unsigned upload
 *  preset was removed because anyone could extract it and write arbitrary
 *  content to the production Cloudinary account. */

export const MAX_MEDIA_BYTES = 20 * 1024 * 1024;
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;

export function validateImageFile(file: File): void {
  if (!IMAGE_TYPES.includes(file.type as (typeof IMAGE_TYPES)[number])) {
    throw new Error("Apenas imagens JPG, PNG, WEBP ou GIF são permitidas.");
  }
  validateMediaSize(file);
}

export function validateMediaSize(file: File): void {
  if (file.size > MAX_MEDIA_BYTES) throw new Error("Arquivos devem ter no máximo 20 MB.");
}

interface UploadSignature {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  allowedFormats: string;
  resourceType: "image" | "video";
}

async function requestUploadSignature(resourceType: "image" | "video"): Promise<UploadSignature> {
  const { auth } = await import("@/lib/firebase");
  if (!auth?.currentUser) throw new Error("Faça login para enviar arquivos.");
  const token = await auth.currentUser.getIdToken();

  const response = await fetch("/api/media/sign", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ resourceType }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || "Não foi possível autorizar o upload.");
  }
  return (await response.json()) as UploadSignature;
}

/** Upload a media file to Cloudinary and return its secure URL. */
export async function uploadToCloudinary(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<{ secureUrl: string; durationSeconds: number | undefined }> {
  // Imagens usam o endpoint de imagem; documentos usam o de vídeo/raw.
  const isImage = file.type.startsWith("image/");
  const resourceType = isImage ? "image" : "video";
  const sign = await requestUploadSignature(resourceType);

  const formData = new FormData();
  formData.append("file", file);
  formData.append("api_key", sign.apiKey);
  formData.append("timestamp", String(sign.timestamp));
  formData.append("signature", sign.signature);
  formData.append("folder", sign.folder);
  formData.append("allowed_formats", sign.allowedFormats);

  const endpoint = `https://api.cloudinary.com/v1_1/${sign.cloudName}/${resourceType}/upload`;

  const data = await new Promise<Record<string, unknown>>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", endpoint);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try { resolve(JSON.parse(xhr.responseText) as Record<string, unknown>); } catch { reject(new Error("Resposta de upload inválida.")); }
      } else {
        const cloudinaryError = (() => {
          try { return (JSON.parse(xhr.responseText) as { error?: { message?: string } }).error?.message; } catch { return undefined; }
        })();
        reject(new Error(cloudinaryError || "Falha no upload."));
      }
    };
    xhr.onerror = () => reject(new Error("Falha no upload."));
    xhr.send(formData);
  });
  const duration = Number(data.duration);
  return {
    secureUrl: data.secure_url as string,
    durationSeconds: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : undefined,
  };
}
