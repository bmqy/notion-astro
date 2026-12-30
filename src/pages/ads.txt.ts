import { site } from '@/lib/site';
import type { APIRoute } from 'astro';

export const GET: APIRoute = () => {
  const adsense = site.google.adsense;

  if (!adsense) {
    return new Response('', { status: 404 });
  }

  return new Response(
    `google.com, ${adsense.publisherId}, ${adsense.relationship}, ${adsense.sellerId}\n`,
    {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
      },
    },
  );
};
