import { getAgentConfig } from '@/lib/agent/config';
import { runBlogAgent, type AgentStreamEvent, type ChatHistoryMessage } from '@/lib/agent/engine';
import { getOrderedCandidateModels } from '@/lib/agent/models';
import { findPostByRef } from '@/lib/agent/tools';
import { getPosts } from '@/lib/runtime-content';
import type { APIRoute } from 'astro';

const MAX_HISTORY_MESSAGES = 12;
const MAX_MESSAGE_LENGTH = 2000;
const RATE_LIMIT_WINDOW_MS = 60_000;

// 单 Worker 实例内轻量滑动窗口限流，防止脚本短时间高频刷接口
const rateLimitBuckets = new Map<string, number[]>();

function jsonError(message: string, status: number, extraHeaders?: Record<string, string>) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function getClientKey(request: Request) {
  return (
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

function checkRateLimit(clientKey: string, limitPerMinute: number) {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;
  const timestamps = (rateLimitBuckets.get(clientKey) || []).filter((ts) => ts > windowStart);

  if (timestamps.length >= limitPerMinute) {
    const oldest = timestamps[0] || now;
    const retryAfter = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
    rateLimitBuckets.set(clientKey, timestamps);
    return { allowed: false, retryAfter };
  }

  timestamps.push(now);
  rateLimitBuckets.set(clientKey, timestamps);

  // 控制 Map 体积，避免长期运行无限增长
  if (rateLimitBuckets.size > 500) {
    for (const [key, list] of rateLimitBuckets.entries()) {
      const fresh = list.filter((ts) => ts > windowStart);
      if (fresh.length === 0) {
        rateLimitBuckets.delete(key);
      } else {
        rateLimitBuckets.set(key, fresh);
      }
    }
  }

  return { allowed: true, retryAfter: 0 };
}

function isSameOriginRequest(request: Request) {
  const origin = request.headers.get('Origin');
  if (!origin) return true;

  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

function sanitizeMessages(rawMessages: unknown): ChatHistoryMessage[] {
  if (!Array.isArray(rawMessages)) return [];

  const sanitized: ChatHistoryMessage[] = [];
  for (const item of rawMessages) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as { role?: unknown; content?: unknown };
    if (candidate.role !== 'user' && candidate.role !== 'assistant') continue;
    if (typeof candidate.content !== 'string') continue;

    const content = candidate.content.trim();
    if (!content) continue;

    sanitized.push({
      role: candidate.role,
      content: content.slice(0, MAX_MESSAGE_LENGTH),
    });
  }

  return sanitized.slice(-MAX_HISTORY_MESSAGES);
}

export const POST: APIRoute = async ({ request }) => {
  const config = getAgentConfig();

  if (!config.enabled) {
    return jsonError('AI 助手功能已关闭', 403);
  }

  if (!config.configured) {
    return jsonError('尚未配置 AI 中转站参数，请在环境变量中设置 AI_BASE_URL、AI_API_KEY 和 AI_MODEL。', 503);
  }

  if (!isSameOriginRequest(request)) {
    return jsonError('不支持跨站调用', 403);
  }

  const rateLimit = checkRateLimit(getClientKey(request), config.rateLimitRpm);
  if (!rateLimit.allowed) {
    return jsonError(`提问太快啦，请 ${rateLimit.retryAfter} 秒后再试。`, 429, {
      'Retry-After': String(rateLimit.retryAfter),
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError('请求体必须是合法的 JSON', 400);
  }

  const payload = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const history = sanitizeMessages(payload.messages);
  if (history.length === 0 || history[history.length - 1]?.role !== 'user') {
    return jsonError('请输入想要咨询的问题', 400);
  }

  const currentPostAbbrlink =
    typeof payload.currentPostAbbrlink === 'string' ? payload.currentPostAbbrlink.trim().slice(0, 120) : '';

  const [posts, candidateModels] = await Promise.all([
    getPosts(),
    getOrderedCandidateModels(config),
  ]);
  const currentPost = currentPostAbbrlink ? findPostByRef(posts, currentPostAbbrlink) : undefined;

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;

      const sendEvent = (event: AgentStreamEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          closed = true;
        }
      };

      const closeStream = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // 流已被客户端关闭
        }
      };

      try {
        await runBlogAgent({
          config,
          posts,
          history,
          currentPost,
          modelsOverride: candidateModels,
          signal: request.signal,
          onEvent: sendEvent,
        });
      } catch (error) {
        if (!request.signal.aborted) {
          console.error('Blog agent error', error);
          const message = error instanceof Error ? error.message : '对话服务暂时不可用，请稍后再试。';
          sendEvent({ type: 'error', message });
        }
      } finally {
        closeStream();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
};
