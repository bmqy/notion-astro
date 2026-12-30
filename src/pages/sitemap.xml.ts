import { getCategories, getCategoryPath, getPostPath, getTagPath, getTags, getTotalPages } from '@/lib/posts';
import { getPosts } from '@/lib/runtime-content';
import { site } from '@/lib/site';
import type { APIRoute } from 'astro';

const staticPaths = ['/', '/about/', '/archive/', '/category/', '/friends/', '/tag/'];

export const GET: APIRoute = async () => {
  const posts = await getPosts();
  const categories = getCategories(posts);
  const tags = getTags(posts);
  const paths = [
    ...staticPaths,
    ...posts.map((post) => getPostPath(post.data.abbrlink)),
    ...categories.flatMap((category) => [
      getCategoryPath(category),
      ...Array.from({ length: Math.max(0, getTotalPages(posts.filter((post) => post.data.category === category).length, site.postsPerPage) - 1) }, (_, index) => `${getCategoryPath(category)}${index + 2}/`),
    ]),
    ...tags.flatMap((tag) => [
      getTagPath(tag),
      ...Array.from({ length: Math.max(0, getTotalPages(posts.filter((post) => post.data.tags.includes(tag)).length, site.postsPerPage) - 1) }, (_, index) => `${getTagPath(tag)}${index + 2}/`),
    ]),
    ...Array.from({ length: Math.max(0, getTotalPages(posts.length, site.postsPerPage) - 1) }, (_, index) => `/page/${index + 2}/`),
    ...Array.from({ length: Math.max(0, getTotalPages(posts.length, site.postsPerPage) - 1) }, (_, index) => `/archive/${index + 2}/`),
  ];
  const uniqueUrls = [...new Set(paths.map((path) => new URL(path, site.url).toString()))];
  const body = uniqueUrls.map((url) => `  <url><loc>${escapeXml(url)}</loc></url>`).join('\n');

  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>`,
    {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=300, s-maxage=300',
      },
    },
  );
};

function escapeXml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}
