import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

export type CommandResult = {
  code: number | null;
  stdout: string;
  stderr: string;
};

export function runCommand(cwd: string, command: string, args: string[]): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

const installLocks = new Map<string, Promise<void>>();

export async function installDeps(outputDir: string): Promise<void> {
  if (existsSync(join(outputDir, "node_modules", "next"))) return;

  let pending = installLocks.get(outputDir);
  if (pending) {
    await pending;
    if (existsSync(join(outputDir, "node_modules", "next"))) return;
  }

  console.log(`[preview] installing deps in ${outputDir}`);
  pending = (async () => {
    const result = await runCommand(outputDir, "npm", [
      "install",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--prefer-offline",
    ]);
    if (result.code !== 0) {
      throw new Error(result.stderr.trim() || `npm install failed (exit ${result.code})`);
    }
  })().finally(() => {
    installLocks.delete(outputDir);
  });
  installLocks.set(outputDir, pending);
  await pending;
}

export async function runNextBuild(outputDir: string): Promise<{ ok: true } | { ok: false; log: string }> {
  console.log(`[build] running next build in ${outputDir}`);
  const npx = process.platform === "win32" ? "npx.cmd" : "npx";
  const result = await runCommand(outputDir, npx, ["next", "build"]);
  const log = `${result.stdout}\n${result.stderr}`.trim();

  if (result.code === 0) {
    console.log(`[build] succeeded`);
    return { ok: true };
  }

  console.warn(`[build] failed (exit ${result.code})`);
  return { ok: false, log: log.slice(-8000) };
}
