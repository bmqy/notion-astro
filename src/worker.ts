import { readAvailableContentCache, readContentCache } from '@/lib/content';
import { syncNotionContent, type NotionSyncEnvironment } from '@/lib/notion/notion-sync';
import { resolveSyncEnvironment } from '@/lib/notion/sync-environment';
import { handle } from '@astrojs/cloudflare/handler';

export { NotionContentSyncWorkflow } from '@/lib/notion/notion-sync-workflow';

type WorkerEnvironment = Env & NotionSyncEnvironment & {
  SYNC_SECRET?: string;
};
type SyncEnvironment = NotionSyncEnvironment & { SYNC_SECRET?: string };

let initialSyncPromise: Promise<void> | undefined;
let initialSyncRetryAt = 0;
const initialSyncRetryDelayMs = 60_000;
const responseCacheTtlSeconds = 300;
const defaultCache = (caches as CacheStorage & { default: Cache }).default;

export default {
  async fetch(request: Request, environment: WorkerEnvironment, context: ExecutionContext) {
    const url = new URL(request.url);
    const syncEnvironment = resolveSyncEnvironment(environment);

    if (url.pathname === '/__sync' && request.method === 'GET') {
      if (!syncEnvironment.SYNC_SECRET || request.headers.get('Authorization') !== `Bearer ${syncEnvironment.SYNC_SECRET}`) {
        return new Response('Unauthorized', { status: 401 });
      }

      const instanceId = url.searchParams.get('instanceId');
      if (!instanceId) {
        return Response.json({ error: '缺少 instanceId' }, { status: 400 });
      }

      try {
        const instance = await environment.NOTION_SYNC_WORKFLOW.get(instanceId);
        return Response.json(await instance.status());
      } catch (error) {
        return Response.json({ error: getErrorMessage(error) }, { status: 404 });
      }
    }

    if (url.pathname === '/__sync' && request.method === 'POST') {
      if (!syncEnvironment.SYNC_SECRET || request.headers.get('Authorization') !== `Bearer ${syncEnvironment.SYNC_SECRET}`) {
        return new Response('Unauthorized', { status: 401 });
      }

      try {
        const instance = await environment.NOTION_SYNC_WORKFLOW.create({
          id: `manual-${crypto.randomUUID()}`,
          params: { reason: 'manual' },
        });
        return Response.json({ instanceId: instance.id, status: await instance.status() }, { status: 202 });
      } catch (error) {
        console.error('Notion sync failed', error);
        return Response.json({ error: getErrorMessage(error) }, { status: 500 });
      }
    }

    const cachedResponse = await readCachedResponse(request);
    if (cachedResponse) return cachedResponse;

    if (shouldAutoInitialize(request) && !(await ensureInitialContent(syncEnvironment))) {
      return initialContentUnavailableResponse(url.pathname);
    }

    const response = await handle(request, environment, context);
    return cacheResponse(request, response, context);
  },

  async scheduled(controller: ScheduledController, environment: WorkerEnvironment) {
    try {
      const instance = await environment.NOTION_SYNC_WORKFLOW.create({
        id: `scheduled-${controller.scheduledTime}`,
        params: { reason: 'scheduled' },
      });
      console.log('Scheduled Notion sync started', instance.id);
    } catch (error) {
      console.error('Scheduled Notion sync failed', error);
    }
  },

};

async function readCachedResponse(request: Request) {
  if (!isPublicCacheRequest(request)) return undefined;

  const cached = await defaultCache.match(createCacheKey(request));
  if (!cached || isHtmlResponse(cached)) return undefined;

  if (request.method === 'HEAD') {
    return new Response(null, {
      status: cached.status,
      statusText: cached.statusText,
      headers: cached.headers,
    });
  }

  return cached;
}

function cacheResponse(request: Request, response: Response, context: ExecutionContext) {
  if (request.method !== 'GET' || !isPublicCacheRequest(request)) return response;

  if (isHtmlResponse(response)) return withNoStoreHeaders(response);
  if (!isCacheableResponse(response)) return response;

  const headers = new Headers(response.headers);
  headers.set('Cache-Control', `public, max-age=${responseCacheTtlSeconds}`);
  const cacheableResponse = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });

  context.waitUntil(defaultCache.put(createCacheKey(request), cacheableResponse.clone()));
  return cacheableResponse;
}

function isHtmlResponse(response: Response) {
  return (response.headers.get('Content-Type') || '').toLowerCase().includes('text/html');
}

function withNoStoreHeaders(response: Response) {
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  headers.set('CDN-Cache-Control', 'no-store');
  headers.set('Cloudflare-CDN-Cache-Control', 'no-store');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function isPublicCacheRequest(request: Request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  if (request.headers.has('Authorization')) return false;

  return new URL(request.url).pathname !== '/__sync';
}

function isCacheableResponse(response: Response) {
  if (response.status !== 200 || response.headers.has('Set-Cookie')) return false;

  const cacheControl = response.headers.get('Cache-Control') || '';
  return !/(?:^|,)\s*(?:private|no-cache|no-store)(?:\s|,|=|$)/i.test(cacheControl);
}

function createCacheKey(request: Request) {
  const url = new URL(request.url);
  if (url.pathname !== '/_image') url.search = '';
  return new Request(url, { method: 'GET' });
}

async function ensureInitialContent(environment: SyncEnvironment) {
  if (await readContentCache(environment.CONTENT_BUCKET)) return true;
  const availableCache = await readAvailableContentCache(environment.CONTENT_BUCKET);

  if (Date.now() < initialSyncRetryAt) return Boolean(availableCache);

  if (!initialSyncPromise) {
    initialSyncPromise = syncNotionContent(environment)
      .then(() => {
        initialSyncRetryAt = 0;
      })
      .catch((error) => {
        initialSyncRetryAt = Date.now() + initialSyncRetryDelayMs;
        console.error('Initial Notion sync failed', error);
        throw error;
      })
      .finally(() => {
        initialSyncPromise = undefined;
      });
  }

  try {
    await initialSyncPromise;
    return Boolean(
      (await readContentCache(environment.CONTENT_BUCKET)) ||
      (await readAvailableContentCache(environment.CONTENT_BUCKET)),
    );
  } catch {
    return false;
  }
}

function shouldAutoInitialize(request: Request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;

  const pathname = new URL(request.url).pathname;
  if (pathname.startsWith('/_astro/') || pathname === '/favicon.ico' || pathname === '/ads.txt') return false;

  return !/\.(?:css|js|map|png|jpe?g|gif|webp|svg|ico|woff2?|ttf)$/i.test(pathname);
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function initialContentUnavailableResponse(pathname: string) {
  const headers = {
    'Cache-Control': 'no-store',
    'Retry-After': '60',
  };

  if (pathname.startsWith('/api/')) {
    return Response.json({ error: '内容正在初始化，请 60 秒后重试' }, { status: 503, headers });
  }

  return new Response(
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>内容初始化失败</title><body><h1>内容正在初始化</h1><p>Notion 内容暂时无法同步，请稍后刷新页面。</p></body></html>',
    {
      status: 503,
      headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' },
    },
  );
}
