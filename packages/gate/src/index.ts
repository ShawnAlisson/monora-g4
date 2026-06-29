import {
  ChangeSchema,
  type AppModel,
  type Change,
} from "@monora/core";
import { z } from "zod";
import { applyChanges } from "./apply.js";
import { finalizeChanges, normalizeModel } from "./normalize.js";

export { applyChanges } from "./apply.js";
export { navbarSyncChanges, finalizeChanges, normalizeModel } from "./normalize.js";

export type GateResult =
  | { ok: true; changes: Change[]; model: AppModel }
  | { ok: false; errors: string[] };

export function validateChanges(
  changes: unknown,
): { ok: true; changes: Change[] } | { ok: false; errors: string[] } {
  const parsed = z.array(ChangeSchema).safeParse(changes);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
    };
  }
  return { ok: true, changes: parsed.data };
}

export function gateApply(model: AppModel, changes: unknown, prompt = ""): GateResult {
  const validated = validateChanges(changes);
  if (!validated.ok) return validated;

  const finalized = finalizeChanges(model, validated.changes, prompt);
  const nextModel = normalizeModel(applyChanges(model, finalized), finalized);
  if (finalized.length > 0 && JSON.stringify(nextModel) === JSON.stringify(model)) {
    return {
      ok: false,
      errors: ["Changes had no effect — verify nodeIds, pageIds, and parent references"],
    };
  }
  return { ok: true, changes: finalized, model: nextModel };
}
