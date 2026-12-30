import { loadPostsFromBucket, type BlogPost, type ContentBucket } from '@/lib/content';
import { env } from 'cloudflare:workers';

type RuntimeEnvironment = {
  CONTENT_BUCKET: ContentBucket;
};

export async function getPosts(): Promise<BlogPost[]> {
  const runtimeEnvironment = env as unknown as RuntimeEnvironment;
  return loadPostsFromBucket(runtimeEnvironment.CONTENT_BUCKET);
}
