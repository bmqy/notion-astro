import { sortPosts, type BlogPost } from '@/lib/posts';
import { getPosts } from '@/lib/runtime-content';
import { site } from '@/lib/site';

export async function getRestfulPosts() {
  return sortPosts(await getPosts());
}

export function getRestfulPage(value: string | undefined) {
  const page = Number.parseInt(value || '', 10);
  return Number.isFinite(page) && page > 0 ? page : 1;
}

export function getRestfulPageItems(posts: BlogPost[], page: number) {
  const start = (page - 1) * site.restful.pageSize;
  return posts.slice(start, start + site.restful.pageSize);
}

export function restfulDisabledResponse() {
  return new Response('未启用restful api', { status: 403 });
}

export function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json;charset=utf-8',
    },
  });
}

export function getPostSlug(post: BlogPost) {
  return post.data.slug.trim().toLowerCase();
}
