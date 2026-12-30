import { getRestfulPosts, jsonResponse, restfulDisabledResponse } from '@/lib/restful';
import { site } from '@/lib/site';
import type { APIRoute } from 'astro';

export const GET: APIRoute = async () => {
  if (!site.restful.enable) return restfulDisabledResponse();

  return jsonResponse(await getRestfulPosts());
};
