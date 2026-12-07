import { SITE } from '../site.config.mjs';
export function GET() {
  return new Response(`User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: ${new URL('/sitemap-index.xml', SITE.url).href}\n`);
}
