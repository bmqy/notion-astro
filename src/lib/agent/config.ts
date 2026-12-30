import { env } from 'cloudflare:workers';
import { site } from '@/lib/site';

type RuntimeEnvironment = Record<string, string | undefined>;

const runtimeEnvironment = env as unknown as RuntimeEnvironment;

const buildTimeEnvironment: Record<string, string | undefined> = {
  AI_AGENT_ENABLE: import.meta.env.AI_AGENT_ENABLE,
  AI_BASE_URL: import.meta.env.AI_BASE_URL,
  AI_API_KEY: import.meta.env.AI_API_KEY,
  AI_MODEL: import.meta.env.AI_MODEL,
  AI_FALLBACK_MODELS: import.meta.env.AI_FALLBACK_MODELS,
  AI_MODELS_FROM_UPSTREAM: import.meta.env.AI_MODELS_FROM_UPSTREAM,
  AI_AGENT_NAME: import.meta.env.AI_AGENT_NAME,
  AI_SYSTEM_PROMPT: import.meta.env.AI_SYSTEM_PROMPT,
  AI_MAX_TOKENS: import.meta.env.AI_MAX_TOKENS,
  AI_TIMEOUT_MS: import.meta.env.AI_TIMEOUT_MS,
  AI_RATE_LIMIT_RPM: import.meta.env.AI_RATE_LIMIT_RPM,
};

function getSetting(name: keyof typeof buildTimeEnvironment) {
  return runtimeEnvironment[name]?.trim() || buildTimeEnvironment[name]?.trim() || '';
}

function getPositiveInteger(value: string, fallback: number, min = 1, max = Number.MAX_SAFE_INTEGER) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  return Math.min(parsed, max);
}

/**
 * 兼容各类中转站填写格式：
 * - https://proxy.example.com
 * - https://proxy.example.com/v1
 * - https://proxy.example.com/v1/chat/completions
 */
export function resolveChatCompletionsUrl(baseUrl: string) {
  const normalized = baseUrl.trim().replace(/\/+$/, '');
  if (!normalized) return '';
  if (/\/chat\/completions$/i.test(normalized)) return normalized;
  if (/\/responses$/i.test(normalized)) {
    return normalized.replace(/\/responses$/i, '/chat/completions');
  }
  if (/\/v\d+(?:alpha|beta)?$/i.test(normalized)) return `${normalized}/chat/completions`;
  return `${normalized}/v1/chat/completions`;
}

export function resolveResponsesUrl(baseUrl: string) {
  const normalized = baseUrl.trim().replace(/\/+$/, '');
  if (!normalized) return '';
  if (/\/responses$/i.test(normalized)) return normalized;
  if (/\/chat\/completions$/i.test(normalized)) {
    return normalized.replace(/\/chat\/completions$/i, '/responses');
  }
  if (/\/v\d+(?:alpha|beta)?$/i.test(normalized)) return `${normalized}/responses`;
  return `${normalized}/v1/responses`;
}

export function resolveModelsUrl(baseUrl: string) {
  const normalized = baseUrl.trim().replace(/\/+$/, '');
  if (!normalized) return '';
  if (/\/chat\/completions$/i.test(normalized)) {
    return normalized.replace(/\/chat\/completions$/i, '/models');
  }
  if (/\/responses$/i.test(normalized)) {
    return normalized.replace(/\/responses$/i, '/models');
  }
  if (/\/models$/i.test(normalized)) return normalized;
  if (/\/v\d+(?:alpha|beta)?$/i.test(normalized)) return `${normalized}/models`;
  return `${normalized}/v1/models`;
}

function parseModelList(primary: string, fallback: string) {
  const combined = `${primary},${fallback}`
    .split(/[\n,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);

  return [...new Set(combined)];
}

export type AgentRuntimeConfig = {
  enabled: boolean;
  configured: boolean;
  endpoint: string;
  responsesEndpoint: string;
  preferResponsesApi: boolean;
  modelsEndpoint: string;
  modelsFromUpstream: boolean;
  apiKey: string;
  model: string;
  models: string[];
  name: string;
  customSystemPrompt: string;
  maxTokens: number;
  timeoutMs: number;
  rateLimitRpm: number;
};

export function getAgentConfig(): AgentRuntimeConfig {
  const enabled = getSetting('AI_AGENT_ENABLE').toLowerCase() !== 'false';
  const baseUrl = getSetting('AI_BASE_URL');
  const apiKey = getSetting('AI_API_KEY');
  const endpoint = resolveChatCompletionsUrl(baseUrl);
  const responsesEndpoint = resolveResponsesUrl(baseUrl);
  const preferResponsesApi = /\/responses\/?$/i.test(baseUrl);
  const modelsEndpoint = resolveModelsUrl(baseUrl);
  const modelsFromUpstream = getSetting('AI_MODELS_FROM_UPSTREAM').toLowerCase() !== 'false';
  const models = parseModelList(getSetting('AI_MODEL'), getSetting('AI_FALLBACK_MODELS'));
  const model = models[0] || 'gpt-4o-mini';
  const name = getSetting('AI_AGENT_NAME') || `${site.title} AI 助手`;
  const customSystemPrompt = getSetting('AI_SYSTEM_PROMPT');
  const maxTokens = getPositiveInteger(getSetting('AI_MAX_TOKENS'), 1500, 128, 8192);
  const timeoutMs = getPositiveInteger(getSetting('AI_TIMEOUT_MS'), 45_000, 5_000, 120_000);
  const rateLimitRpm = getPositiveInteger(getSetting('AI_RATE_LIMIT_RPM'), 12, 1, 120);

  return {
    enabled,
    configured: Boolean(enabled && endpoint && apiKey),
    endpoint,
    responsesEndpoint,
    preferResponsesApi,
    modelsEndpoint,
    modelsFromUpstream,
    apiKey,
    model,
    models,
    name,
    customSystemPrompt,
    maxTokens,
    timeoutMs,
    rateLimitRpm,
  };
}
