import type { ChatMessage } from "./cerebras.js";

export type LlmProviderId = "cerebras" | "modal";

export type LlmProviderConfig = {
  id: LlmProviderId;
  baseUrl: string;
  model: string;
  apiKey: string;
  extraHeaders?: Record<string, string>;
};

type CompletionResponse = {
  choices?: { message?: { content?: string } }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  time_info?: Record<string, unknown>;
  error?: { message?: string };
};

export type LlmCompletionResult = {
  raw: string;
  latencyMs: number;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  timeInfo?: Record<string, unknown>;
};

async function readResponsePayload(res: Response): Promise<{ text: string; json: CompletionResponse | null }> {
  const text = await res.text();
  if (!text.trim()) {
    return { text: "", json: null };
  }
  try {
    return { text, json: JSON.parse(text) as CompletionResponse };
  } catch {
    return { text, json: null };
  }
}

function modalUnavailableMessage(status: number): string {
  if (status === 503) {
    return "Modal endpoint unavailable (HTTP 503) — deployment may be stopped, scaling up, or the URL is wrong. Check Modal dashboard and wake the endpoint.";
  }
  if (status === 502 || status === 504) {
    return `Modal endpoint not ready (HTTP ${status}) — try again in a few seconds (cold start).`;
  }
  return `Modal request failed (HTTP ${status}) with empty response body`;
}

async function fetchCompletion(
  url: string,
  init: RequestInit,
  providerId: LlmProviderId,
): Promise<Response> {
  const retryable = providerId === "modal" ? new Set([502, 503, 504]) : new Set<number>();
  const attempts = providerId === "modal" ? 4 : 1;

  let lastRes: Response | null = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const res = await fetch(url, init);
    lastRes = res;
    if (!retryable.has(res.status) || attempt === attempts) return res;
    const delayMs = attempt * 2000;
    console.warn(`[llm:modal] HTTP ${res.status} — retry ${attempt}/${attempts - 1} in ${delayMs}ms`);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  return lastRes!;
}

export async function llmCompletion(options: {
  provider: LlmProviderConfig;
  messages: ChatMessage[];
  maxTokens?: number;
  jsonSchema?: { name: string; schema: Record<string, unknown>; strict?: boolean };
  label?: string;
}): Promise<LlmCompletionResult> {
  const started = performance.now();
  const label = options.label ?? "completion";

  const body: Record<string, unknown> = {
    model: options.provider.model,
    messages: options.messages,
    max_tokens: options.maxTokens ?? 4096,
  };

  if (options.provider.id === "cerebras") {
    body.reasoning_effort = "none";
  }

  if (options.jsonSchema) {
    if (options.provider.id === "modal") {
      // vLLM on Modal supports json_object, not Cerebras-style strict json_schema
      body.response_format = { type: "json_object" };
    } else {
      body.response_format = {
        type: "json_schema",
        json_schema: {
          name: options.jsonSchema.name,
          strict: options.jsonSchema.strict ?? true,
          schema: options.jsonSchema.schema,
        },
      };
    }
  }

  console.log(`[llm:${options.provider.id}] → ${label} (${options.provider.model})`);

  const init: RequestInit = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${options.provider.apiKey}`,
      ...options.provider.extraHeaders,
    },
    body: JSON.stringify(body),
  };

  const res = await fetchCompletion(`${options.provider.baseUrl}/chat/completions`, init, options.provider.id);

  const latencyMs = Math.round(performance.now() - started);
  const { text, json: response } = await readResponsePayload(res);

  if (!res.ok) {
    let msg = response?.error?.message ?? text.trim();
    if (!msg) {
      msg =
        options.provider.id === "modal"
          ? modalUnavailableMessage(res.status)
          : `HTTP ${res.status} with empty response body`;
    }
    if (res.status === 401 && options.provider.id === "modal") {
      msg +=
        " — check MODAL_TOKEN_ID (wk-...) and MODAL_TOKEN_SECRET (ws-... Proxy Token, not as- API secret)";
    }
    console.error(`[llm:${options.provider.id}] ✗ ${label} (${latencyMs}ms)`, msg);
    throw new Error(msg);
  }

  if (!response) {
    const msg =
      options.provider.id === "modal"
        ? `Modal returned non-JSON response: ${text.slice(0, 200) || "(empty)"}`
        : `Invalid JSON response: ${text.slice(0, 200) || "(empty)"}`;
    throw new Error(msg);
  }

  const raw = response.choices?.[0]?.message?.content?.trim() ?? "";
  if (!raw) {
    throw new Error(
      options.provider.id === "modal"
        ? "Modal returned an empty completion — check MODAL_MODEL matches a model your endpoint serves"
        : "LLM returned an empty completion",
    );
  }

  console.log(
    `[llm:${options.provider.id}] ✓ ${label} ${latencyMs}ms · tokens ${response.usage?.total_tokens ?? "?"}`,
  );

  return {
    raw,
    latencyMs,
    usage: {
      promptTokens: response.usage?.prompt_tokens ?? 0,
      completionTokens: response.usage?.completion_tokens ?? 0,
      totalTokens: response.usage?.total_tokens ?? 0,
    },
    timeInfo: response.time_info,
  };
}

export async function llmJsonCompletion<T>(options: {
  provider: LlmProviderConfig;
  messages: ChatMessage[];
  schema: { name: string; schema: Record<string, unknown>; strict?: boolean };
  maxTokens?: number;
  label?: string;
}): Promise<LlmCompletionResult & { data: T }> {
  const result = await llmCompletion({ ...options, jsonSchema: options.schema });
  try {
    return { ...result, data: JSON.parse(result.raw) as T };
  } catch (err) {
    const preview = result.raw ? result.raw.slice(0, 200) : "(empty)";
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid JSON from ${options.provider.id}: ${preview} (${detail})`);
  }
}
