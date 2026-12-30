import { env } from 'cloudflare:workers';

type RuntimeEnvironment = Record<string, string | undefined>;

const runtimeEnvironment = env as unknown as RuntimeEnvironment;
const buildTimeEnvironment: Record<string, string | undefined> = {
  SITE_URL: import.meta.env.SITE_URL,
  SITE_TITLE: import.meta.env.SITE_TITLE,
  SITE_DESCRIPTION: import.meta.env.SITE_DESCRIPTION,
  SITE_KEYWORDS: import.meta.env.SITE_KEYWORDS,
  SITE_LOGO: import.meta.env.SITE_LOGO,
  SITE_FAVICON: import.meta.env.SITE_FAVICON,
  SITE_THEME: import.meta.env.SITE_THEME,
  SITE_ICP: import.meta.env.SITE_ICP,
  SITE_AUTHOR: import.meta.env.SITE_AUTHOR,
  SITE_AUTHOR_BIO: import.meta.env.SITE_AUTHOR_BIO,
  POSTS_PER_PAGE: import.meta.env.POSTS_PER_PAGE,
  NOTICE_CATEGORY: import.meta.env.NOTICE_CATEGORY,
  RESTFUL_ENABLE: import.meta.env.RESTFUL_ENABLE,
  RESTFUL_PAGE_SIZE: import.meta.env.RESTFUL_PAGE_SIZE,
  RESTFUL_SWIPERS: import.meta.env.RESTFUL_SWIPERS,
  CONTACT_QQ: import.meta.env.CONTACT_QQ,
  CONTACT_EMAIL: import.meta.env.CONTACT_EMAIL,
  CONTACT_GITHUB: import.meta.env.CONTACT_GITHUB,
  CONTACT_TELEGRAM: import.meta.env.CONTACT_TELEGRAM,
  GOOGLE_ANALYTICS_ID: import.meta.env.GOOGLE_ANALYTICS_ID,
  GOOGLE_ADSENSE_ENABLE: import.meta.env.GOOGLE_ADSENSE_ENABLE,
  GOOGLE_ADSENSE_CLIENT: import.meta.env.GOOGLE_ADSENSE_CLIENT,
  GOOGLE_ADSENSE_SLOT: import.meta.env.GOOGLE_ADSENSE_SLOT,
  GOOGLE_ADSENSE_RELATIONSHIP: import.meta.env.GOOGLE_ADSENSE_RELATIONSHIP,
  GOOGLE_ADSENSE_SELLER_ID: import.meta.env.GOOGLE_ADSENSE_SELLER_ID,
};

function getSetting(name: keyof ImportMetaEnv) {
  return runtimeEnvironment[name] ?? buildTimeEnvironment[name];
}

function getRuntimeSetting(name: string) {
  return runtimeEnvironment[name];
}

function getPositiveInteger(value: string | undefined, fallback: number) {
  const parsed = Number.parseInt(value || '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function getYearRange(since: number, endYear: number) {
  return since >= endYear ? String(endYear) : `${since}-${endYear}`;
}

function getRunningDays(since: number) {
  const start = new Date(`${since}-01-01T00:00:00+08:00`).valueOf();
  const now = Date.now();
  return Math.max(1, Math.floor((now - start) / 86400000) + 1);
}

const icp = getSetting('SITE_ICP')?.trim();
const logo =
  getSetting('SITE_LOGO')?.trim() ||
  'https://image.bmqy.net/wp-content/uploads/2018/09/logo-1.png';
const favicon = getSetting('SITE_FAVICON')?.trim() || '/favicon.ico';
const authorName = getSetting('SITE_AUTHOR') || 'bmqy';
const authorBio = getSetting('SITE_AUTHOR_BIO') || '记录技术折腾、工具实践和日常思考。';
const noticeCategory = getSetting('NOTICE_CATEGORY')?.trim();
const contactTelegram = getSetting('CONTACT_TELEGRAM')?.trim();
const theme = getSetting('SITE_THEME')?.trim() || 'mint';
const postsPerPage = getPositiveInteger(getSetting('POSTS_PER_PAGE'), 8);
const restfulPageSize = getPositiveInteger(getSetting('RESTFUL_PAGE_SIZE'), postsPerPage);
const restfulSwipers = (getSetting('RESTFUL_SWIPERS') || '')
  .split(',')
  .map((value: string) => value.trim())
  .filter(Boolean);
const googleAnalyticsId = getSetting('GOOGLE_ANALYTICS_ID')?.trim();
const googleAdsenseClient = getSetting('GOOGLE_ADSENSE_CLIENT')?.trim();
const googleAdsenseSlot = getSetting('GOOGLE_ADSENSE_SLOT')?.trim();
const googleAdsenseRelationship = getSetting('GOOGLE_ADSENSE_RELATIONSHIP')?.trim() || 'DIRECT';
const googleAdsenseSellerId = getSetting('GOOGLE_ADSENSE_SELLER_ID')?.trim() || 'f08c47fec0942fa0';
const googleAdsense =
  getSetting('GOOGLE_ADSENSE_ENABLE') !== 'false' && googleAdsenseClient
    ? {
        client: googleAdsenseClient,
        slot: googleAdsenseSlot,
        publisherId: googleAdsenseClient.replace(/^ca-/, ''),
        relationship: googleAdsenseRelationship,
        sellerId: googleAdsenseSellerId,
      }
    : undefined;

function getExternalUrl(value: string | undefined) {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;

  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function getTelegramUrl(value: string | undefined) {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;

  return trimmed.startsWith('@') ? `https://t.me/${trimmed.slice(1)}` : getExternalUrl(trimmed);
}

export const site = {
  get since() {
    return getPositiveInteger(getRuntimeSetting('SITE_SINCE'), new Date().getFullYear());
  },
  title: getSetting('SITE_TITLE') || 'bmqy.',
  logo,
  favicon,
  description:
    getSetting('SITE_DESCRIPTION') ||
    '清醒地记录，安静地折腾。',
  keywords: getSetting('SITE_KEYWORDS') || '',
  url: getSetting('SITE_URL') || 'https://bmqy.net',
  icp,
  authorName,
  authorBio,
  theme,
  get copyrightYears() {
    const currentYear = new Date().getFullYear();
    return getYearRange(this.since, currentYear);
  },
  get runningDays() {
    return getRunningDays(this.since);
  },
  postsPerPage,
  noticeCategory,
  restful: {
    enable: getSetting('RESTFUL_ENABLE') !== 'false',
    pageSize: restfulPageSize,
    swipers: restfulSwipers,
  },
  google: {
    analyticsId: googleAnalyticsId,
    adsense: googleAdsense,
  },
  contact: {
    qq: getSetting('CONTACT_QQ')?.trim(),
    email: getSetting('CONTACT_EMAIL')?.trim(),
    github: getExternalUrl(getSetting('CONTACT_GITHUB')),
    telegram: getTelegramUrl(contactTelegram),
  },
};
