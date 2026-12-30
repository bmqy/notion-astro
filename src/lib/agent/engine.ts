import type { BlogPost } from '@/lib/posts';
import { site } from '@/lib/site';
import type { AgentRuntimeConfig } from './config';
import { markModelHealthy, markModelUnhealthy } from './models';
import {
  AGENT_TOOLS,
  buildFallbackContext,
  describeToolCall,
  executeAgentTool,
  type AgentSourceReference,
} from './tools';

export type ChatHistoryMessage = {
  role: 'user' | 'assistant';
  content: string;
};

export type AgentStreamEvent =
  | { type: 'status'; text: string }
  | { type: 'model'; model: string }
  | { type: 'sources'; items: AgentSourceReference[] }
  | { type: 'reset_text' }
  | { type: 'delta'; content: string }
  | { type: 'done' }
  | { type: 'error'; message: string };

type ModelProtocol = 'chat' | 'responses';

type OpenAIMessage =
  | { role: 'system' | 'user'; content: string }
  | {
      role: 'assistant';
      content: string | null;
      tool_calls?: Array<{
        id: string;
        type: 'function';
        function: {
          name: string;
          arguments: string;
        };
      }>;
    }
  | {
      role: 'tool';
      tool_call_id: string;
      content: string;
    };

type ResponsesInputItem =
  | { role: 'user' | 'assistant'; content: string }
  | { type: 'function_call'; call_id: string; name: string; arguments: string }
  | { type: 'function_call_output'; call_id: string; output: string };

type AccumulatedToolCall = {
  id: string;
  name: string;
  arguments: string;
};

type UpstreamCallResult = {
  text: string;
  toolCalls: AccumulatedToolCall[];
  finishReason?: string;
};

class UpstreamHttpError extends Error {
  status: number;
  rawBody: string;

  constructor(status: number, rawBody: string, message: string) {
    super(message);
    this.status = status;
    this.rawBody = rawBody;
  }
}

const MAX_TOOL_ROUNDS = 4;
const MAX_MODEL_FALLBACK_ATTEMPTS = 20;

// 记录已探测出仅支持 /v1/responses 或 /v1/chat/completions 的模型，避免重复试错
const modelProtocolCache = new Map<string, ModelProtocol>();

const RESPONSES_TOOLS = AGENT_TOOLS.map((tool) => ({
  type: 'function' as const,
  name: tool.function.name,
  description: tool.function.description,
  parameters: tool.function.parameters,
}));

function buildSystemPrompt(
  config: AgentRuntimeConfig,
  postsCount: number,
  currentPost?: BlogPost,
  fallbackContext?: string,
) {
  const lines = [
    `你是「${site.title}」的站内 AI 助手（${config.name}），服务于博主 ${site.authorName} 的个人博客（${site.url}）。`,
    `博客简介：${site.description}。当前站内共收录约 ${postsCount} 篇文章。`,
    '',
    '你的核心职责与规则：',
    '1. 优先通过工具检索并阅读站内真实文章后再回答，不要凭空编造不存在的文章、链接或经历。',
    '2. 引用站内文章时，务必使用 Markdown 相对链接格式 `[文章标题](/abbrlink.html)`，方便读者直接点击跳转。',
    '3. 当用户只是输入关键词、短语或找某类资料时，主动调用 `search_posts` 查找相关文章，简明整理结果并推荐最匹配的几篇。',
    '4. 如果站内没有找到相关文章，请坦诚告知“站内暂未找到直接相关文章”，再根据需要给出通用解答或相近主题推荐。',
    '5. 调用工具前不要输出任何过渡性文字（例如不要说 "I\'ll check..." 或 "让我查一下"），请直接调用工具；最终回复保持清晰、精炼、友好，始终使用简体中文。',
  ];

  if (currentPost) {
    lines.push(
      '',
      '当前页面上下文：',
      `- 用户正在阅读文章：《${currentPost.data.title}》（abbrlink: ${currentPost.data.abbrlink}，分类：${currentPost.data.category}，链接：/${currentPost.data.abbrlink}.html）`,
      `- 若用户提问“这篇文章讲了什么”、“总结一下”、“这里面的步骤”等与当前页面相关的问题，请优先调用 get_post_content(abbrlink="${currentPost.data.abbrlink}") 读取完整内容后再回答。`,
    );
  }

  if (fallbackContext) {
    lines.push('', '以下是系统为你预先检索好的站内参考资料，请直接结合这些资料回答：', fallbackContext);
  }

  if (config.customSystemPrompt) {
    lines.push('', '附加指令：', config.customSystemPrompt);
  }

  return lines.join('\n');
}

function parseUpstreamErrorMessage(status: number, rawBody: string) {
  try {
    const parsed = JSON.parse(rawBody) as { error?: { message?: string } | string; message?: string };
    const detail =
      (typeof parsed.error === 'string' ? parsed.error : parsed.error?.message) ||
      parsed.message;
    if (detail) return `模型服务返回错误 (${status})：${detail.slice(0, 240)}`;
  } catch {
    // 忽略非 JSON 错误体
  }

  if (status === 401 || status === 403) return '中转站鉴权失败，请检查 AI_API_KEY 配置。';
  if (status === 429) return '当前对话请求较频繁，中转站已限流，请稍后再试。';
  if (status >= 500) return '模型中转站暂时不可用，请稍后再试。';
  return `模型服务请求失败 (${status})，请稍后再试。`;
}

function isRequiresResponsesApiError(error: unknown) {
  if (!(error instanceof UpstreamHttpError)) return false;
  if (error.status !== 400 && error.status !== 404 && error.status !== 422 && error.status !== 501) {
    return false;
  }
  const combined = `${error.message}\n${error.rawBody}`;
  return /\/responses|responses\s+api|does\s+not\s+support\s+\/v\d+\/chat\/completions/i.test(combined);
}

function isRequiresChatApiError(error: unknown) {
  if (!(error instanceof UpstreamHttpError)) return false;
  if (error.status !== 400 && error.status !== 404 && error.status !== 422 && error.status !== 501) {
    return false;
  }
  const combined = `${error.message}\n${error.rawBody}`;
  return /\/chat\/completions|does\s+not\s+support\s+\/v\d+\/responses/i.test(combined);
}

function isToolsUnsupportedError(error: unknown) {
  if (!(error instanceof UpstreamHttpError)) return false;
  if (isRequiresResponsesApiError(error) || isRequiresChatApiError(error)) return false;
  return error.status === 400 || error.status === 422 || error.status === 501;
}

function shouldFallbackToNextModel(error: unknown, signal?: AbortSignal) {
  if (signal?.aborted) return false;
  if (error instanceof UpstreamHttpError && (error.status === 401 || error.status === 403)) {
    return false;
  }
  return true;
}

function isTransientUpstreamError(error: unknown) {
  if (!(error instanceof UpstreamHttpError)) return false;
  return (
    error.status === 408 ||
    error.status === 500 ||
    error.status === 502 ||
    error.status === 503 ||
    error.status === 504 ||
    error.status === 530
  );
}

function waitBriefly(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function formatCollectedToolOutputs(records: Array<{ toolName: string; content: string }>) {
  return records
    .map((item, index) => `【站内工具检索结果 ${index + 1} (${item.toolName})】\n${item.content}`)
    .join('\n\n');
}

async function callWithTransientRetry<T>(
  operation: () => Promise<T>,
  options: {
    enabled?: boolean;
    hasEmittedText: () => boolean;
    signal?: AbortSignal;
    label: string;
  },
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (
      options.enabled === false ||
      options.hasEmittedText() ||
      !isTransientUpstreamError(error) ||
      options.signal?.aborted
    ) {
      throw error;
    }

    console.warn(
      `Blog agent transient upstream error on ${options.label}, retrying once:`,
      error instanceof Error ? error.message : String(error),
    );
    await waitBriefly(350, options.signal);
    return operation();
  }
}

function mergeSources(target: AgentSourceReference[], incoming: AgentSourceReference[]) {
  let changed = false;
  for (const item of incoming) {
    if (!target.some((existing) => existing.abbrlink === item.abbrlink)) {
      target.push(item);
      changed = true;
    }
  }
  return changed;
}

function createScopedAbort(timeoutMs: number, externalSignal?: AbortSignal) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs);

  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutId);
      throw new DOMException('Aborted', 'AbortError');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  return {
    controller,
    cleanup() {
      clearTimeout(timeoutId);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

function extractContentPiece(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string') {
          return part.text;
        }
        return '';
      })
      .join('');
  }
  return '';
}

function looksLikeEmptyToolPreamble(text: string) {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 140) return false;
  if (/\]\(\//.test(trimmed)) return false;
  return /^(?:i['’]?ll|i will|let me|sure[,!]?\s+i['’]?ll|好的[，,]?\s*我(?:来|帮你)?(?:查|检|看)|让我(?:来)?(?:查|检|看)|我(?:先|来)(?:帮您|帮你)?(?:查|检|看))/i.test(
    trimmed,
  );
}

function formatSourcesFallbackAnswer(sources: AgentSourceReference[]) {
  if (sources.length === 0) {
    return '模型服务未能返回完整正文，请切换其他模型或稍后重试。';
  }
  const lines = sources.slice(0, 6).map(
    (item, index) => `${index + 1}. [${item.title}](${item.url})（${item.category}${item.date ? ` · ${item.date}` : ''}）`,
  );
  return `已为你从站内检索到以下相关文章（当前模型未能生成总结，可直接点击阅读或切换其他模型）：\n\n${lines.join('\n')}`;
}

async function requestChatCompletion(
  config: AgentRuntimeConfig,
  model: string,
  messages: OpenAIMessage[],
  options: {
    useTools: boolean;
    signal?: AbortSignal;
    onDelta: (content: string) => void;
  },
): Promise<UpstreamCallResult> {
  const scoped = createScopedAbort(config.timeoutMs, options.signal);

  try {
    const payload: Record<string, unknown> = {
      model,
      messages,
      stream: true,
      temperature: 0.5,
      max_tokens: config.maxTokens,
    };

    if (options.useTools) {
      payload.tools = AGENT_TOOLS;
      payload.tool_choice = 'auto';
    }

    const response = await fetch(config.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: scoped.controller.signal,
    });

    if (!response.ok) {
      const rawBody = await response.text().catch(() => '');
      throw new UpstreamHttpError(
        response.status,
        rawBody,
        parseUpstreamErrorMessage(response.status, rawBody),
      );
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();

    if (contentType.includes('application/json')) {
      const data = (await response.json()) as {
        choices?: Array<{
          finish_reason?: string | null;
          message?: {
            content?: unknown;
            tool_calls?: Array<{
              id?: string;
              function?: { name?: string; arguments?: string };
            }>;
            function_call?: { name?: string; arguments?: string };
          };
        }>;
      };
      const choice = data.choices?.[0];
      const message = choice?.message;
      const text = extractContentPiece(message?.content);
      if (text) options.onDelta(text);

      const toolCalls: AccumulatedToolCall[] = (message?.tool_calls || [])
        .filter((call) => Boolean(call?.function?.name))
        .map((call, index) => ({
          id: call.id || `call_json_${index}`,
          name: call.function?.name || '',
          arguments: call.function?.arguments || '{}',
        }));

      if (toolCalls.length === 0 && message?.function_call?.name) {
        toolCalls.push({
          id: 'call_fn_0',
          name: message.function_call.name,
          arguments: message.function_call.arguments || '{}',
        });
      }

      return { text, toolCalls, finishReason: choice?.finish_reason || undefined };
    }

    if (!response.body) {
      throw new Error('模型服务未返回响应流');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulatedText = '';
    let finishReason: string | undefined;
    const toolCallMap = new Map<number, AccumulatedToolCall>();

    const mergeToolCallsArray = (
      calls: Array<{
        index?: number;
        id?: string;
        function?: { name?: string; arguments?: string };
      }>,
    ) => {
      for (const [arrIdx, callDelta] of calls.entries()) {
        const index = typeof callDelta.index === 'number' ? callDelta.index : arrIdx;
        const existing = toolCallMap.get(index) || {
          id: callDelta.id || `call_${index}`,
          name: '',
          arguments: '',
        };

        if (callDelta.id) existing.id = callDelta.id;
        if (callDelta.function?.name) existing.name += callDelta.function.name;
        if (callDelta.function?.arguments) existing.arguments += callDelta.function.arguments;

        toolCallMap.set(index, existing);
      }
    };

    const processDataLine = (rawLine: string) => {
      const trimmed = rawLine.trim();
      if (!trimmed.startsWith('data:')) return;

      const dataStr = trimmed.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') return;

      let parsed: {
        choices?: Array<{
          finish_reason?: string | null;
          delta?: {
            content?: unknown;
            tool_calls?: Array<{
              index?: number;
              id?: string;
              function?: { name?: string; arguments?: string };
            }>;
            function_call?: { name?: string; arguments?: string };
          };
          message?: {
            content?: unknown;
            tool_calls?: Array<{
              index?: number;
              id?: string;
              function?: { name?: string; arguments?: string };
            }>;
            function_call?: { name?: string; arguments?: string };
          };
        }>;
        error?: { message?: string };
      };

      try {
        parsed = JSON.parse(dataStr);
      } catch {
        return;
      }

      if (parsed.error?.message) {
        throw new Error(`模型服务返回错误：${parsed.error.message}`);
      }

      const choice = parsed.choices?.[0];
      if (typeof choice?.finish_reason === 'string' && choice.finish_reason) {
        finishReason = choice.finish_reason;
      }

      const delta = choice?.delta;
      const contentPiece = extractContentPiece(delta?.content) || extractContentPiece(choice?.message?.content);

      if (contentPiece) {
        accumulatedText += contentPiece;
        options.onDelta(contentPiece);
      }

      if (Array.isArray(delta?.tool_calls)) {
        mergeToolCallsArray(delta.tool_calls);
      } else if (Array.isArray(choice?.message?.tool_calls)) {
        mergeToolCallsArray(choice.message.tool_calls);
      } else if (delta?.function_call || choice?.message?.function_call) {
        const fnCall = delta?.function_call || choice?.message?.function_call;
        if (fnCall) {
          const existing = toolCallMap.get(0) || { id: 'call_fn_0', name: '', arguments: '' };
          if (fnCall.name) existing.name += fnCall.name;
          if (fnCall.arguments) existing.arguments += fnCall.arguments;
          toolCallMap.set(0, existing);
        }
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        processDataLine(line);
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      for (const line of buffer.split(/\r?\n/)) {
        processDataLine(line);
      }
    }

    const toolCalls = [...toolCallMap.entries()]
      .sort(([left], [right]) => left - right)
      .map(([, call]) => call)
      .filter((call) => Boolean(call.name));

    return {
      text: accumulatedText,
      toolCalls,
      finishReason,
    };
  } catch (error) {
    if (scoped.controller.signal.aborted && !options.signal?.aborted) {
      throw new Error('模型响应超时，请稍后重试。');
    }
    throw error;
  } finally {
    scoped.cleanup();
  }
}

function extractResponsesJsonResult(data: {
  output_text?: unknown;
  output?: Array<{
    type?: string;
    call_id?: string;
    id?: string;
    name?: string;
    arguments?: string;
    content?: Array<{ type?: string; text?: string }>;
  }>;
}): UpstreamCallResult {
  const toolCalls: AccumulatedToolCall[] = [];
  let text = typeof data.output_text === 'string' ? data.output_text : '';

  if (Array.isArray(data.output)) {
    const textParts: string[] = [];
    for (const [index, item] of data.output.entries()) {
      if (item?.type === 'function_call' && item.name) {
        toolCalls.push({
          id: item.call_id || item.id || `call_resp_${index}`,
          name: item.name,
          arguments: typeof item.arguments === 'string' ? item.arguments : '{}',
        });
      } else if (item?.type === 'message' && Array.isArray(item.content)) {
        for (const part of item.content) {
          if ((part?.type === 'output_text' || part?.type === 'text') && typeof part.text === 'string') {
            textParts.push(part.text);
          }
        }
      }
    }
    if (!text && textParts.length > 0) {
      text = textParts.join('');
    }
  }

  return { text, toolCalls };
}

async function requestResponsesCompletion(
  config: AgentRuntimeConfig,
  model: string,
  instructions: string,
  input: ResponsesInputItem[],
  options: {
    useTools: boolean;
    signal?: AbortSignal;
    onDelta: (content: string) => void;
  },
): Promise<UpstreamCallResult> {
  const scoped = createScopedAbort(config.timeoutMs, options.signal);

  try {
    const payload: Record<string, unknown> = {
      model,
      instructions,
      input,
      stream: true,
      max_output_tokens: config.maxTokens,
    };

    if (options.useTools) {
      payload.tools = RESPONSES_TOOLS;
      payload.tool_choice = 'auto';
    }

    const response = await fetch(config.responsesEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: scoped.controller.signal,
    });

    if (!response.ok) {
      const rawBody = await response.text().catch(() => '');
      throw new UpstreamHttpError(
        response.status,
        rawBody,
        parseUpstreamErrorMessage(response.status, rawBody),
      );
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();

    if (contentType.includes('application/json')) {
      const data = (await response.json()) as Parameters<typeof extractResponsesJsonResult>[0];
      const extracted = extractResponsesJsonResult(data);
      if (extracted.text) options.onDelta(extracted.text);
      return extracted;
    }

    if (!response.body) {
      throw new Error('模型服务未返回响应流');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulatedText = '';
    const toolCallMap = new Map<number, AccumulatedToolCall>();

    const processDataLine = (rawLine: string) => {
      const trimmed = rawLine.trim();
      if (!trimmed.startsWith('data:')) return;

      const dataStr = trimmed.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') return;

      let event: {
        type?: string;
        delta?: string;
        text?: string;
        arguments?: string;
        output_index?: number;
        item?: {
          type?: string;
          id?: string;
          call_id?: string;
          name?: string;
          arguments?: string;
        };
        response?: Parameters<typeof extractResponsesJsonResult>[0] & {
          error?: { message?: string };
        };
        error?: { message?: string };
      };

      try {
        event = JSON.parse(dataStr);
      } catch {
        return;
      }

      if (event.type === 'error' || event.type === 'response.failed') {
        const message =
          event.error?.message ||
          event.response?.error?.message ||
          'Responses API 返回失败状态';
        throw new Error(`模型服务返回错误：${message}`);
      }

      if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') {
        accumulatedText += event.delta;
        options.onDelta(event.delta);
        return;
      }

      if (event.type === 'response.output_item.added' && event.item?.type === 'function_call') {
        const index = typeof event.output_index === 'number' ? event.output_index : toolCallMap.size;
        toolCallMap.set(index, {
          id: event.item.call_id || event.item.id || `call_resp_${index}`,
          name: event.item.name || '',
          arguments: typeof event.item.arguments === 'string' ? event.item.arguments : '',
        });
        return;
      }

      if (event.type === 'response.function_call_arguments.delta' && typeof event.delta === 'string') {
        const index = typeof event.output_index === 'number' ? event.output_index : 0;
        const existing = toolCallMap.get(index) || {
          id: `call_resp_${index}`,
          name: '',
          arguments: '',
        };
        existing.arguments += event.delta;
        toolCallMap.set(index, existing);
        return;
      }

      if (event.type === 'response.function_call_arguments.done' && typeof event.arguments === 'string') {
        const index = typeof event.output_index === 'number' ? event.output_index : 0;
        const existing = toolCallMap.get(index);
        if (existing) {
          existing.arguments = event.arguments;
        }
        return;
      }

      if (event.type === 'response.output_item.done' && event.item?.type === 'function_call') {
        const index = typeof event.output_index === 'number' ? event.output_index : toolCallMap.size;
        const existing = toolCallMap.get(index);
        toolCallMap.set(index, {
          id: event.item.call_id || event.item.id || existing?.id || `call_resp_${index}`,
          name: event.item.name || existing?.name || '',
          arguments:
            typeof event.item.arguments === 'string'
              ? event.item.arguments
              : existing?.arguments || '{}',
        });
        return;
      }

      if (event.type === 'response.completed' && event.response) {
        const completed = extractResponsesJsonResult(event.response);
        if (!accumulatedText && completed.text) {
          accumulatedText = completed.text;
          options.onDelta(completed.text);
        }
        if (toolCallMap.size === 0 && completed.toolCalls.length > 0) {
          completed.toolCalls.forEach((call, index) => toolCallMap.set(index, call));
        }
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        processDataLine(line);
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      for (const line of buffer.split(/\r?\n/)) {
        processDataLine(line);
      }
    }

    const toolCalls = [...toolCallMap.entries()]
      .sort(([left], [right]) => left - right)
      .map(([, call]) => call)
      .filter((call) => Boolean(call.name));

    return {
      text: accumulatedText,
      toolCalls,
    };
  } catch (error) {
    if (scoped.controller.signal.aborted && !options.signal?.aborted) {
      throw new Error('模型响应超时，请稍后重试。');
    }
    throw error;
  } finally {
    scoped.cleanup();
  }
}

async function runChatProtocolWithModel(params: {
  config: AgentRuntimeConfig;
  model: string;
  posts: BlogPost[];
  history: ChatHistoryMessage[];
  currentPost?: BlogPost;
  collectedSources: AgentSourceReference[];
  signal?: AbortSignal;
  allowSingleModelRetry?: boolean;
  onEvent: (event: AgentStreamEvent) => void;
  onTextEmitted: () => void;
  onTextReset: () => void;
}) {
  const { config, model, posts, history, currentPost, collectedSources, signal, onEvent, onTextEmitted } = params;

  const conversation: OpenAIMessage[] = [
    { role: 'system', content: buildSystemPrompt(config, posts.length, currentPost) },
    ...history.map((item) => ({ role: item.role, content: item.content })),
  ];

  const latestUserQuery = [...history].reverse().find((item) => item.role === 'user')?.content || '';
  const executedToolOutputs: Array<{ toolName: string; content: string }> = [];

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round += 1) {
    const allowTools = round < MAX_TOOL_ROUNDS;
    let emittedTextInRound = false;

    let result: UpstreamCallResult;
    try {
      result = await callWithTransientRetry(
        () =>
          requestChatCompletion(config, model, conversation, {
            useTools: allowTools,
            signal,
            onDelta: (content) => {
              emittedTextInRound = true;
              onTextEmitted();
              onEvent({ type: 'delta', content });
            },
          }),
        {
          enabled: round > 0 || params.allowSingleModelRetry !== false,
          hasEmittedText: () => emittedTextInRound,
          signal,
          label: `chat/${model}/round-${round}`,
        },
      );
    } catch (error) {
      // 工具已执行完，若续传 role=tool 消息被中转站拒绝或报错，改用纯文本上下文完成回答
      if (
        round > 0 &&
        executedToolOutputs.length > 0 &&
        !emittedTextInRound &&
        !isRequiresResponsesApiError(error) &&
        !(error instanceof UpstreamHttpError && (error.status === 401 || error.status === 403))
      ) {
        console.warn(
          `Blog agent tool continuation failed on chat/${model}, falling back to plain context:`,
          error instanceof Error ? error.message : String(error),
        );
        onEvent({ type: 'status', text: '正在结合检索结果生成回答…' });
        const contextText = formatCollectedToolOutputs(executedToolOutputs);
        const plainMessages: OpenAIMessage[] = [
          { role: 'system', content: buildSystemPrompt(config, posts.length, currentPost, contextText) },
          ...history.map((item) => ({ role: item.role, content: item.content })),
        ];

        await requestChatCompletion(config, model, plainMessages, {
          useTools: false,
          signal,
          onDelta: (content) => {
            onTextEmitted();
            onEvent({ type: 'delta', content });
          },
        });
        return;
      }

      const canFallbackWithoutTools =
        round === 0 && allowTools && !emittedTextInRound && isToolsUnsupportedError(error);

      if (!canFallbackWithoutTools) throw error;

      onEvent({ type: 'status', text: '正在检索站内相关文章…' });
      const fallback = buildFallbackContext(posts, latestUserQuery, currentPost);
      if (mergeSources(collectedSources, fallback.sources)) {
        onEvent({ type: 'sources', items: collectedSources.slice(0, 6) });
      }

      const fallbackMessages: OpenAIMessage[] = [
        { role: 'system', content: buildSystemPrompt(config, posts.length, currentPost, fallback.contextText) },
        ...history.map((item) => ({ role: item.role, content: item.content })),
      ];

      await requestChatCompletion(config, model, fallbackMessages, {
        useTools: false,
        signal,
        onDelta: (content) => {
          onTextEmitted();
          onEvent({ type: 'delta', content });
        },
      });

      return;
    }

    if (result.toolCalls.length === 0) {
      const missingToolPayload =
        allowTools &&
        (result.finishReason === 'tool_calls' ||
          result.finishReason === 'function_call' ||
          (round === 0 && looksLikeEmptyToolPreamble(result.text)));
      const emptyAfterTools = round > 0 && !result.text.trim();

      if (missingToolPayload || emptyAfterTools) {
        onEvent({ type: 'reset_text' });
      params.onTextReset();
        onEvent({ type: 'status', text: '正在结合站内文章整理回答…' });

        let contextText = formatCollectedToolOutputs(executedToolOutputs);
        if (!contextText) {
          const fallback = buildFallbackContext(posts, latestUserQuery, currentPost);
          contextText = fallback.contextText;
          if (mergeSources(collectedSources, fallback.sources)) {
            onEvent({ type: 'sources', items: collectedSources.slice(0, 6) });
          }
        }

        const plainMessages: OpenAIMessage[] = [
          { role: 'system', content: buildSystemPrompt(config, posts.length, currentPost, contextText) },
          ...history.map((item) => ({ role: item.role, content: item.content })),
        ];

        const fallbackResult = await callWithTransientRetry(
          () =>
            requestChatCompletion(config, model, plainMessages, {
              useTools: false,
              signal,
              onDelta: (content) => {
                onTextEmitted();
                onEvent({ type: 'delta', content });
              },
            }),
          {
            hasEmittedText: () => false,
            signal,
            label: `chat/${model}/plain-recovery`,
          },
        );

        if (!fallbackResult.text.trim() && collectedSources.length > 0) {
          onTextEmitted();
          onEvent({ type: 'delta', content: formatSourcesFallbackAnswer(collectedSources) });
        }
      }

      return;
    }

    if (result.text.trim()) {
      onEvent({ type: 'reset_text' });
      params.onTextReset();
    }

    conversation.push({
      role: 'assistant',
      content: result.text || '',
      tool_calls: result.toolCalls.map((call) => ({
        id: call.id,
        type: 'function',
        function: {
          name: call.name,
          arguments: call.arguments || '{}',
        },
      })),
    });

    for (const toolCall of result.toolCalls) {
      onEvent({ type: 'status', text: describeToolCall(toolCall.name, toolCall.arguments) });
      const toolResult = executeAgentTool(posts, toolCall.name, toolCall.arguments);
      executedToolOutputs.push({ toolName: toolCall.name, content: toolResult.content });

      if (mergeSources(collectedSources, toolResult.sources)) {
        onEvent({ type: 'sources', items: collectedSources.slice(0, 6) });
      }

      conversation.push({
        role: 'tool',
        tool_call_id: toolCall.id,
        content: toolResult.content,
      });
    }

    onEvent({ type: 'status', text: '正在整理回答…' });
  }
}

async function runResponsesProtocolWithModel(params: {
  config: AgentRuntimeConfig;
  model: string;
  posts: BlogPost[];
  history: ChatHistoryMessage[];
  currentPost?: BlogPost;
  collectedSources: AgentSourceReference[];
  signal?: AbortSignal;
  allowSingleModelRetry?: boolean;
  onEvent: (event: AgentStreamEvent) => void;
  onTextEmitted: () => void;
  onTextReset: () => void;
}) {
  const { config, model, posts, history, currentPost, collectedSources, signal, onEvent, onTextEmitted } = params;

  const instructions = buildSystemPrompt(config, posts.length, currentPost);
  const input: ResponsesInputItem[] = history.map((item) => ({
    role: item.role,
    content: item.content,
  }));

  const latestUserQuery = [...history].reverse().find((item) => item.role === 'user')?.content || '';
  const executedToolOutputs: Array<{ toolName: string; content: string }> = [];

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round += 1) {
    const allowTools = round < MAX_TOOL_ROUNDS;
    let emittedTextInRound = false;

    let result: UpstreamCallResult;
    try {
      result = await callWithTransientRetry(
        () =>
          requestResponsesCompletion(config, model, instructions, input, {
            useTools: allowTools,
            signal,
            onDelta: (content) => {
              emittedTextInRound = true;
              onTextEmitted();
              onEvent({ type: 'delta', content });
            },
          }),
        {
          enabled: round > 0 || params.allowSingleModelRetry !== false,
          hasEmittedText: () => emittedTextInRound,
          signal,
          label: `responses/${model}/round-${round}`,
        },
      );
    } catch (error) {
      if (
        round > 0 &&
        executedToolOutputs.length > 0 &&
        !emittedTextInRound &&
        !isRequiresChatApiError(error) &&
        !(error instanceof UpstreamHttpError && (error.status === 401 || error.status === 403))
      ) {
        console.warn(
          `Blog agent tool continuation failed on responses/${model}, falling back to plain context:`,
          error instanceof Error ? error.message : String(error),
        );
        onEvent({ type: 'status', text: '正在结合检索结果生成回答…' });
        const contextText = formatCollectedToolOutputs(executedToolOutputs);
        const plainInstructions = buildSystemPrompt(config, posts.length, currentPost, contextText);
        const plainInput: ResponsesInputItem[] = history.map((item) => ({
          role: item.role,
          content: item.content,
        }));

        await requestResponsesCompletion(config, model, plainInstructions, plainInput, {
          useTools: false,
          signal,
          onDelta: (content) => {
            onTextEmitted();
            onEvent({ type: 'delta', content });
          },
        });
        return;
      }

      const canFallbackWithoutTools =
        round === 0 && allowTools && !emittedTextInRound && isToolsUnsupportedError(error);

      if (!canFallbackWithoutTools) throw error;

      onEvent({ type: 'status', text: '正在检索站内相关文章…' });
      const fallback = buildFallbackContext(posts, latestUserQuery, currentPost);
      if (mergeSources(collectedSources, fallback.sources)) {
        onEvent({ type: 'sources', items: collectedSources.slice(0, 6) });
      }

      const fallbackInstructions = buildSystemPrompt(config, posts.length, currentPost, fallback.contextText);
      const fallbackInput: ResponsesInputItem[] = history.map((item) => ({
        role: item.role,
        content: item.content,
      }));

      await requestResponsesCompletion(config, model, fallbackInstructions, fallbackInput, {
        useTools: false,
        signal,
        onDelta: (content) => {
          onTextEmitted();
          onEvent({ type: 'delta', content });
        },
      });

      return;
    }

    if (result.toolCalls.length === 0) {
      const needsRecovery =
        (round === 0 && allowTools && looksLikeEmptyToolPreamble(result.text)) ||
        (round > 0 && !result.text.trim());

      if (needsRecovery) {
        onEvent({ type: 'reset_text' });
      params.onTextReset();
        onEvent({ type: 'status', text: '正在结合站内文章整理回答…' });

        let contextText = formatCollectedToolOutputs(executedToolOutputs);
        if (!contextText) {
          const fallback = buildFallbackContext(posts, latestUserQuery, currentPost);
          contextText = fallback.contextText;
          if (mergeSources(collectedSources, fallback.sources)) {
            onEvent({ type: 'sources', items: collectedSources.slice(0, 6) });
          }
        }

        const plainInstructions = buildSystemPrompt(config, posts.length, currentPost, contextText);
        const plainInput: ResponsesInputItem[] = history.map((item) => ({
          role: item.role,
          content: item.content,
        }));

        const fallbackResult = await callWithTransientRetry(
          () =>
            requestResponsesCompletion(config, model, plainInstructions, plainInput, {
              useTools: false,
              signal,
              onDelta: (content) => {
                onTextEmitted();
                onEvent({ type: 'delta', content });
              },
            }),
          {
            hasEmittedText: () => false,
            signal,
            label: `responses/${model}/plain-recovery`,
          },
        );

        if (!fallbackResult.text.trim() && collectedSources.length > 0) {
          onTextEmitted();
          onEvent({ type: 'delta', content: formatSourcesFallbackAnswer(collectedSources) });
        }
      }

      return;
    }

    if (result.text.trim()) {
      onEvent({ type: 'reset_text' });
      params.onTextReset();
    }

    for (const toolCall of result.toolCalls) {
      input.push({
        type: 'function_call',
        call_id: toolCall.id,
        name: toolCall.name,
        arguments: toolCall.arguments || '{}',
      });

      onEvent({ type: 'status', text: describeToolCall(toolCall.name, toolCall.arguments) });
      const toolResult = executeAgentTool(posts, toolCall.name, toolCall.arguments);
      executedToolOutputs.push({ toolName: toolCall.name, content: toolResult.content });

      if (mergeSources(collectedSources, toolResult.sources)) {
        onEvent({ type: 'sources', items: collectedSources.slice(0, 6) });
      }

      input.push({
        type: 'function_call_output',
        call_id: toolCall.id,
        output: toolResult.content,
      });
    }

    onEvent({ type: 'status', text: '正在整理回答…' });
  }
}

async function runWithSingleModel(params: {
  config: AgentRuntimeConfig;
  model: string;
  posts: BlogPost[];
  history: ChatHistoryMessage[];
  currentPost?: BlogPost;
  collectedSources: AgentSourceReference[];
  signal?: AbortSignal;
  allowSingleModelRetry?: boolean;
  onEvent: (event: AgentStreamEvent) => void;
  onTextEmitted: () => void;
  onTextReset: () => void;
}) {
  const { config, model } = params;
  const cachedProtocol = modelProtocolCache.get(model);
  const preferredProtocol: ModelProtocol =
    cachedProtocol || (config.preferResponsesApi ? 'responses' : 'chat');

  let emittedAnyText = false;
  const trackText = () => {
    emittedAnyText = true;
    params.onTextEmitted();
  };
  const trackReset = () => {
    emittedAnyText = false;
    params.onTextReset();
  };

  if (preferredProtocol === 'responses') {
    try {
      await runResponsesProtocolWithModel({ ...params, onTextEmitted: trackText, onTextReset: trackReset });
      return;
    } catch (error) {
      if (!emittedAnyText && isRequiresChatApiError(error)) {
        modelProtocolCache.set(model, 'chat');
        await runChatProtocolWithModel({ ...params, onTextEmitted: trackText, onTextReset: trackReset });
        return;
      }
      throw error;
    }
  }

  try {
    await runChatProtocolWithModel({ ...params, onTextEmitted: trackText, onTextReset: trackReset });
  } catch (error) {
    if (!emittedAnyText && isRequiresResponsesApiError(error)) {
      modelProtocolCache.set(model, 'responses');
      await runResponsesProtocolWithModel({ ...params, onTextEmitted: trackText, onTextReset: trackReset });
      return;
    }
    throw error;
  }
}

export async function runBlogAgent(params: {
  config: AgentRuntimeConfig;
  posts: BlogPost[];
  history: ChatHistoryMessage[];
  currentPost?: BlogPost;
  modelsOverride?: string[];
  signal?: AbortSignal;
  onEvent: (event: AgentStreamEvent) => void;
}) {
  const { config, posts, history, currentPost, modelsOverride, signal, onEvent } = params;
  const allCandidates =
    modelsOverride && modelsOverride.length > 0
      ? modelsOverride
      : config.models.length > 0
        ? config.models
        : [config.model];
  const models = allCandidates.slice(0, MAX_MODEL_FALLBACK_ATTEMPTS);
  const collectedSources: AgentSourceReference[] = [];
  let hasEmittedText = false;
  let announcedModel = '';
  let lastError: unknown;

  for (let index = 0; index < models.length; index += 1) {
    const model = models[index];
    const hasNextModel = index < models.length - 1;

    try {
      await runWithSingleModel({
        config,
        model,
        posts,
        history,
        currentPost,
        collectedSources,
        signal,
        allowSingleModelRetry: !hasNextModel,
        onEvent,
        onTextEmitted: () => {
          hasEmittedText = true;
          if (announcedModel !== model) {
            announcedModel = model;
            onEvent({ type: 'model', model });
          }
        },
        onTextReset: () => {
          hasEmittedText = false;
        },
      });

      markModelHealthy(model);
      if (announcedModel !== model) {
        announcedModel = model;
        onEvent({ type: 'model', model });
      }
      onEvent({ type: 'done' });
      return;
    } catch (error) {
      lastError = error;

      const errorStatus = error instanceof UpstreamHttpError ? error.status : undefined;
      const errorDetail = error instanceof UpstreamHttpError ? `${error.message}\n${error.rawBody}` : String(error);
      if (!signal?.aborted && errorStatus !== 401 && errorStatus !== 403) {
        markModelUnhealthy(model, errorStatus, errorDetail);
      }

      if (hasEmittedText || !hasNextModel || !shouldFallbackToNextModel(error, signal)) {
        throw error;
      }

      const nextModel = models[index + 1];
      console.warn(
        `Blog agent model "${model}" failed, falling back to "${nextModel}":`,
        error instanceof Error ? error.message : String(error),
      );
      onEvent({ type: 'status', text: `正在自动切换备用模型（${index + 2}/${models.length}）…` });
    }
  }

  throw lastError instanceof Error ? lastError : new Error('所有配置的模型均暂时不可用，请稍后再试。');
}
