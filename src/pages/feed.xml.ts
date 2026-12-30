import { getPostPath, sortPosts } from '@/lib/posts';
import { getPosts } from '@/lib/runtime-content';
import { site } from '@/lib/site';
import rss from '@astrojs/rss';

export async function GET(context: { site: URL }) {
  const posts = sortPosts(await getPosts());

  return rss({
    title: site.title,
    description: site.description,
    site: context.site,
    items: posts.map((post) => ({
      title: post.data.title,
      description: post.data.seoDescription || post.data.summary || post.data.title,
      pubDate: post.data.date,
      link: getPostPath(post.data.abbrlink),
      categories: [post.data.category, ...post.data.tags].filter(Boolean),
      content: post.data.contentHtml,
    })),
  });
}
