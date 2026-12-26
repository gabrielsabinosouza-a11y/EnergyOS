import { createHash } from "node:crypto";
import { normalizeSettingsTime } from "@/lib/settings-time";
import { AppError } from "../errors";

export class ValidationError extends AppError {
  constructor(message: string) {
    super(message, 400);
    this.name = "ValidationError";
    Object.setPrototypeOf(this, ValidationError.prototype);
  }
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidDateString(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parseDate(value: unknown, field: string, fallback?: string): string {
  if (value === undefined || value === null || value === "") {
    if (fallback !== undefined) return fallback;
    throw new ValidationError(`${field} é obrigatório.`);
  }
  if (!isValidDateString(value)) throw new ValidationError(`${field} deve ser uma data YYYY-MM-DD válida.`);
  return value;
}

export function parseOptionalDate(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (!isValidDateString(value)) throw new ValidationError(`${field} deve ser uma data YYYY-MM-DD válida.`);
  return value;
}

export function parseOptionalTime(value: unknown, field: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new ValidationError(`${field} deve estar no formato HH:mm.`);
  const normalized = normalizeSettingsTime(value);
  if (!normalized || !TIME_PATTERN.test(normalized)) throw new ValidationError(`${field} deve estar no formato HH:mm.`);
  return normalized;
}

export function parseProfileId(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 128) {
    throw new ValidationError("Identificador de perfil inválido.");
  }
  if (UUID_PATTERN.test(value)) return value;

  const hash = createHash("sha256").update(`energyos:${value}`).digest("hex");
  const variant = ((parseInt(hash.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, "0");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-${variant}${hash.slice(18, 20)}-${hash.slice(20, 32)}`;
}

export function parseTitle(value: unknown, field = "Título"): string {
  if (typeof value !== "string") throw new ValidationError(`${field} é obrigatório.`);
  const trimmed = value.trim();
  if (!trimmed) throw new ValidationError(`${field} é obrigatório.`);
  if (trimmed.length > 200) throw new ValidationError(`${field} deve ter no máximo 200 caracteres.`);
  return trimmed;
}

/**
 * Mensagens de chat: limite maior que títulos (2000 caracteres), validado em
 * um único lugar. A coluna direct_messages.body é text, portanto o limite é
 * apenas de política, não do banco.
 */
export function parseMessage(value: unknown, field = "Mensagem"): string {
  if (typeof value !== "string") throw new ValidationError(`${field} é obrigatória.`);
  const trimmed = value.trim();
  if (!trimmed) throw new ValidationError(`${field} é obrigatória.`);
  if (trimmed.length > 2000) throw new ValidationError(`${field} deve ter no máximo 2000 caracteres.`);
  return trimmed;
}

export const BIO_MAX_LENGTH = 100;
export const USERNAME_MAX_LENGTH = 20;
const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

/**
 * Normaliza e valida o username público: minúsculas, 3–20 caracteres
 * (letras, números ou _). Aceita um "@" inicial por conveniência.
 */
export function parseUsername(value: unknown): string {
  if (typeof value !== "string") throw new ValidationError("Username inválido.");
  const normalized = value.trim().replace(/^@+/, "").toLowerCase();
  if (!USERNAME_PATTERN.test(normalized)) {
    throw new ValidationError("Username deve ter 3–20 caracteres (letras, números ou _).");
  }
  return normalized;
}

/**
 * Valida e normaliza a bio do perfil: texto simples, sem HTML/controles.
 * Retorna null quando vazia (limpar a bio), ou o texto já trimado.
 */
export function parseBio(value: unknown): string | null {
  if (typeof value !== "string") throw new ValidationError("Bio inválida.");
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > BIO_MAX_LENGTH) {
    throw new ValidationError(`Bio não pode exceder ${BIO_MAX_LENGTH} caracteres.`);
  }
  // Plain text: rejeita tags/ângulos e caracteres de controle (mantém \n e \t).
  if (/[<>]/.test(trimmed) || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(trimmed)) {
    throw new ValidationError("Bio deve conter apenas texto simples.");
  }
  return trimmed;
}

export function parseEnum<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    throw new ValidationError(`${field} inválido. Valores aceitos: ${allowed.join(", ")}.`);
  }
  return value as T;
}

export function parseNumber(
  value: unknown,
  field: string,
  options: { min?: number; max?: number; integer?: boolean; fallback?: number } = {},
): number {
  const { min, max, integer, fallback } = options;
  if (value === undefined || value === null || value === "") {
    if (fallback !== undefined) return fallback;
    throw new ValidationError(`${field} é obrigatório.`);
  }
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) throw new ValidationError(`${field} deve ser um número.`);
  if (integer && !Number.isInteger(parsed)) throw new ValidationError(`${field} deve ser um número inteiro.`);
  if (min !== undefined && parsed < min) throw new ValidationError(`${field} deve ser maior ou igual a ${min}.`);
  if (max !== undefined && parsed > max) throw new ValidationError(`${field} deve ser menor ou igual a ${max}.`);
  return parsed;
}

export function parseBoolean(value: unknown, field: string, fallback?: boolean): boolean {
  if (value === undefined || value === null) {
    if (fallback !== undefined) return fallback;
    throw new ValidationError(`${field} é obrigatório.`);
  }
  if (typeof value !== "boolean") throw new ValidationError(`${field} deve ser verdadeiro ou falso.`);
  return value;
}

export function assertObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ValidationError("Corpo da requisição inválido.");
  }
  return value as Record<string, unknown>;
}
