import { execSync } from "node:child_process";

const PORTS = [8787, 5173];

function freePort(port) {
  let pids = "";
  try {
    pids = execSync(`lsof -ti :${port}`, { encoding: "utf8" }).trim();
  } catch {
    return;
  }
  if (!pids) return;

  for (const pid of pids.split("\n")) {
    const n = Number(pid);
    if (!Number.isFinite(n)) continue;
    try {
      process.kill(n, "SIGTERM");
      console.log(`[dev] freed port ${port} (pid ${n})`);
    } catch {
      // process may have already exited
    }
  }
}

for (const port of PORTS) {
  freePort(port);
}
