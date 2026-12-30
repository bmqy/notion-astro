import { getCategories, getCategoryPath, getPlainTextContent, getPostPath, getTagPath, getTags, sortPosts } from '@/lib/posts';
import { getPosts } from '@/lib/runtime-content';
import { site } from '@/lib/site';
import type { APIRoute } from 'astro';

const maxDescriptionLength = 160;

export const GET: APIRoute = async () => {
  const posts = sortPosts(await getPosts());
  const categories = getCategories(posts);
  const tags = getTags(posts);
  const baseUrl = new URL('/', site.url).toString();

  const postLines = posts.map((post) => {
    const url = new URL(getPostPath(post.data.abbrlink), site.url).toString();
    const description = truncate(post.data.seoDescription || post.data.summary || getPlainTextContent(post), maxDescriptionLength);

    return `- [${post.data.title}](${url})${description ? `: ${description}` : ''}`;
  });

  const categoryLines = categories.map((category) => {
    const url = new URL(getCategoryPath(category), site.url).toString();
    const count = posts.filter((post) => post.data.category === category).length;

    return `- [${category}](${url}): ${count} 篇`;
  });

  const tagLines = tags.map((tag) => {
    const url = new URL(getTagPath(tag), site.url).toString();
    const count = posts.filter((post) => post.data.tags.includes(tag)).length;

    return `- [${tag}](${url}): ${count} 篇`;
  });

  const lines = [
    `# ${site.title}`,
    '',
    `> ${site.description}`,
    '',
    '## 站点信息',
    '',
    `- 站点：[${site.title}](${baseUrl})`,
    `- 作者：${site.authorName}${site.authorBio ? `（${site.authorBio}）` : ''}`,
    `- 语言：zh-CN`,
    `- RSS：[feed.xml](${new URL('/feed.xml', site.url).toString()})`,
    `- Sitemap：[sitemap.xml](${new URL('/sitemap.xml', site.url).toString()})`,
    '',
    '## 文章',
    '',
    ...(postLines.length > 0 ? postLines : ['- 暂无文章']),
    '',
    '## 分类',
    '',
    ...(categoryLines.length > 0 ? categoryLines : ['- 暂无分类']),
    '',
    '## 标签',
    '',
    ...(tagLines.length > 0 ? tagLines : ['- 暂无标签']),
    '',
  ];

  return new Response(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=300',
    },
  });
};

function truncate(value: string, limit: number) {
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > limit ? `${text.slice(0, limit).trimEnd()}…` : text;
}
