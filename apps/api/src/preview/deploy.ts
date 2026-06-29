import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getGeneratedDir } from "@monora/codegen";
import { getModelAtStep, getProject } from "../store/db.js";

const ROOT_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../..");

export type DeployResult = {
  ok: boolean;
  outputDir: string;
  instructions: string[];
  vercelJson?: Record<string, unknown>;
};

export function prepareDeploy(projectId: string, step?: number): DeployResult {
  if (!getProject(projectId)) {
    throw new Error("Project not found");
  }

  const model = getModelAtStep(projectId, step);
  if (!model) throw new Error("Model not found");

  const outputDir = getGeneratedDir(ROOT_DIR, projectId);
  if (!existsSync(outputDir)) {
    throw new Error("Generated app not found — open preview first to generate the Next.js app");
  }

  const vercelJson = {
    buildCommand: "npm run build",
    devCommand: "npm run dev",
    installCommand: "npm install",
    framework: "nextjs",
  };

  return {
    ok: true,
    outputDir,
    vercelJson,
    instructions: [
      `Generated Next.js app is at: ${outputDir}`,
      "To deploy to Vercel:",
      `  cd ${outputDir}`,
      "  npm install",
      "  npm run build",
      "  npx vercel deploy --prod",
      "Or connect the folder as a Vercel project in the dashboard.",
    ],
  };
}
