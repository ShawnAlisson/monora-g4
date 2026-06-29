import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createAdaptorServer } from "@hono/node-server";
import { config as loadEnv } from "dotenv";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { benchmarkRoutes } from "./routes/benchmark.js";
import { projectRoutes } from "./routes/projects.js";
import { settingsRoutes } from "./routes/settings.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, "../../..");
loadEnv({ path: join(rootDir, ".env.local"), quiet: true });
loadEnv({ path: join(rootDir, ".env"), quiet: true });

const app = new Hono();

app.use(
  "/api/*",
  cors({
    origin: (origin) => {
      if (!origin) return origin;
      try {
        const { hostname } = new URL(origin);
        if (hostname === "localhost" || hostname === "127.0.0.1") return origin;
      } catch {
        // ignore invalid origins
      }
      return null;
    },
    allowMethods: ["GET", "POST", "PUT", "OPTIONS"],
  }),
);

app.get("/api/health", (c) => c.json({ ok: true, service: "monora-api" }));

app.route("/api/settings", settingsRoutes);
app.route("/api/benchmark", benchmarkRoutes);
app.route("/api/projects", projectRoutes);

const port = Number(process.env.PORT ?? 8787);

const server = createAdaptorServer({ fetch: app.fetch, port });

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    console.error(
      `Monora API could not bind to port ${port} (already in use). ` +
        `Stop the other process or run: node scripts/free-dev-ports.mjs`,
    );
    process.exit(1);
  }
  throw err;
});

server.listen(port, () => {
  console.log(`Monora API http://localhost:${port}`);
});
