import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import {
  ChangeSchema,
  EditRequestSchema,
  GenerateRequestSchema,
} from "@monora/core";
import { gateApply } from "@monora/gate";
import { runPipeline } from "../agents/pipeline.js";
import { buildMoveChange, buildReorderChange } from "../agents/reorder.js";
import { emitProjectEvent, subscribeProject, unsubscribeProject } from "../events.js";
import {
  ensurePreview,
  invalidatePreviewCache,
  materializeProjectSources,
  materializeStepSnapshot,
  prewarmPreview,
  prewarmStepSnapshots,
} from "../preview/manager.js";
import { getStepSnapshotDir } from "../preview/stepSnapshots.js";
import { verifyAndFixModelBuild } from "../preview/verifyBuild.js";
import { listGeneratedFiles, readGeneratedFile } from "../preview/listFiles.js";
import { prepareDeploy } from "../preview/deploy.js";
import {
  createProject,
  deleteProject,
  getFlightRecorder,
  getHeadStep,
  getModelAtStep,
  getProject,
  getTimeline,
  insertStep,
  listBranches,
  listProjects,
  renameProject,
  switchBranch,
} from "../store/db.js";
import { getCerebrasKey } from "../store/settings.js";

export const projectRoutes = new Hono();

projectRoutes.post("/", async (c) => {
  const body = z.object({ name: z.string().min(1).optional() }).parse(await c.req.json().catch(() => ({})));
  const project = createProject(body.name ?? "New Project");
  return c.json(project, 201);
});

projectRoutes.get("/", (c) => c.json({ projects: listProjects() }));

projectRoutes.get("/:id", (c) => {
  const project = getProject(c.req.param("id"));
  if (!project) return c.json({ error: "Project not found" }, 404);
  return c.json(project);
});

projectRoutes.patch("/:id", async (c) => {
  const id = c.req.param("id");
  const body = z.object({ name: z.string().min(1) }).parse(await c.req.json());
  const project = renameProject(id, body.name);
  if (!project) return c.json({ error: "Project not found" }, 404);
  return c.json(project);
});

projectRoutes.delete("/:id", (c) => {
  const id = c.req.param("id");
  if (!deleteProject(id)) return c.json({ error: "Project not found" }, 404);
  return c.json({ ok: true });
});

projectRoutes.get("/:id/model", (c) => {
  const projectId = c.req.param("id");
  const stepParam = c.req.query("step");
  const step = stepParam ? Number(stepParam) : undefined;
  const model = getModelAtStep(projectId, step);
  if (!model) return c.json({ error: "Model not found" }, 404);
  return c.json({ step: step ?? getHeadStep(projectId), model });
});

projectRoutes.get("/:id/files", async (c) => {
  const projectId = c.req.param("id");
  const stepParam = c.req.query("step");
  const step = stepParam ? Number(stepParam) : getHeadStep(projectId);
  const model = getModelAtStep(projectId, step);
  if (!model) return c.json({ error: "Model not found" }, 404);

  const outputDir = await materializeProjectSources(projectId, model, step);
  return c.json({ step, files: listGeneratedFiles(outputDir) });
});

projectRoutes.get("/:id/files/content", async (c) => {
  const projectId = c.req.param("id");
  const filePath = c.req.query("path");
  if (!filePath) return c.json({ error: "path query required" }, 400);

  const stepParam = c.req.query("step");
  const step = stepParam ? Number(stepParam) : getHeadStep(projectId);
  const model = getModelAtStep(projectId, step);
  if (!model) return c.json({ error: "Model not found" }, 404);

  await materializeProjectSources(projectId, model, step);
  const outputDir = getStepSnapshotDir(projectId, step);
  const content = readGeneratedFile(outputDir, filePath);
  if (content == null) return c.json({ error: "File not found" }, 404);
  return c.json({ path: filePath, content });
});

projectRoutes.get("/:id/timeline", (c) => {
  const projectId = c.req.param("id");
  if (!getProject(projectId)) return c.json({ error: "Project not found" }, 404);
  return c.json({ timeline: getTimeline(projectId), headStep: getHeadStep(projectId) });
});

projectRoutes.get("/:id/branches", (c) => {
  const projectId = c.req.param("id");
  if (!getProject(projectId)) return c.json({ error: "Project not found" }, 404);
  return c.json({ branches: listBranches(projectId), headStep: getHeadStep(projectId) });
});

projectRoutes.post("/:id/branches/:headStepId/activate", (c) => {
  const projectId = c.req.param("id");
  const headStepId = Number(c.req.param("headStepId"));
  if (!getProject(projectId)) return c.json({ error: "Project not found" }, 404);
  if (!Number.isFinite(headStepId)) return c.json({ error: "Invalid branch" }, 400);
  if (!switchBranch(projectId, headStepId)) return c.json({ error: "Branch not found" }, 404);
  return c.json({ headStep: headStepId, timeline: getTimeline(projectId) });
});

projectRoutes.get("/:id/preview-info", async (c) => {
  const projectId = c.req.param("id");
  const stepParam = c.req.query("step");
  const step = stepParam ? Number(stepParam) : getHeadStep(projectId);
  const model = getModelAtStep(projectId, step);
  if (!model) return c.json({ error: "Model not found" }, 404);

  const info = await ensurePreview(projectId, model, step);
  return c.json(info);
});

/** Redirect to the Next.js dev server for this step. */
projectRoutes.get("/:id/preview", async (c) => {
  const projectId = c.req.param("id");
  const stepParam = c.req.query("step");
  const step = stepParam ? Number(stepParam) : getHeadStep(projectId);
  const pagePath = c.req.query("page") ?? "/";
  const model = getModelAtStep(projectId, step);
  if (!model) return c.text("Not found", 404);

  const info = await ensurePreview(projectId, model, step);
  if (info.error && !info.ready) {
    return c.text(`Preview error: ${info.error}`, 502);
  }
  const path = pagePath !== "/" ? pagePath : "";
  return c.redirect(`${info.url}${path}`, 302);
});

projectRoutes.post("/:id/preview/prewarm", async (c) => {
  const projectId = c.req.param("id");
  if (!getProject(projectId)) return c.json({ error: "Project not found" }, 404);

  const stepsParam = c.req.query("steps");
  const stepIds = stepsParam
    ? stepsParam.split(",").map((s) => Number(s.trim())).filter((n) => Number.isFinite(n))
    : [getHeadStep(projectId)];

  const batch = stepIds
    .map((stepId) => {
      const model = getModelAtStep(projectId, stepId);
      return model ? { stepId, model } : null;
    })
    .filter(Boolean) as Array<{ stepId: number; model: NonNullable<ReturnType<typeof getModelAtStep>> }>;

  prewarmStepSnapshots(projectId, batch);
  return c.json({ ok: true, steps: batch.map((b) => b.stepId) });
});

projectRoutes.post("/:id/deploy", async (c) => {
  const projectId = c.req.param("id");
  if (!getProject(projectId)) return c.json({ error: "Project not found" }, 404);

  const apiKey = getCerebrasKey();
  if (!apiKey) return c.json({ error: "Cerebras API key required to build for deploy" }, 400);

  const stepParam = c.req.query("step");
  const step = stepParam ? Number(stepParam) : undefined;
  const model = getModelAtStep(projectId, step);
  if (!model) return c.json({ error: "Model not found" }, 404);

  const stepId = step ?? getHeadStep(projectId);

  try {
    await verifyAndFixModelBuild({ projectId, model, apiKey });
    const result = prepareDeploy(projectId, stepId);
    return c.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: message }, 502);
  }
});

projectRoutes.get("/:id/flight-recorder", (c) => {
  const projectId = c.req.param("id");
  const stepParam = c.req.query("step");
  const step = stepParam ? Number(stepParam) : undefined;
  if (!getProject(projectId)) return c.json({ error: "Project not found" }, 404);
  return c.json(getFlightRecorder(projectId, step));
});

projectRoutes.get("/:id/events", (c) => {
  const projectId = c.req.param("id");
  if (!getProject(projectId)) return c.json({ error: "Project not found" }, 404);

  return streamSSE(c, async (stream) => {
    const encoder = new TextEncoder();
    const controller = {
      enqueue(chunk: Uint8Array) {
        const text = new TextDecoder().decode(chunk);
        const data = text.replace(/^data:\s*/, "").trim();
        void stream.writeSSE({ data });
      },
    } as ReadableStreamDefaultController;

    subscribeProject(projectId, controller);
    await stream.writeSSE({ event: "connected", data: JSON.stringify({ projectId }) });

    await new Promise<void>((resolve) => {
      c.req.raw.signal.addEventListener("abort", () => {
        unsubscribeProject(projectId, controller);
        resolve();
      });
    });

    void encoder;
  });
});

projectRoutes.post("/:id/generate", async (c) => {
  const projectId = c.req.param("id");
  if (!getProject(projectId)) return c.json({ error: "Project not found" }, 404);

  const apiKey = getCerebrasKey();
  if (!apiKey) {
    return c.json({ error: "Cerebras API key not configured" }, 400);
  }

  const body = GenerateRequestSchema.parse(await c.req.json());
  const imageChars = body.imageBase64?.length ?? 0;
  console.log(
    `[api] POST /projects/${projectId}/generate fromStep=${body.fromStep ?? "head"} image=${imageChars > 0 ? `${Math.round(imageChars / 1024)}KB` : "none"} — "${body.prompt.slice(0, 60)}…"`,
  );
  const onEvent = (event: Parameters<typeof emitProjectEvent>[1]) => emitProjectEvent(projectId, event);

  try {
    const result = await runPipeline({
      projectId,
      prompt: body.prompt,
      imageBase64: body.imageBase64,
      fromStep: body.fromStep,
      apiKey,
      onEvent,
    });
    const model = getModelAtStep(projectId, result.stepId);
    if (model) void prewarmPreview(projectId, model, result.stepId);
    return c.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    emitProjectEvent(projectId, { type: "error", message });
    return c.json({ error: message }, 502);
  }
});

projectRoutes.post("/:id/edit", async (c) => {
  const projectId = c.req.param("id");
  if (!getProject(projectId)) return c.json({ error: "Project not found" }, 404);

  const body = EditRequestSchema.parse(await c.req.json());
  const head = getHeadStep(projectId);
  const baseStep = body.fromStep ?? head;
  const current = getModelAtStep(projectId, baseStep);
  if (!current) return c.json({ error: "Model not found" }, 404);

  let changes = body.changes ? z.array(ChangeSchema).parse(body.changes) : [];

  if (body.reorder) {
    const { nodeId, targetNodeId, direction } = body.reorder;
    let reorderChange = null;
    if (targetNodeId) {
      reorderChange = buildReorderChange(current, nodeId, targetNodeId);
    } else if (direction) {
      reorderChange = buildMoveChange(current, nodeId, direction);
    }
    if (!reorderChange) {
      return c.json({ error: "Cannot reorder — nodes must share the same parent" }, 400);
    }
    changes = [reorderChange];
  }

  if (changes.length === 0) {
    return c.json({ error: "No changes provided" }, 400);
  }

  const gated = gateApply(current, changes);
  if (!gated.ok) return c.json({ error: "Gate rejected", details: gated.errors }, 400);

  const stepId = insertStep(projectId, "Manual edit", gated.model, null, baseStep);
  invalidatePreviewCache(projectId);
  await materializeStepSnapshot(projectId, gated.model, stepId);
  void prewarmPreview(projectId, gated.model, stepId);

  return c.json({
    stepId,
    model: gated.model,
    branchedFrom: body.fromStep && body.fromStep !== head ? body.fromStep : undefined,
  });
});
