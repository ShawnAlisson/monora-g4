import {
  CEREBRAS_BASE_URL,
  CEREBRAS_DEFAULT_OUTPUT_TOKENS,
  CEREBRAS_MODEL,
  type ConnectionTestResult,
} from "@monora/core";

const TEST_PROMPT = "Reply with exactly the word MONORA_OK and nothing else.";

export type ChatMessageContent =
  | string
  | Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }>;

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: ChatMessageContent;
};

type CerebrasCompletionResponse = {
  choices?: { message?: { content?: string }; finish_reason?: string }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  time_info?: Record<string, unknown>;
  error?: { message?: string };
};

export type CerebrasResult<T> = {
  data: T;
  latencyMs: number;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  timeInfo?: Record<string, unknown>;
  raw: string;
};

export async function testCerebrasConnection(apiKey: string): Promise<ConnectionTestResult> {
  const started = performance.now();

  try {
    const res = await fetch(`${CEREBRAS_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: CEREBRAS_MODEL,
        messages: [{ role: "user", content: TEST_PROMPT }],
        max_tokens: 32,
        reasoning_effort: "none",
      }),
    });

    const latencyMs = Math.round(performance.now() - started);
    const body = (await res.json()) as CerebrasCompletionResponse;

    if (!res.ok) {
      const errMsg =
        body.error?.message ?? `HTTP ${res.status}: ${JSON.stringify(body).slice(0, 200)}`;
      return {
        ok: false,
        provider: "cerebras",
        model: CEREBRAS_MODEL,
        latencyMs,
        message: "Connection failed",
        error: errMsg,
      };
    }

    const reply = body.choices?.[0]?.message?.content?.trim() ?? "";
    const ok = reply.includes("MONORA_OK");

    return {
      ok,
      provider: "cerebras",
      model: CEREBRAS_MODEL,
      latencyMs,
      message: ok ? "Cerebras + Gemma 4 31B connected" : "Got a response but unexpected content",
      reply: reply.slice(0, 200),
      usage: {
        promptTokens: body.usage?.prompt_tokens,
        completionTokens: body.usage?.completion_tokens,
        totalTokens: body.usage?.total_tokens,
      },
      timeInfo: body.time_info,
      error: ok ? undefined : `Expected MONORA_OK in reply, got: ${reply.slice(0, 80)}`,
    };
  } catch (err) {
    return {
      ok: false,
      provider: "cerebras",
      model: CEREBRAS_MODEL,
      latencyMs: Math.round(performance.now() - started),
      message: "Connection failed",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function cerebrasChat<T>(options: {
  apiKey: string;
  messages: ChatMessage[];
  schema?: { name: string; schema: Record<string, unknown>; strict?: boolean };
  maxTokens?: number;
  label?: string;
}): Promise<CerebrasResult<T>> {
  const started = performance.now();
  const label = options.label ?? options.schema?.name ?? "chat";

  const body: Record<string, unknown> = {
    model: CEREBRAS_MODEL,
    messages: options.messages,
    max_tokens: options.maxTokens ?? CEREBRAS_DEFAULT_OUTPUT_TOKENS,
    reasoning_effort: "none",
  };

  if (options.schema) {
    body.response_format = {
      type: "json_schema",
      json_schema: {
        name: options.schema.name,
        strict: options.schema.strict ?? true,
        schema: options.schema.schema,
      },
    };
  } else {
    body.response_format = { type: "json_object" };
  }

  console.log(`[cerebras] → ${label} (${CEREBRAS_MODEL})`);

  const res = await fetch(`${CEREBRAS_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${options.apiKey}`,
    },
    body: JSON.stringify(body),
  });

  const latencyMs = Math.round(performance.now() - started);
  const response = (await res.json()) as CerebrasCompletionResponse;

  if (!res.ok) {
    console.error(`[cerebras] ✗ ${label} HTTP ${res.status} (${latencyMs}ms)`, response.error?.message);
    throw new Error(response.error?.message ?? `Cerebras HTTP ${res.status}`);
  }

  const choice = response.choices?.[0];
  const raw = choice?.message?.content?.trim() ?? "";
  const finishReason = choice?.finish_reason;

  if (finishReason === "length") {
    console.error(
      `[cerebras] ✗ ${label} truncated at ${response.usage?.completion_tokens ?? "?"} completion tokens (${latencyMs}ms)`,
    );
    throw new Error(
      "Model output was truncated (token limit). Try a simpler request or fewer pages at once.",
    );
  }

  let data: T;
  try {
    data = JSON.parse(raw) as T;
  } catch {
    console.error(`[cerebras] ✗ ${label} invalid JSON (${latencyMs}ms) finish=${finishReason ?? "?"}`);
    throw new Error(`Invalid JSON from Cerebras: ${raw.slice(0, 200)}`);
  }

  console.log(
    `[cerebras] ✓ ${label} ${latencyMs}ms · tokens ${response.usage?.total_tokens ?? "?"}${response.time_info ? ` · time_info ${JSON.stringify(response.time_info)}` : ""}`,
  );

  return {
    data,
    latencyMs,
    usage: {
      promptTokens: response.usage?.prompt_tokens,
      completionTokens: response.usage?.completion_tokens,
      totalTokens: response.usage?.total_tokens,
    },
    timeInfo: response.time_info,
    raw,
  };
}

export function buildUserContent(
  text: string,
  imageBase64?: string,
): ChatMessageContent {
  if (!imageBase64) return text;
  const url = imageBase64.startsWith("data:")
    ? imageBase64
    : `data:image/png;base64,${imageBase64}`;
  return [
    { type: "text", text },
    { type: "image_url", image_url: { url } },
  ];
}
