import { Hono } from "hono";
import { z } from "zod";
import { getBenchmarkConfig, getBenchmarkSession, runBenchmark } from "../benchmark/runner.js";
import { modalSetupHint, providerStatus } from "../llm/providers.js";

export const benchmarkRoutes = new Hono();

benchmarkRoutes.get("/config", (c) => {
  return c.json({
    ...getBenchmarkConfig(),
    providers: providerStatus(),
    modalSetupHint: modalSetupHint(),
  });
});

benchmarkRoutes.get("/session/:id", (c) => {
  const session = getBenchmarkSession(c.req.param("id"));
  if (!session) return c.json({ error: "Session not found" }, 404);
  return c.json({
    sessionId: session.id,
    lastCreate: session.lastCreate,
    lastEdit: session.lastEdit,
  });
});

const RunSchema = z.object({
  phase: z.enum(["create", "edit"]),
  sessionId: z.string().uuid().optional(),
});

benchmarkRoutes.post("/run", async (c) => {
  const body = RunSchema.parse(await c.req.json());

  try {
    const result = await runBenchmark(body.phase, body.sessionId);
    return c.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: message }, 502);
  }
});
