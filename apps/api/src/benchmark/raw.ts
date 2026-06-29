import type { BenchmarkPhaseMetric } from "@monora/core";
import type { ChatMessage } from "../llm/cerebras.js";
import { llmCompletion, type LlmProviderConfig } from "../llm/completion.js";

const RAW_SYSTEM = `You are an expert web developer. Output ONE complete, self-contained HTML document with embedded CSS in a <style> tag.
Requirements:
- Modern, responsive, polished UI (Tailwind-like spacing and typography via CSS)
- No external CSS frameworks or CDN links except Google Fonts if needed
- Return ONLY raw HTML starting with <!DOCTYPE html>
- No markdown fences, no explanation text`;

export function extractHtml(raw: string): string {
  const fenced = raw.match(/```(?:html)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();

  const doctype = raw.match(/(<!DOCTYPE html[\s\S]*)/i);
  if (doctype?.[1]) return doctype[1].trim();

  const htmlTag = raw.match(/(<html[\s\S]*<\/html>)/i);
  if (htmlTag?.[1]) return htmlTag[1].trim();

  return raw.trim();
}

export async function benchmarkRawGenerate(
  provider: LlmProviderConfig,
  prompt: string,
  priorHtml?: string,
): Promise<{
  html: string;
  latencyMs: number;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
  phases: BenchmarkPhaseMetric[];
}> {
  const userContent = priorHtml
    ? `Previous HTML (apply the change request to this page):\n\n${priorHtml.slice(0, 14000)}\n\nChange request: ${prompt}`
    : prompt;

  const messages: ChatMessage[] = [
    { role: "system", content: RAW_SYSTEM },
    { role: "user", content: userContent },
  ];

  const result = await llmCompletion({
    provider,
    messages,
    maxTokens: 8192,
    label: priorHtml ? "benchmark-raw-edit" : "benchmark-raw-create",
  });

  return {
    html: extractHtml(result.raw),
    latencyMs: result.latencyMs,
    usage: result.usage,
    phases: [
      {
        name: priorHtml ? "raw-edit" : "raw-create",
        latencyMs: result.latencyMs,
        totalTokens: result.usage.totalTokens,
      },
    ],
  };
}
