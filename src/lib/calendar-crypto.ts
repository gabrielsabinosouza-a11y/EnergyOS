import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

/**
 * AES-256-GCM para tokens OAuth do Google Calendar.
 * Chave: GOOGLE_TOKEN_ENC_KEY (64 hex characters or base64 for 32 bytes).
 * Formato: base64(iv[12] | tag[16] | ciphertext).
 */

function key(): Buffer {
  const raw = process.env.GOOGLE_TOKEN_ENC_KEY;
  if (!raw) throw new Error("GOOGLE_TOKEN_ENC_KEY não configurada");
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, "hex");
  const decoded = Buffer.from(raw, "base64");
  if (decoded.length === 32 && decoded.toString("base64") === raw) return decoded;
  throw new Error("Google Calendar encryption key must be 64 hexadecimal characters or base64 for 32 bytes.");
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString("base64");
}

export function decryptSecret(payload: string): string {
  const buf = Buffer.from(payload, "base64");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const data = buf.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}
