/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />

interface ImportMetaEnv {
  readonly NOTION_TOKEN?: string;
  readonly NOTION_DATABASE_ID?: string;
  readonly SYNC_SECRET?: string;
  readonly SITE_URL?: string;
  readonly SITE_TITLE?: string;
  readonly SITE_DESCRIPTION?: string;
  readonly SITE_KEYWORDS?: string;
  readonly SITE_LOGO?: string;
  readonly SITE_FAVICON?: string;
    readonly SITE_THEME?: string;
  readonly SITE_SINCE?: string;
  readonly SITE_ICP?: string;
  readonly POSTS_PER_PAGE?: string;
  readonly RESTFUL_ENABLE?: string;
  readonly RESTFUL_PAGE_SIZE?: string;
  readonly RESTFUL_SWIPERS?: string;
  readonly GOOGLE_ANALYTICS_ID?: string;
  readonly GOOGLE_ADSENSE_ENABLE?: string;
  readonly GOOGLE_ADSENSE_CLIENT?: string;
  readonly GOOGLE_ADSENSE_SLOT?: string;
  readonly GOOGLE_ADSENSE_RELATIONSHIP?: string;
  readonly GOOGLE_ADSENSE_SELLER_ID?: string;
  readonly NOTION_STRICT?: string;
  readonly NOTION_TIMEOUT_MS?: string;
  readonly NOTION_SKIP_SYNC?: string;
  readonly NOTION_DEV_FETCH_BLOCKS?: string;
  readonly AI_AGENT_ENABLE?: string;
  readonly AI_BASE_URL?: string;
  readonly AI_API_KEY?: string;
  readonly AI_MODEL?: string;
  readonly AI_FALLBACK_MODELS?: string;
  readonly AI_MODELS_FROM_UPSTREAM?: string;
  readonly AI_AGENT_NAME?: string;
  readonly AI_SYSTEM_PROMPT?: string;
  readonly AI_MAX_TOKENS?: string;
  readonly AI_TIMEOUT_MS?: string;
  readonly AI_RATE_LIMIT_RPM?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Env {
  CONTENT_BUCKET: R2Bucket;
  NOTION_SYNC_WORKFLOW: Workflow;
  NOTION_TOKEN: string;
  NOTION_DATABASE_ID: string;
  NOTION_TIMEOUT_MS?: string;
  SYNC_SECRET?: string;
  SITE_URL?: string;
  SITE_TITLE?: string;
  SITE_DESCRIPTION?: string;
  SITE_KEYWORDS?: string;
  SITE_LOGO?: string;
  SITE_FAVICON?: string;
  SITE_THEME?: string;
  SITE_SINCE?: string;
  SITE_ICP?: string;
  SITE_AUTHOR?: string;
  SITE_AUTHOR_BIO?: string;
  POSTS_PER_PAGE?: string;
  NOTICE_CATEGORY?: string;
  RESTFUL_ENABLE?: string;
  RESTFUL_PAGE_SIZE?: string;
  RESTFUL_SWIPERS?: string;
  CONTACT_QQ?: string;
  CONTACT_EMAIL?: string;
  CONTACT_GITHUB?: string;
  CONTACT_TELEGRAM?: string;
  GOOGLE_ANALYTICS_ID?: string;
  GOOGLE_ADSENSE_ENABLE?: string;
  GOOGLE_ADSENSE_CLIENT?: string;
  GOOGLE_ADSENSE_SLOT?: string;
  GOOGLE_ADSENSE_RELATIONSHIP?: string;
  GOOGLE_ADSENSE_SELLER_ID?: string;
  AI_AGENT_ENABLE?: string;
  AI_BASE_URL?: string;
  AI_API_KEY?: string;
  AI_MODEL?: string;
  AI_FALLBACK_MODELS?: string;
  AI_MODELS_FROM_UPSTREAM?: string;
  AI_AGENT_NAME?: string;
  AI_SYSTEM_PROMPT?: string;
  AI_MAX_TOKENS?: string;
  AI_TIMEOUT_MS?: string;
  AI_RATE_LIMIT_RPM?: string;
}
