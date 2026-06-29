import { db } from "./db.js";

export const SETTING_CEREBRAS = "cerebras_api_key";

function getSetting(key: string): string | null {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

function setSetting(key: string, value: string): void {
  db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(key, value);
}

function deleteSetting(key: string): void {
  db.prepare("DELETE FROM settings WHERE key = ?").run(key);
}

export function hasUserCerebrasKey(): boolean {
  return getSetting(SETTING_CEREBRAS) !== null;
}

/** User override in settings takes priority over server env (production BYOK). */
export function getCerebrasKey(): string | null {
  const userKey = getSetting(SETTING_CEREBRAS);
  if (userKey) return userKey;
  return process.env.CEREBRAS_API_KEY?.trim() || null;
}

export function getCerebrasKeySource(): "user" | "env" | "none" {
  if (getSetting(SETTING_CEREBRAS)) return "user";
  if (process.env.CEREBRAS_API_KEY?.trim()) return "env";
  return "none";
}

export function saveKeys(input: { cerebrasApiKey?: string }): void {
  if (input.cerebrasApiKey !== undefined) {
    if (input.cerebrasApiKey.trim()) {
      setSetting(SETTING_CEREBRAS, input.cerebrasApiKey.trim());
    } else {
      deleteSetting(SETTING_CEREBRAS);
    }
  }
}
