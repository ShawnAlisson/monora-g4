import { z } from "zod";

export const SettingsKeysSchema = z.object({
  cerebrasApiKey: z.string().optional(),
});

export type SettingsKeysInput = z.infer<typeof SettingsKeysSchema>;

export const TestConnectionRequestSchema = z.object({
  apiKey: z.string().min(1).optional(),
});

export type ProviderId = "cerebras";

export type ConnectionTestResult = {
  ok: boolean;
  provider: ProviderId;
  model: string;
  latencyMs: number;
  message: string;
  reply?: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  timeInfo?: Record<string, unknown>;
  error?: string;
};

export type CerebrasKeySource = "user" | "env" | "none";

export type SettingsStatus = {
  cerebras: {
    configured: boolean;
    /** Active key source: user override in settings, server env, or none. */
    source: CerebrasKeySource;
    /** Whether the user has saved a personal override (even if empty string cleared). */
    hasUserOverride: boolean;
  };
};

export const CEREBRAS_MODEL = "gemma-4-31b";
export const CEREBRAS_BASE_URL = "https://api.cerebras.ai/v1";
/** Hackathon elevated MCL is 32K — leave headroom for JSON overhead. */
export const CEREBRAS_MAX_OUTPUT_TOKENS = 24_576;
export const CEREBRAS_DEFAULT_OUTPUT_TOKENS = 4096;

export * from "./model.js";
export * from "./changes.js";
export * from "./agents.js";
export * from "./timeline.js";
export * from "./benchmark.js";
