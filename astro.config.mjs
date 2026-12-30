import cloudflare from '@astrojs/cloudflare';
import { defineConfig } from 'astro/config';

const site = process.env.SITE_URL || 'https://bmqy.net';

export default defineConfig({
  site,
  output: 'server',
  session: false,
  adapter: cloudflare({ imageService: 'passthrough' }),
});
