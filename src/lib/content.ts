export type BlogPostData = {
  title: string;
  slug: string;
  abbrlink: string;
  status: string;
  date: Date;
  updatedAt?: Date;
  category: string;
  tags: string[];
  cover?: string;
  summary?: string;
  seoTitle?: string;
  seoDescription?: string;
  notionUrl?: string;
  contentHtml: string;
};

export type BlogPost = {
  id: string;
  data: BlogPostData;
};

export type StoredBlogPostData = Omit<BlogPostData, 'date' | 'updatedAt'> & {
  date: string;
  updatedAt?: string;
};

export type ContentCacheEntry = {
  pageId: string;
  pageUrl: string;
  lastEditedTime: string;
  fetchedBlocks: boolean;
  data: StoredBlogPostData;
};

export type ContentCacheDocument = {
  version: 2;
  syncedAt: string;
  entries: ContentCacheEntry[];
};

export type ReadableContentCacheDocument = {
  version: 1 | 2;
  syncedAt: string;
  entries: ContentCacheEntry[];
};

export type ContentBucket = {
  get(key: string): Promise<{ json<T = unknown>(): Promise<T> } | null>;
  put(key: string, value: string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  delete(key: string): Promise<void>;
};

export const CONTENT_CACHE_KEY = 'notion/content.json';
export const CONTENT_SYNC_STATE_KEY = 'notion/sync-state.json';

const contentCacheTtlMs = 60_000;
let cachedDocument: { value: ReadableContentCacheDocument | undefined; expiresAt: number } | undefined;
let pendingDocumentRead: Promise<ReadableContentCacheDocument | undefined> | undefined;
let cachedPosts: { document: ReadableContentCacheDocument; value: BlogPost[] } | undefined;

export async function loadPostsFromBucket(bucket: ContentBucket) {
  const document = await readAvailableContentCache(bucket);
  if (!document) return [];

  if (cachedPosts?.document === document) return cachedPosts.value;

  const posts = document.entries.flatMap((entry) => {
    const data = deserializePostData(entry.data);
    return data ? [{ id: entry.pageId || data.abbrlink, data }] : [];
  });

  cachedPosts = { document, value: posts };
  return posts;
}

export async function readContentCache(bucket: ContentBucket): Promise<ContentCacheDocument | undefined> {
  const document = await readAvailableContentCache(bucket);
  if (!document || document.version !== 2) return undefined;

  return {
    version: 2,
    syncedAt: document.syncedAt,
    entries: document.entries,
  };
}

export async function readAvailableContentCache(bucket: ContentBucket): Promise<ReadableContentCacheDocument | undefined> {
  if (cachedDocument && Date.now() < cachedDocument.expiresAt) return cachedDocument.value;
  if (pendingDocumentRead) return pendingDocumentRead;

  pendingDocumentRead = readContentCacheObject(bucket)
    .then((value) => {
      cachedDocument = { value, expiresAt: Date.now() + contentCacheTtlMs };
      return value;
    })
    .finally(() => {
      pendingDocumentRead = undefined;
    });

  return pendingDocumentRead;
}

async function readContentCacheObject(bucket: ContentBucket): Promise<ReadableContentCacheDocument | undefined> {
  const object = await bucket.get(CONTENT_CACHE_KEY);
  if (!object) return undefined;

  try {
    const stored = await object.json();
    if (!isReadableContentCacheDocument(stored)) return undefined;

    return stored;
  } catch {
    return undefined;
  }
}

export async function saveContentCache(bucket: ContentBucket, document: ContentCacheDocument) {
  await saveAvailableContentCache(bucket, document);
}

export async function saveAvailableContentCache(bucket: ContentBucket, document: ReadableContentCacheDocument) {
  await bucket.put(CONTENT_CACHE_KEY, JSON.stringify(document), {
    httpMetadata: { contentType: 'application/json; charset=utf-8' },
  });

  cachedDocument = { value: document, expiresAt: Date.now() + contentCacheTtlMs };
}

export function deserializePostData(value: unknown): BlogPostData | undefined {
  if (!isRecord(value)) return undefined;

  const date = toDate(value.date);
  if (!date || typeof value.title !== 'string' || typeof value.slug !== 'string' || typeof value.abbrlink !== 'string') {
    return undefined;
  }

  const updatedAt = toDate(value.updatedAt);
  return {
    title: value.title,
    slug: value.slug,
    abbrlink: value.abbrlink,
    status: typeof value.status === 'string' ? value.status : 'Published',
    date,
    ...(updatedAt ? { updatedAt } : {}),
    category: typeof value.category === 'string' ? value.category : '未分类',
    tags: Array.isArray(value.tags) ? value.tags.filter((tag): tag is string => typeof tag === 'string') : [],
    cover: typeof value.cover === 'string' ? value.cover : undefined,
    summary: typeof value.summary === 'string' ? value.summary : undefined,
    seoTitle: typeof value.seoTitle === 'string' ? value.seoTitle : undefined,
    seoDescription: typeof value.seoDescription === 'string' ? value.seoDescription : undefined,
    notionUrl: typeof value.notionUrl === 'string' ? value.notionUrl : undefined,
    contentHtml: typeof value.contentHtml === 'string' ? value.contentHtml : '',
  };
}

function isReadableContentCacheDocument(value: unknown): value is { version: 1 | 2; syncedAt: string; entries: ContentCacheEntry[] } {
  if (!isRecord(value) || (value.version !== 1 && value.version !== 2) || typeof value.syncedAt !== 'string' || !Array.isArray(value.entries)) {
    return false;
  }

  return value.entries.every((entry) => {
    if (!isRecord(entry) || typeof entry.pageId !== 'string' || typeof entry.pageUrl !== 'string' || typeof entry.lastEditedTime !== 'string') {
      return false;
    }

    return typeof entry.fetchedBlocks === 'boolean' && isRecord(entry.data);
  });
}

function toDate(value: unknown) {
  if (typeof value !== 'string' && !(value instanceof Date)) return undefined;

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
