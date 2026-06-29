import type { PipelineEvent } from "@monora/core";

const projectClients = new Map<string, Set<ReadableStreamDefaultController>>();

export function subscribeProject(projectId: string, controller: ReadableStreamDefaultController) {
  let clients = projectClients.get(projectId);
  if (!clients) {
    clients = new Set();
    projectClients.set(projectId, clients);
  }
  clients.add(controller);
}

export function unsubscribeProject(projectId: string, controller: ReadableStreamDefaultController) {
  const clients = projectClients.get(projectId);
  if (!clients) return;
  clients.delete(controller);
  if (clients.size === 0) projectClients.delete(projectId);
}

export function emitProjectEvent(projectId: string, event: PipelineEvent) {
  const clients = projectClients.get(projectId);
  if (!clients?.size) return;
  const payload = `data: ${JSON.stringify(event)}\n\n`;
  for (const client of clients) {
    try {
      client.enqueue(new TextEncoder().encode(payload));
    } catch {
      clients.delete(client);
    }
  }
}
