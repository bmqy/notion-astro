import { getPostSlug, getRestfulPosts, jsonResponse, restfulDisabledResponse } from '@/lib/restful';
import { site } from '@/lib/site';
import type { APIRoute } from 'astro';

export const GET: APIRoute = async ({ params }) => {
  if (!site.restful.enable) return restfulDisabledResponse();

  const posts = await getRestfulPosts();
  const slug = params.slug?.trim().toLowerCase();
  const post = posts.find((item) => getPostSlug(item) === slug);

  if (!post) return jsonResponse({ error: '文章不存在' }, 404);

  return jsonResponse(post);
};
