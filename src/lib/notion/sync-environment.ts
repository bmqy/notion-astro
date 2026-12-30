import type { ContentBucket } from '@/lib/content';
import type { NotionSyncEnvironment } from './notion-sync';

type SyncEnvironmentSource = {
  CONTENT_BUCKET: ContentBucket;
  NOTION_TOKEN?: string;
  NOTION_DATABASE_ID?: string;
  NOTION_TIMEOUT_MS?: string;
  SYNC_SECRET?: string;
};

const buildTimeEnvironment = {
  NOTION_TOKEN: import.meta.env.NOTION_TOKEN?.trim(),
  NOTION_DATABASE_ID: import.meta.env.NOTION_DATABASE_ID?.trim(),
  NOTION_TIMEOUT_MS: import.meta.env.NOTION_TIMEOUT_MS?.trim(),
  SYNC_SECRET: import.meta.env.SYNC_SECRET?.trim(),
};

export function resolveSyncEnvironment(environment: SyncEnvironmentSource): NotionSyncEnvironment & { SYNC_SECRET?: string } {
  return {
    CONTENT_BUCKET: environment.CONTENT_BUCKET,
    NOTION_TOKEN: environment.NOTION_TOKEN?.trim() || buildTimeEnvironment.NOTION_TOKEN || '',
    NOTION_DATABASE_ID: environment.NOTION_DATABASE_ID?.trim() || buildTimeEnvironment.NOTION_DATABASE_ID || '',
    NOTION_TIMEOUT_MS: environment.NOTION_TIMEOUT_MS?.trim() || buildTimeEnvironment.NOTION_TIMEOUT_MS,
    SYNC_SECRET: environment.SYNC_SECRET?.trim() || buildTimeEnvironment.SYNC_SECRET,
  };
}
