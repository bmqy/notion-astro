import type { BlogPost } from '@/lib/content';

export type { BlogPost } from '@/lib/content';

const wordCountCache = new WeakMap<BlogPost, number>();

export function sortPosts(posts: BlogPost[]) {
  return [...posts].sort((left, right) => {
    const leftAbbrlink = left.data.abbrlink.trim();
    const rightAbbrlink = right.data.abbrlink.trim();
    const leftNumber = Number(leftAbbrlink);
    const rightNumber = Number(rightAbbrlink);

    if (leftAbbrlink && rightAbbrlink && Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
      return rightNumber - leftNumber;
    }

    return rightAbbrlink.localeCompare(leftAbbrlink, 'zh-CN', { numeric: true, sensitivity: 'base' });
  });
}

export function formatDate(date: Date) {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date);
}

export function formatFullDate(date: Date) {
  const year = String(date.getFullYear()).slice(-2);
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const weekday = new Intl.DateTimeFormat('zh-CN', { weekday: 'long' }).format(date);

  return `${year} 年 ${month} 月 ${day} 日 ${weekday}`;
}

export function isPostEdited(post: BlogPost) {
  return Boolean(post.data.updatedAt);
}

export function getWordCount(post: BlogPost) {
  const cached = wordCountCache.get(post);
  if (cached !== undefined) return cached;

  const source = [post.data.title, post.data.summary, post.data.seoDescription, post.data.contentHtml].filter(Boolean).join(' ');
  const text = source.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) {
    wordCountCache.set(post, 0);
    return 0;
  }

  const words = text.match(/[A-Za-z0-9]+/g)?.length ?? 0;
  const characters = text.replace(/[\s\p{Punctuation}\p{Symbol}]/gu, '').length;
  const count = Math.max(words, characters);
  wordCountCache.set(post, count);
  return count;
}

export function getReadingMinutes(post: BlogPost) {
  return Math.max(1, Math.ceil(getWordCount(post) / 220));
}

export function getTotalWordCount(posts: BlogPost[]) {
  return posts.reduce((total, post) => total + getWordCount(post), 0);
}

export function getPlainTextContent(post: BlogPost) {
  const source = post.data.contentHtml || post.data.summary || post.data.seoDescription || '';

  return source
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function getRandomItem<T>(items: T[]) {
  return items.length > 0 ? items[Math.floor(Math.random() * items.length)] : undefined;
}

export function getCategories(posts: BlogPost[]) {
  return [...new Set(posts.map((post) => post.data.category))].sort((left, right) =>
    left.localeCompare(right, 'zh-CN'),
  );
}

export function getTags(posts: BlogPost[]) {
  return [...new Set(posts.flatMap((post) => post.data.tags).filter(Boolean))].sort((left, right) =>
    left.localeCompare(right, 'zh-CN'),
  );
}

export function getPopularTags(posts: BlogPost[], limit = 18) {
  const tagCounts = posts.reduce((counts, post) => {
    for (const tag of post.data.tags) {
      if (!tag) continue;
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }

    return counts;
  }, new Map<string, number>());

  return [...tagCounts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((left, right) => right.count - left.count || left.tag.localeCompare(right.tag, 'zh-CN'))
    .slice(0, limit);
}

export function getTotalPages(totalItems: number, pageSize: number) {
  return Math.max(1, Math.ceil(totalItems / pageSize));
}

export function getPageItems<T>(items: T[], page: number, pageSize: number) {
  const start = (page - 1) * pageSize;
  return items.slice(start, start + pageSize);
}

export function encodeSegment(value: string) {
  return encodeURIComponent(value);
}

export function getPostPath(abbrlink: string) {
  return `/${encodeSegment(abbrlink)}.html`;
}

export function getCategoryPath(category: string) {
  return `/category/${encodeSegment(category)}/`;
}

export function getTagPath(tag: string) {
  return `/tag/${encodeSegment(tag)}/`;
}
