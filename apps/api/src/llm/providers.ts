import { CEREBRAS_BASE_URL, CEREBRAS_MODEL } from "@monora/core";
import { getCerebrasKey } from "../store/settings.js";
import type { LlmProviderConfig, LlmProviderId } from "./completion.js";

function readEnv(...keys: string[]): string | null {
  for (const key of keys) {
    const value = process.env[key]?.trim();
    if (value) return value;
  }
  return null;
}

export function getModalBaseUrl(): string | null {
  const url = readEnv("MODAL_BASE_URL");
  if (!url) return null;
  const trimmed = url.replace(/\/$/, "");
  return trimmed.endsWith("/v1") ? trimmed : `${trimmed}/v1`;
}

export function getModalModel(): string {
  return readEnv("MODAL_MODEL") || CEREBRAS_MODEL;
}

export function getModalProxyCredentials(): { tokenId: string; tokenSecret: string } | null {
  const tokenId = readEnv("MODAL_TOKEN_ID", "MODAL_PROXY_TOKEN_ID");
  const tokenSecret = readEnv("MODAL_TOKEN_SECRET", "MODAL_PROXY_TOKEN_SECRET");
  if (!tokenId || !tokenSecret) return null;
  if (!tokenSecret.startsWith("ws-")) {
    console.warn(
      "[modal] MODAL_TOKEN_SECRET should start with ws- (Proxy Token secret). " +
        "Values starting with as- are workspace API secrets and will not work for endpoint auth.",
    );
  }
  return { tokenId, tokenSecret };
}

/** @deprecated Use MODAL_TOKEN_ID + MODAL_TOKEN_SECRET (Modal proxy auth headers). */
export function getModalKey(): string | null {
  return readEnv("MODAL_API_KEY");
}

export function resolveProvider(id: LlmProviderId): LlmProviderConfig {
  if (id === "cerebras") {
    const apiKey = getCerebrasKey();
    if (!apiKey) throw new Error("Cerebras API key not configured");
    return { id, baseUrl: CEREBRAS_BASE_URL, model: CEREBRAS_MODEL, apiKey };
  }

  const baseUrl = getModalBaseUrl();
  if (!baseUrl) {
    throw new Error(
      "MODAL_BASE_URL not configured (your Modal OpenAI-compatible endpoint, e.g. https://you--serve.modal.run/v1)",
    );
  }

  const proxy = getModalProxyCredentials();
  if (proxy) {
    return {
      id,
      baseUrl,
      model: getModalModel(),
      apiKey: getModalKey() ?? "modal-proxy",
      extraHeaders: {
        "Modal-Key": proxy.tokenId,
        "Modal-Secret": proxy.tokenSecret,
      },
    };
  }

  const apiKey = getModalKey();
  if (!apiKey) {
    throw new Error(
      "Modal not configured — set MODAL_TOKEN_ID + MODAL_TOKEN_SECRET (proxy auth), or legacy MODAL_API_KEY",
    );
  }

  return { id, baseUrl, model: getModalModel(), apiKey };
}

export function providerStatus(): Record<LlmProviderId, { configured: boolean; model: string }> {
  const modalConfigured = Boolean(getModalBaseUrl() && (getModalProxyCredentials() || getModalKey()));

  return {
    cerebras: { configured: Boolean(getCerebrasKey()), model: CEREBRAS_MODEL },
    modal: { configured: modalConfigured, model: getModalModel() },
  };
}

export function modalSetupHint(): string {
  return [
    "Modal GPU benchmark lane:",
    "1. MODAL_BASE_URL — endpoint URL (we auto-append /v1 if missing)",
    "    e.g. https://you--gemma-serve.us-west.modal.direct",
    "2. Create a Proxy Token in Modal dashboard (NOT workspace API token):",
    "    MODAL_TOKEN_ID=wk-...   MODAL_TOKEN_SECRET=ws-...  (secret shown once at creation)",
    "3. MODAL_MODEL — model id from GET /v1/models on your endpoint",
    "4. If RBAC is on: modal workspace proxy-tokens allow <token-id> <environment>",
  ].join("\n");
}
