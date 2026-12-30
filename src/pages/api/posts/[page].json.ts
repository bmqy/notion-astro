import { getRestfulPage, getRestfulPageItems, getRestfulPosts, jsonResponse, restfulDisabledResponse } from '@/lib/restful';
import { site } from '@/lib/site';
import type { APIRoute } from 'astro';

export const GET: APIRoute = async ({ params }) => {
  if (!site.restful.enable) return restfulDisabledResponse();

  const posts = await getRestfulPosts();
  const page = getRestfulPage(params.page);
  return jsonResponse(getRestfulPageItems(posts, page));
};
