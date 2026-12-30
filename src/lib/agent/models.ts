import type { AgentRuntimeConfig } from './config';

export type AgentModelsPayload = {
  defaultModel: string;
  configuredModels: string[];
  models: string[];
  source: 'upstream' | 'config';
};

const MODELS_CACHE_TTL_MS = 5 * 60_000;
const MODELS_FETCH_TIMEOUT_MS = 10_000;
const LONG_COOLDOWN_MS = 5 * 60_000;
const SHORT_COOLDOWN_MS = 60_000;
const NON_CHAT_MODEL_PATTERN =
  /(?:^|[-_/:])(embedding|embed|whisper|tts|dall-e|imagen|midjourney|moderation|rerank|bge|asr|ocr)(?:$|[-_/:.])/i;

type CachedModelsEntry = {
  cacheKey: string;
  expiresAt: number;
  models: string[];
  source: 'upstream' | 'config';
};

let cachedModels: CachedModelsEntry | undefined;
let lastHealthyModel = '';
const modelCooldownUntil = new Map<string, number>();

function mergeUniqueModels(primary: string[], extra: string[]) {
  const result: string[] = [];
  const seen = new Set<string>();

  for (const id of [...primary, ...extra]) {
    const trimmed = id.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }

  return result;
}

function isLikelyChatModel(id: string) {
  return !NON_CHAT_MODEL_PATTERN.test(id);
}

async function fetchUpstreamModelIds(config: AgentRuntimeConfig): Promise<string[] | undefined> {
  if (!config.modelsEndpoint || !config.apiKey) return undefined;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(new Error('timeout')), MODELS_FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(config.modelsEndpoint, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      signal: controller.signal,
    });

    if (!response.ok) return undefined;

    const payload = (await response.json()) as {
      data?: Array<{ id?: unknown }>;
      models?: Array<{ id?: unknown; name?: unknown }>;
    };

    const rawItems = Array.isArray(payload.data)
      ? payload.data.map((item) => (typeof item?.id === 'string' ? item.id.trim() : ''))
      : Array.isArray(payload.models)
        ? payload.models.map((item) =>
            typeof item?.id === 'string'
              ? item.id.trim()
              : typeof item?.name === 'string'
                ? item.name.trim()
                : '',
          )
        : [];

    const filtered = rawItems
      .filter((id) => Boolean(id) && id.length <= 160 && isLikelyChatModel(id))
      .sort((left, right) => left.localeCompare(right, 'en', { sensitivity: 'base' }));

    return filtered.length > 0 ? filtered : undefined;
  } catch (error) {
    console.warn('Failed to fetch upstream model list:', error instanceof Error ? error.message : String(error));
    return undefined;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function getAvailableAgentModels(
  config: AgentRuntimeConfig,
  options?: { forceRefresh?: boolean },
): Promise<AgentModelsPayload> {
  const configuredModels = config.models;
  const fallbackDefault = configuredModels[0] || config.model || 'gpt-4o-mini';

  if (!config.configured || !config.modelsFromUpstream) {
    const models = configuredModels.length > 0 ? configuredModels : [fallbackDefault];
    return {
      defaultModel: models[0],
      configuredModels: models,
      models,
      source: 'config',
    };
  }

  const cacheKey = `${config.modelsEndpoint}::${configuredModels.join(',')}`;
  if (
    !options?.forceRefresh &&
    cachedModels &&
    cachedModels.cacheKey === cacheKey &&
    Date.now() < cachedModels.expiresAt
  ) {
    return {
      defaultModel: cachedModels.models[0] || fallbackDefault,
      configuredModels,
      models: cachedModels.models,
      source: cachedModels.source,
    };
  }

  const upstreamIds = await fetchUpstreamModelIds(config);
  const merged = upstreamIds ? mergeUniqueModels(configuredModels, upstreamIds) : configuredModels;
  const models = merged.length > 0 ? merged : [fallbackDefault];
  const source: 'upstream' | 'config' = upstreamIds ? 'upstream' : 'config';

  cachedModels = {
    cacheKey,
    expiresAt: Date.now() + MODELS_CACHE_TTL_MS,
    models,
    source,
  };

  return {
    defaultModel: models[0],
    configuredModels,
    models,
    source,
  };
}

export function markModelHealthy(model: string) {
  modelCooldownUntil.delete(model);
  lastHealthyModel = model;
}

export function markModelUnhealthy(model: string, status?: number, detail = '') {
  const isLongOutage =
    status === 404 ||
    status === 410 ||
    status === 530 ||
    /no available channel|无可用渠道|end of life|not configured|model_not_found/i.test(detail);

  const cooldownMs = isLongOutage ? LONG_COOLDOWN_MS : SHORT_COOLDOWN_MS;
  modelCooldownUntil.set(model, Date.now() + cooldownMs);

  if (lastHealthyModel === model) {
    lastHealthyModel = '';
  }
}

/**
 * 返回自动 Fallback 候选模型顺序：
 * 1. 严格优先 AI_MODEL / AI_FALLBACK_MODELS 中未冷却的配置模型（主模型优先）
 * 2. 若主模型临时冷却中，优先复用最近一次成功响应的健康模型
 * 3. 中转站 /v1/models 自动获取到的其余未冷却模型
 * 4. 冷却中的模型垫后兜底（避免全部冷却时无模型可试）
 */
export async function getOrderedCandidateModels(config: AgentRuntimeConfig): Promise<string[]> {
  const available = await getAvailableAgentModels(config);
  const now = Date.now();

  const healthy: string[] = [];
  const cooling: string[] = [];

  for (const model of available.models) {
    const until = modelCooldownUntil.get(model) || 0;
    if (until > now) {
      cooling.push(model);
    } else {
      modelCooldownUntil.delete(model);
      healthy.push(model);
    }
  }

  const configuredHealthy = available.configuredModels.filter((m) => healthy.includes(m));
  const upstreamHealthy = healthy.filter((m) => !configuredHealthy.includes(m));

  if (lastHealthyModel && upstreamHealthy.includes(lastHealthyModel)) {
    const prioritizedUpstream = [
      lastHealthyModel,
      ...upstreamHealthy.filter((m) => m !== lastHealthyModel),
    ];
    return [...configuredHealthy, ...prioritizedUpstream, ...cooling];
  }

  return [...configuredHealthy, ...upstreamHealthy, ...cooling];
}
