import { Hono } from "hono";
import {
  SettingsKeysSchema,
  TestConnectionRequestSchema,
  type SettingsStatus,
} from "@monora/core";
import { testCerebrasConnection } from "../llm/cerebras.js";
import {
  getCerebrasKey,
  getCerebrasKeySource,
  hasUserCerebrasKey,
  saveKeys,
} from "../store/settings.js";

export const settingsRoutes = new Hono();

function getSettingsStatus(): SettingsStatus {
  const source = getCerebrasKeySource();
  return {
    cerebras: {
      configured: source !== "none",
      source,
      hasUserOverride: hasUserCerebrasKey(),
    },
  };
}

settingsRoutes.get("/", (c) => c.json(getSettingsStatus()));

settingsRoutes.put("/keys", async (c) => {
  const body = SettingsKeysSchema.parse(await c.req.json());
  saveKeys(body);
  return c.json({ saved: true, ...getSettingsStatus() });
});

settingsRoutes.post("/test/cerebras", async (c) => {
  const body = TestConnectionRequestSchema.parse(await c.req.json().catch(() => ({})));
  const apiKey = body.apiKey?.trim() || getCerebrasKey();
  if (!apiKey) {
    return c.json(
      {
        ok: false,
        error:
          "No Cerebras API key — add CEREBRAS_API_KEY on the server or save your own key in settings",
      },
      400,
    );
  }
  const result = await testCerebrasConnection(apiKey);
  return c.json(result, result.ok ? 200 : 502);
});
