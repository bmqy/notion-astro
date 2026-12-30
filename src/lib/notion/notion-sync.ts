import { CONTENT_SYNC_STATE_KEY, deserializePostData, readAvailableContentCache, saveAvailableContentCache, saveContentCache, type BlogPostData, type ContentBucket, type ContentCacheEntry, type ReadableContentCacheDocument, type StoredBlogPostData } from '@/lib/content';
import { Client } from '@notionhq/client';
import type {
    BlockObjectResponse,
    DatabaseObjectResponse,
    PageObjectResponse,
    PartialBlockObjectResponse,
    QueryDataSourceResponse,
} from '@notionhq/client/build/src/api-endpoints';
import { plainText, renderBlocks, type NotionBlock, type NotionPage } from './notion-renderer';

type PageProperty = PageObjectResponse['properties'][string];

export type NotionSyncEnvironment = {
  CONTENT_BUCKET: ContentBucket;
  NOTION_TOKEN: string;
  NOTION_DATABASE_ID: string;
  NOTION_TIMEOUT_MS?: string;
};

export type NotionSyncResult = {
  total: number;
  fetched: number;
  reused: number;
  failed: number;
  complete: boolean;
  remaining: number;
};

type SyncStateDocument = {
  version: 1;
  snapshotKey: string;
  pages: NotionPage[];
  pendingPageIds: string[];
  entries: ContentCacheEntry[];
  fetched: number;
  reused: number;
  failed: number;
};

const syncBatchSize = 10;

const publishedStatuses = new Set(['Published', '发布', '已发布']);
const statusPropertyNames = ['Status', 'status', '状态', '发布状态'];
const categoryPropertyNames = ['Category', 'Categories', 'category', 'categories', '分类', '文章分类'];
const tagPropertyNames = ['Tags', 'Tag', 'tags', 'tag', '标签', '文章标签'];
const coverPropertyNames = ['Cover', 'cover', '封面', '封面图', '缩略图', '图片'];
const summaryPropertyNames = ['Summary', 'Description', 'Excerpt', 'summary', 'description', 'excerpt', '摘要', '简介', '简述'];
const seoDescriptionPropertyNames = ['SEO Description', 'SEO 描述', 'SEO摘要', 'SEO 简介'];
const abbrlinkPropertyNames = ['abbrlink', 'abbrLink', 'Abbrlink', 'AbbrLink', 'Abbr Link', 'ABBRLINK', '短链接', '永久链接', '文章ID', '文章 ID'];
const updatedAtPropertyNames = ['updateTime', 'updated', 'Updated', 'Last edited time', 'Last Edited Time', '最后编辑时间', '最后修改时间', '更新时间'];

export async function syncNotionContent(environment: NotionSyncEnvironment): Promise<NotionSyncResult> {
  if (!environment.NOTION_TOKEN?.trim()) {
    throw new Error('缺少 Cloudflare Worker Secret: NOTION_TOKEN');
  }

  if (!environment.NOTION_DATABASE_ID?.trim()) {
    throw new Error('缺少 Cloudflare Worker Secret: NOTION_DATABASE_ID');
  }

  const notion = new Client({
    auth: environment.NOTION_TOKEN,
    timeoutMs: Number(environment.NOTION_TIMEOUT_MS || 180000),
  });
  const pages = await queryPublishedPages(notion, environment.NOTION_DATABASE_ID);
  const cached = await readAvailableContentCache(environment.CONTENT_BUCKET);
  if (pages.length === 0 && cached && cached.entries.length > 0) {
    throw new Error('Notion 查询返回 0 篇文章，已保留现有 R2 缓存，请检查 Token、Database ID 和发布状态配置。');
  }
  const snapshotKey = getSnapshotKey(pages);
  let state = await readSyncState(environment.CONTENT_BUCKET);

  if (!state || state.snapshotKey !== snapshotKey) {
    state = createSyncState(pages, cached, snapshotKey);
  }

  const pageById = new Map(state.pages.map((page) => [page.id, page]));
  const currentBatch = state.pendingPageIds.slice(0, syncBatchSize);

  for (const pageId of currentBatch) {
    const page = pageById.get(pageId);
    if (!page) {
      state.pendingPageIds = state.pendingPageIds.filter((pendingPageId) => pendingPageId !== pageId);
      continue;
    }

    try {
      const data = await mapPageToEntry(notion, page);
      upsertEntry(state.entries, {
        pageId: page.id,
        pageUrl: page.url,
        lastEditedTime: page.last_edited_time,
        fetchedBlocks: true,
        data: toStoredPostData(data),
      });
      state.pendingPageIds = state.pendingPageIds.filter((pendingPageId) => pendingPageId !== pageId);
      state.fetched += 1;
    } catch (error) {
      if (isRetryablePageError(error)) {
        console.error(`Notion page sync will retry: ${page.id}`, error);
        break;
      }

      state.failed += 1;
      state.pendingPageIds = state.pendingPageIds.filter((pendingPageId) => pendingPageId !== pageId);
      console.error(`Notion page sync failed: ${page.id}`, error);
    }
  }

  const complete = state.pendingPageIds.length === 0;
  if (!complete) {
    await saveSyncState(environment.CONTENT_BUCKET, state);
    await saveAvailableContentCache(environment.CONTENT_BUCKET, {
      version: 1,
      syncedAt: new Date().toISOString(),
      entries: orderEntries(state.pages, state.entries),
    });
    return toSyncResult(state, false);
  }

  const entries = orderEntries(state.pages, state.entries);
  await saveContentCache(environment.CONTENT_BUCKET, {
    version: 2,
    syncedAt: new Date().toISOString(),
    entries,
  });
  await environment.CONTENT_BUCKET.delete(CONTENT_SYNC_STATE_KEY);

  return { ...toSyncResult(state, true), total: entries.length };
}

export async function hasPendingSync(bucket: ContentBucket) {
  const state = await readSyncState(bucket);
  return Boolean(state?.pendingPageIds.length);
}

function createSyncState(pages: NotionPage[], cached: ReadableContentCacheDocument | undefined, snapshotKey: string): SyncStateDocument {
  const cachedByPageId = new Map(cached?.entries.map((entry) => [entry.pageId, entry]) || []);
  const cachedByPageUrl = new Map(cached?.entries.map((entry) => [entry.pageUrl, entry]) || []);
  const entries: ContentCacheEntry[] = [];
  const pendingPageIds: string[] = [];
  let reused = 0;

  for (const page of pages) {
    const previous = cachedByPageId.get(page.id) ?? cachedByPageUrl.get(page.url);
    const previousData = previous ? deserializePostData(previous.data) : undefined;
    const canReuse = previous !== undefined && previous.lastEditedTime === page.last_edited_time && previous.fetchedBlocks && previousData !== undefined;

    if (canReuse) {
      entries.push(previous);
      reused += 1;
    } else {
      if (previous) entries.push(previous);
      pendingPageIds.push(page.id);
    }
  }

  return {
    version: 1,
    snapshotKey,
    pages,
    pendingPageIds,
    entries,
    fetched: 0,
    reused,
    failed: 0,
  };
}

async function readSyncState(bucket: ContentBucket): Promise<SyncStateDocument | undefined> {
  const object = await bucket.get(CONTENT_SYNC_STATE_KEY);
  if (!object) return undefined;

  try {
    const value = await object.json();
    if (!isRecord(value) || value.version !== 1 || typeof value.snapshotKey !== 'string' || !Array.isArray(value.pages) || !Array.isArray(value.pendingPageIds) || !Array.isArray(value.entries)) {
      return undefined;
    }

    return value as unknown as SyncStateDocument;
  } catch {
    return undefined;
  }
}

async function saveSyncState(bucket: ContentBucket, state: SyncStateDocument) {
  await bucket.put(CONTENT_SYNC_STATE_KEY, JSON.stringify(state), {
    httpMetadata: { contentType: 'application/json; charset=utf-8' },
  });
}

function getSnapshotKey(pages: NotionPage[]) {
  return pages
    .map((page) => `${page.id}:${page.last_edited_time}`)
    .sort()
    .join('|');
}

function upsertEntry(entries: ContentCacheEntry[], entry: ContentCacheEntry) {
  const index = entries.findIndex((current) => current.pageId === entry.pageId);
  if (index === -1) entries.push(entry);
  else entries[index] = entry;
}

function orderEntries(pages: NotionPage[], entries: ContentCacheEntry[]) {
  const entriesByPageId = new Map(entries.map((entry) => [entry.pageId, entry]));
  return pages.flatMap((page) => {
    const entry = entriesByPageId.get(page.id);
    return entry ? [entry] : [];
  });
}

function toSyncResult(state: SyncStateDocument, complete: boolean): NotionSyncResult {
  return {
    total: state.entries.length,
    fetched: state.fetched,
    reused: state.reused,
    failed: state.failed,
    complete,
    remaining: state.pendingPageIds.length,
  };
}

function isRetryablePageError(error: unknown) {
  const status = isRecord(error) && typeof error.status === 'number' ? error.status : undefined;
  if (status === 429 || (status !== undefined && status >= 500)) return true;

  const message = getErrorMessage(error).toLowerCase();
  return /subrequest|too many|rate limit|timeout|timed out|network|fetch failed/.test(message);
}

async function queryPublishedPages(notion: Client, databaseId: string) {
  const dataSourceId = await getPrimaryDataSourceId(notion, databaseId);
  const pages: NotionPage[] = [];
  let startCursor: string | undefined;

  do {
    const response: QueryDataSourceResponse = await notion.dataSources.query({
      data_source_id: dataSourceId,
      start_cursor: startCursor,
      result_type: 'page',
    });

    pages.push(...response.results.filter(isFullPage).filter(isPublished));
    startCursor = response.has_more ? (response.next_cursor ?? undefined) : undefined;
  } while (startCursor);

  return pages;
}

async function getPrimaryDataSourceId(notion: Client, databaseId: string) {
  const database = await notion.databases.retrieve({ database_id: databaseId });

  if (!isFullDatabase(database) || database.data_sources.length === 0) {
    throw new Error('Notion database 没有可查询的 data source。');
  }

  return database.data_sources[0].id;
}

async function mapPageToEntry(notion: Client, page: NotionPage): Promise<BlogPostData> {
  const blocks = await listAllBlocks(notion, page.id);
  const title = getTitle(page.properties.Title) || getTitle(findProperty(page, 'title')) || 'Untitled';
  const slug = getPlainText(page.properties.Slug) || getPlainText(page.properties.路径) || slugify(title) || page.id;
  const abbrlink = getTextFromNamedProperties(page, abbrlinkPropertyNames);

  if (!abbrlink) {
    throw new Error(`文章《${title}》缺少 abbrlink 字段，无法生成详情页 URL。`);
  }

  const date = getDate(page.properties.Date) || getDate(findProperty(page, 'date')) || page.created_time;
  const explicitTags = tagPropertyNames.flatMap((name) => getTagsFromProperty(page.properties[name]));
  const fallbackTags = getMultiSelect(findProperty(page, 'multi_select'));
  const propertySummary = getTextFromNamedProperties(page, summaryPropertyNames);

  return {
    title,
    slug,
    abbrlink,
    status: getPageStatus(page) || 'Published',
    date: new Date(date),
    updatedAt: new Date(getUpdatedAt(page)),
    category: getCategory(page) || '未分类',
    tags: explicitTags.length > 0 ? explicitTags : fallbackTags,
    cover: getCover(page),
    summary: propertySummary || getExcerptFromBlocks(blocks),
    seoTitle: getPlainText(page.properties['SEO Title']) || getPlainText(page.properties['SEO 标题']),
    seoDescription: getTextFromNamedProperties(page, seoDescriptionPropertyNames),
    notionUrl: page.url,
    contentHtml: renderBlocks(blocks),
  };
}

function toStoredPostData(data: BlogPostData): StoredBlogPostData {
  const { date, updatedAt, ...rest } = data;

  return {
    ...rest,
    date: date.toISOString(),
    ...(updatedAt ? { updatedAt: updatedAt.toISOString() } : {}),
  };
}

async function listAllBlocks(notion: Client, blockId: string) {
  const blocks: NotionBlock[] = [];
  let startCursor: string | undefined;

  do {
    const response = await notion.blocks.children.list({
      block_id: blockId,
      start_cursor: startCursor,
      page_size: 100,
    });

    blocks.push(...response.results.filter(isFullBlock));
    startCursor = response.has_more ? (response.next_cursor ?? undefined) : undefined;
  } while (startCursor);

  return blocks;
}

function isPublished(page: NotionPage) {
  const status = getPageStatus(page);
  return !status || publishedStatuses.has(status);
}

function isFullPage(page: QueryDataSourceResponse['results'][number]): page is NotionPage {
  return 'properties' in page;
}

function isFullDatabase(database: Awaited<ReturnType<Client['databases']['retrieve']>>): database is DatabaseObjectResponse {
  return 'data_sources' in database;
}

function isFullBlock(block: BlockObjectResponse | PartialBlockObjectResponse): block is BlockObjectResponse {
  return 'type' in block;
}

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function getTitle(property?: PageProperty) {
  return property?.type === 'title' ? plainText(property.title) : '';
}

function getPlainText(property?: PageProperty) {
  if (!property) return undefined;
  if (property.type === 'rich_text') return plainText(property.rich_text);
  if (property.type === 'url') return property.url ?? undefined;
  if (property.type === 'email') return property.email ?? undefined;
  if (property.type === 'phone_number') return property.phone_number ?? undefined;
  if (property.type === 'number') return property.number === null ? undefined : String(property.number);
  if (property.type === 'formula') return getFormulaText(property.formula);
  if (property.type === 'unique_id') return property.unique_id.prefix ? `${property.unique_id.prefix}-${property.unique_id.number}` : String(property.unique_id.number);
  return undefined;
}

function getFormulaText(formula: Extract<PageProperty, { type: 'formula' }>['formula']) {
  if (formula.type === 'string') return formula.string || undefined;
  if (formula.type === 'number') return formula.number === null ? undefined : String(formula.number);
  if (formula.type === 'boolean') return String(formula.boolean);
  if (formula.type === 'date') return formula.date?.start;
  return undefined;
}

function getStatus(property?: PageProperty) {
  if (property?.type === 'status') return property.status?.name;
  if (property?.type === 'select') return property.select?.name;
  return undefined;
}

function getPageStatus(page: NotionPage) {
  return statusPropertyNames.map((name) => getStatus(page.properties[name])).find(Boolean);
}

function getDate(property?: PageProperty) {
  return property?.type === 'date' ? property.date?.start : undefined;
}

function getUpdatedAt(page: NotionPage) {
  return updatedAtPropertyNames.map((name) => getLastEditedTime(page.properties[name]) || getPlainText(page.properties[name])).find(Boolean) || page.last_edited_time;
}

function getLastEditedTime(property?: PageProperty) {
  return property?.type === 'last_edited_time' ? property.last_edited_time : undefined;
}

function getSelect(property?: PageProperty) {
  return property?.type === 'select' ? property.select?.name : undefined;
}

function getMultiSelect(property?: PageProperty) {
  return property?.type === 'multi_select' ? property.multi_select.map((item) => item.name) : [];
}

function getTagsFromProperty(property?: PageProperty) {
  const selectValue = getSelect(property);
  return selectValue ? [selectValue] : getMultiSelect(property);
}

function getExcerptFromBlocks(blocks: NotionBlock[]) {
  const text = blocks.map(getBlockPlainText).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  if (!text) return undefined;
  return text.length > 120 ? `${text.slice(0, 120)}...` : text;
}

function getBlockPlainText(block: NotionBlock) {
  switch (block.type) {
    case 'paragraph': return plainText(block.paragraph.rich_text);
    case 'heading_1': return plainText(block.heading_1.rich_text);
    case 'heading_2': return plainText(block.heading_2.rich_text);
    case 'heading_3': return plainText(block.heading_3.rich_text);
    case 'bulleted_list_item': return plainText(block.bulleted_list_item.rich_text);
    case 'numbered_list_item': return plainText(block.numbered_list_item.rich_text);
    case 'to_do': return plainText(block.to_do.rich_text);
    case 'toggle': return plainText(block.toggle.rich_text);
    case 'quote': return plainText(block.quote.rich_text);
    case 'callout': return plainText(block.callout.rich_text);
    case 'code': return plainText(block.code.rich_text);
    default: return '';
  }
}

function getTextFromNamedProperties(page: NotionPage, names: string[]) {
  return names.map((name) => getPlainText(page.properties[name])).find(Boolean);
}

function getFileUrl(property?: PageProperty) {
  if (property?.type !== 'files') return undefined;
  const file = property.files[0];
  if (!file) return undefined;
  return file.type === 'external' ? file.external.url : file.file.url;
}

function getCategory(page: NotionPage) {
  const namedCategory = categoryPropertyNames
    .map((name) => getSelect(page.properties[name]) || getMultiSelect(page.properties[name])[0])
    .find(Boolean);
  if (namedCategory) return namedCategory;

  const fallbackSelect = Object.entries(page.properties).find(([name, property]) => {
    if (name === 'Status' || property.type !== 'select') return false;
    const value = property.select?.name;
    return value ? !publishedStatuses.has(value) : false;
  });

  return fallbackSelect ? getSelect(fallbackSelect[1]) : undefined;
}

function findProperty(page: NotionPage, type: PageProperty['type']) {
  return Object.values(page.properties).find((property) => property.type === type);
}

function getCover(page: NotionPage) {
  if (page.cover) return page.cover.type === 'external' ? page.cover.external.url : page.cover.file.url;

  const namedCover = coverPropertyNames
    .map((name) => getFileUrl(page.properties[name]) || getPlainText(page.properties[name]))
    .find(Boolean);
  if (namedCover) return namedCover;

  const fallbackFile = Object.entries(page.properties).find(([name, property]) => {
    if (property.type !== 'files' || property.files.length === 0) return false;
    return /cover|封面|缩略图|图片/i.test(name);
  });

  return fallbackFile ? getFileUrl(fallbackFile[1]) : undefined;
}

function slugify(value: string) {
  return value.trim().toLowerCase().replace(/[^\p{Letter}\p{Number}]+/gu, '-').replace(/^-+|-+$/g, '');
}
