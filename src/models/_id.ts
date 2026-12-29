/**
 * Pure UUID v4 and timestamp helpers for `src/models/`.
 * Zero runtime dependencies on Legend-State, MMKV, or Supabase.
 */

export const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function generateUuidV4(): string {
  const globalCrypto = globalThis.crypto as
    | { randomUUID?: () => string }
    | undefined;
  if (typeof globalCrypto?.randomUUID === "function") {
    return globalCrypto.randomUUID();
  }

  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const rand = Math.floor(Math.random() * 16);
    const nibble = char === "x" ? rand : (rand & 0x3) | 0x8;
    return nibble.toString(16);
  });
}

export function nowIsoString(): string {
  return new Date().toISOString();
}
