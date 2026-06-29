import { z } from "zod";
import { AgentRoleSchema } from "./agents.js";
import { AppModelSchema } from "./model.js";

export const ReceiptSchema = z.object({
  id: z.number().optional(),
  stepId: z.number(),
  projectId: z.string(),
  role: AgentRoleSchema,
  accepted: z.boolean(),
  code: z.string(),
  message: z.string(),
  latencyMs: z.number().optional(),
  usage: z
    .object({
      promptTokens: z.number().optional(),
      completionTokens: z.number().optional(),
      totalTokens: z.number().optional(),
    })
    .optional(),
  timeInfo: z.record(z.unknown()).optional(),
  createdAt: z.string(),
});
export type Receipt = z.infer<typeof ReceiptSchema>;

export const TimelineStepSchema = z.object({
  id: z.number(),
  projectId: z.string(),
  label: z.string(),
  prompt: z.string().nullable(),
  createdAt: z.string(),
  receipts: z.array(ReceiptSchema).optional(),
});
export type TimelineStep = z.infer<typeof TimelineStepSchema>;

export const ProjectSchema = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  headStep: z.number().optional(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const GenerateRequestSchema = z.object({
  prompt: z.string().min(1),
  imageBase64: z.string().optional(),
  /** Fork from this step id (scrubbed timeline). Omit to extend current head. */
  fromStep: z.number().int().positive().optional(),
});
export type GenerateRequest = z.infer<typeof GenerateRequestSchema>;

export const EditRequestSchema = z.object({
  changes: z.array(z.unknown()).optional(),
  fromStep: z.number().int().positive().optional(),
  /** Reorder nodeId before/onto targetNodeId (same parent). */
  reorder: z
    .object({
      nodeId: z.string(),
      targetNodeId: z.string().optional(),
      direction: z.enum(["up", "down"]).optional(),
    })
    .optional(),
});
export type EditRequest = z.infer<typeof EditRequestSchema>;

export type PipelineEvent =
  | { type: "agent:start"; role: string; stepId?: number }
  | { type: "agent:done"; role: string; latencyMs: number; reused?: boolean }
  | {
      type: "build:verify";
      status: "building" | "failed" | "fixing" | "passed";
      attempt: number;
      message?: string;
    }
  | { type: "step:created"; stepId: number; label: string; headStep: number }
  | { type: "preview:status"; status: "starting" | "ready" | "failed"; stepId?: number; message?: string }
  | { type: "error"; message: string };
