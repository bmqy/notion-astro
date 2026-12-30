import { getPostSlug, getRestfulPosts, jsonResponse, restfulDisabledResponse } from '@/lib/restful';
import { site } from '@/lib/site';
import type { APIRoute } from 'astro';

export const GET: APIRoute = async () => {
  if (!site.restful.enable) return restfulDisabledResponse();

  const configuredSlugs = new Set(site.restful.swipers.map((slug: string) => slug.toLowerCase()));
  const posts = await getRestfulPosts();
  const results = posts.filter((post) => configuredSlugs.has(getPostSlug(post)));

  return jsonResponse(results);
};
