import {
  formatDate,
  getCategories,
  getPlainTextContent,
  getPopularTags,
  getPostPath,
  sortPosts,
  type BlogPost,
} from '@/lib/posts';
import { site } from '@/lib/site';

export type AgentSourceReference = {
  title: string;
  url: string;
  abbrlink: string;
  category: string;
  date: string;
  summary?: string;
};

export type AgentToolDefinition = {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type AgentToolExecutionResult = {
  content: string;
  sources: AgentSourceReference[];
};

const MAX_POST_CONTENT_CHARS = 7000;

export const AGENT_TOOLS: AgentToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'search_posts',
      description: '按关键词、分类或标签检索博客站内文章，返回匹配的文章标题、链接、摘要与正文命中片段。',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: '搜索关键词，可用空格分隔多个词，例如 "Astro Cloudflare" 或 "哪吒面板"',
          },
          category: {
            type: 'string',
            description: '可选，按分类精确筛选',
          },
          tag: {
            type: 'string',
            description: '可选，按标签筛选',
          },
          limit: {
            type: 'integer',
            description: '返回条数，默认 6，最多 10',
          },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_post_content',
      description: '读取指定博客文章的详细正文内容，用于回答文章细节问题或总结文章。',
      parameters: {
        type: 'object',
        properties: {
          abbrlink: {
            type: 'string',
            description: '文章的 abbrlink 编号（如 "2915"），优先使用此字段',
          },
          title: {
            type: 'string',
            description: '当不知道 abbrlink 时，可通过文章标题模糊定位',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_recent_posts',
      description: '获取博客最新发布的文章列表，适合回答“最近写了什么”“有哪些新文章”等问题。',
      parameters: {
        type: 'object',
        properties: {
          limit: {
            type: 'integer',
            description: '返回文章数量，默认 8，最多 15',
          },
          category: {
            type: 'string',
            description: '可选，仅查看指定分类下的最新文章',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_blog_overview',
      description: '获取博客整体信息，包括站点简介、作者信息、总文章数、全部分类和热门标签统计。',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
];

function normalize(value: string) {
  return value.trim().toLocaleLowerCase('zh-CN');
}

function splitKeywords(query: string) {
  return query
    .trim()
    .split(/[\s,，、/]+/)
    .map((token) => normalize(token))
    .filter((token) => token.length > 0)
    .slice(0, 8);
}

function toSourceReference(post: BlogPost): AgentSourceReference {
  return {
    title: post.data.title,
    url: getPostPath(post.data.abbrlink),
    abbrlink: post.data.abbrlink,
    category: post.data.category,
    date: formatDate(post.data.date),
    summary: post.data.summary || post.data.seoDescription || undefined,
  };
}

function buildExcerpt(text: string, tokens: string[], maxLength = 220) {
  if (!text) return '';
  const normalizedText = normalize(text);
  let firstMatch = -1;

  for (const token of tokens) {
    const index = normalizedText.indexOf(token);
    if (index >= 0 && (firstMatch < 0 || index < firstMatch)) {
      firstMatch = index;
    }
  }

  if (firstMatch < 0 || text.length <= maxLength) {
    return text.slice(0, maxLength) + (text.length > maxLength ? '…' : '');
  }

  const start = Math.max(0, firstMatch - 60);
  const end = Math.min(text.length, start + maxLength);
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

export function searchBlogPosts(
  posts: BlogPost[],
  options: { query?: string; category?: string; tag?: string; limit?: number },
) {
  const sorted = sortPosts(posts);
  const limit = Math.min(Math.max(Number(options.limit) || 6, 1), 10);
  const categoryFilter = normalize(options.category || '');
  const tagFilter = normalize(options.tag || '');
  const rawQuery = (options.query || '').trim();
  const normalizedQuery = normalize(rawQuery);
  const tokens = splitKeywords(rawQuery);

  const scored: Array<{ post: BlogPost; score: number; excerpt: string }> = [];

  for (const post of sorted) {
    if (categoryFilter && normalize(post.data.category) !== categoryFilter) continue;
    if (tagFilter && !post.data.tags.some((tag) => normalize(tag).includes(tagFilter))) continue;

    const title = normalize(post.data.title);
    const summary = normalize(post.data.summary || post.data.seoDescription || '');
    const category = normalize(post.data.category);
    const tagsText = normalize(post.data.tags.join(' '));
    const plainText = getPlainTextContent(post);
    const body = normalize(plainText);

    if (tokens.length === 0) {
      scored.push({
        post,
        score: 1,
        excerpt: buildExcerpt(post.data.summary || plainText, [], 180),
      });
      continue;
    }

    let score = 0;
    if (normalizedQuery && title.includes(normalizedQuery)) score += 18;
    if (normalizedQuery && summary.includes(normalizedQuery)) score += 10;
    if (normalizedQuery && tagsText.includes(normalizedQuery)) score += 9;
    if (normalizedQuery && body.includes(normalizedQuery)) score += 6;

    let matchedTokenCount = 0;
    for (const token of tokens) {
      let tokenHit = false;
      if (title.includes(token)) {
        score += 10;
        tokenHit = true;
      }
      if (tagsText.includes(token)) {
        score += 7;
        tokenHit = true;
      }
      if (category.includes(token)) {
        score += 6;
        tokenHit = true;
      }
      if (summary.includes(token)) {
        score += 5;
        tokenHit = true;
      }
      if (body.includes(token)) {
        score += 3;
        tokenHit = true;
      }
      if (tokenHit) matchedTokenCount += 1;
    }

    if (matchedTokenCount === tokens.length && tokens.length > 1) {
      score += 8;
    }

    if (score > 0) {
      scored.push({
        post,
        score,
        excerpt: buildExcerpt(plainText || post.data.summary || '', tokens, 220),
      });
    }
  }

  scored.sort((left, right) => right.score - left.score);
  return scored.slice(0, limit);
}

export function findPostByRef(posts: BlogPost[], abbrlink?: string, title?: string) {
  const normalizedAbbrlink = normalize(abbrlink || '');
  if (normalizedAbbrlink) {
    const exact = posts.find(
      (post) =>
        normalize(post.data.abbrlink) === normalizedAbbrlink ||
        normalize(post.data.slug) === normalizedAbbrlink,
    );
    if (exact) return exact;
  }

  const normalizedTitle = normalize(title || '');
  if (normalizedTitle) {
    const exactTitle = posts.find((post) => normalize(post.data.title) === normalizedTitle);
    if (exactTitle) return exactTitle;

    const partialTitle = posts.find((post) => normalize(post.data.title).includes(normalizedTitle));
    if (partialTitle) return partialTitle;
  }

  return undefined;
}

export function formatPostForPrompt(post: BlogPost, maxChars = MAX_POST_CONTENT_CHARS) {
  const plainText = getPlainTextContent(post);
  const truncated = plainText.length > maxChars;
  const content = truncated ? `${plainText.slice(0, maxChars)}\n\n[正文过长，已截断]` : plainText;

  return {
    title: post.data.title,
    abbrlink: post.data.abbrlink,
    url: getPostPath(post.data.abbrlink),
    date: formatDate(post.data.date),
    category: post.data.category,
    tags: post.data.tags,
    summary: post.data.summary || post.data.seoDescription || '',
    content,
  };
}

export function describeToolCall(name: string, rawArgs: string) {
  let parsed: Record<string, unknown> = {};
  try {
    parsed = rawArgs ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};
  } catch {
    parsed = {};
  }

  switch (name) {
    case 'search_posts': {
      const query = typeof parsed.query === 'string' ? parsed.query.trim() : '';
      return query ? `正在检索站内文章：${query}` : '正在检索站内文章…';
    }
    case 'get_post_content': {
      const target =
        (typeof parsed.title === 'string' && parsed.title.trim()) ||
        (typeof parsed.abbrlink === 'string' && `#${parsed.abbrlink.trim()}`) ||
        '';
      return target ? `正在阅读文章：${target}` : '正在读取文章正文…';
    }
    case 'list_recent_posts': {
      const category = typeof parsed.category === 'string' ? parsed.category.trim() : '';
      return category ? `正在查看「${category}」分类的最新文章…` : '正在查看最新发布的文章…';
    }
    case 'get_blog_overview':
      return '正在查看博客站点概览…';
    default:
      return '正在查询站内资料…';
  }
}

export function executeAgentTool(posts: BlogPost[], name: string, rawArgs: string): AgentToolExecutionResult {
  let args: Record<string, unknown> = {};
  try {
    args = rawArgs ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};
  } catch {
    return {
      content: JSON.stringify({ error: '工具参数不是合法的 JSON' }),
      sources: [],
    };
  }

  switch (name) {
    case 'search_posts': {
      const results = searchBlogPosts(posts, {
        query: typeof args.query === 'string' ? args.query : '',
        category: typeof args.category === 'string' ? args.category : undefined,
        tag: typeof args.tag === 'string' ? args.tag : undefined,
        limit: typeof args.limit === 'number' ? args.limit : undefined,
      });

      const sources = results.map((item) => toSourceReference(item.post));
      return {
        sources,
        content: JSON.stringify({
          totalMatched: results.length,
          posts: results.map((item) => ({
            title: item.post.data.title,
            abbrlink: item.post.data.abbrlink,
            url: getPostPath(item.post.data.abbrlink),
            date: formatDate(item.post.data.date),
            category: item.post.data.category,
            tags: item.post.data.tags,
            summary: item.post.data.summary || item.post.data.seoDescription || '',
            excerpt: item.excerpt,
          })),
        }),
      };
    }

    case 'get_post_content': {
      const post = findPostByRef(
        posts,
        typeof args.abbrlink === 'string' ? args.abbrlink : undefined,
        typeof args.title === 'string' ? args.title : undefined,
      );

      if (!post) {
        return {
          sources: [],
          content: JSON.stringify({ error: '未找到对应的文章，请尝试先使用 search_posts 搜索。' }),
        };
      }

      return {
        sources: [toSourceReference(post)],
        content: JSON.stringify(formatPostForPrompt(post)),
      };
    }

    case 'list_recent_posts': {
      const limit = Math.min(Math.max(Number(args.limit) || 8, 1), 15);
      const categoryFilter = normalize(typeof args.category === 'string' ? args.category : '');
      const sorted = sortPosts(posts).filter((post) =>
        categoryFilter ? normalize(post.data.category) === categoryFilter : true,
      );
      const picked = sorted.slice(0, limit);

      return {
        sources: picked.slice(0, 6).map(toSourceReference),
        content: JSON.stringify({
          total: sorted.length,
          posts: picked.map((post) => ({
            title: post.data.title,
            abbrlink: post.data.abbrlink,
            url: getPostPath(post.data.abbrlink),
            date: formatDate(post.data.date),
            category: post.data.category,
            tags: post.data.tags,
            summary: post.data.summary || post.data.seoDescription || '',
          })),
        }),
      };
    }

    case 'get_blog_overview': {
      const categories = getCategories(posts).map((category) => ({
        name: category,
        count: posts.filter((post) => post.data.category === category).length,
      }));

      return {
        sources: [],
        content: JSON.stringify({
          title: site.title,
          description: site.description,
          url: site.url,
          author: site.authorName,
          authorBio: site.authorBio,
          runningDays: site.runningDays,
          totalPosts: posts.length,
          categories,
          popularTags: getPopularTags(posts, 20),
        }),
      };
    }

    default:
      return {
        sources: [],
        content: JSON.stringify({ error: `未知工具: ${name}` }),
      };
  }
}

export function buildFallbackContext(posts: BlogPost[], userQuery: string, currentPost?: BlogPost) {
  const sections: string[] = [];
  const sources: AgentSourceReference[] = [];

  if (currentPost) {
    sources.push(toSourceReference(currentPost));
    const formatted = formatPostForPrompt(currentPost, 4500);
    sections.push(
      `【当前用户正在阅读的文章】\n标题：${formatted.title}\n链接：${formatted.url}\n分类：${formatted.category}\n标签：${formatted.tags.join('、')}\n正文：\n${formatted.content}`,
    );
  }

  const matched = searchBlogPosts(posts, { query: userQuery, limit: 5 });
  if (matched.length > 0) {
    const listText = matched
      .map((item, index) => {
        const ref = toSourceReference(item.post);
        if (!sources.some((existing) => existing.abbrlink === ref.abbrlink)) {
          sources.push(ref);
        }
        return `${index + 1}. 《${ref.title}》(${ref.url}) | 分类：${ref.category} | 日期：${ref.date}\n摘要/片段：${item.excerpt}`;
      })
      .join('\n\n');
    sections.push(`【站内检索到的相关文章】\n${listText}`);
  } else {
    const recent = sortPosts(posts).slice(0, 6);
    const listText = recent
      .map((post, index) => `${index + 1}. 《${post.data.title}》(${getPostPath(post.data.abbrlink)}) | ${post.data.category}`)
      .join('\n');
    sections.push(`【博客最新文章】\n${listText}`);
  }

  return {
    contextText: sections.join('\n\n'),
    sources,
  };
}
