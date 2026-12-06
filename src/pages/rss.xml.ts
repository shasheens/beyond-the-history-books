import rss from '@astrojs/rss';
import { getArticles } from '../lib/articles';
import { SITE } from '../site.config.mjs';
export async function GET(context: { site: URL }) {
  const all = await getArticles();
  return rss({
    title: SITE.name, description: SITE.description, site: context.site,
    items: all.slice(0, 50).map((a) => ({ title: a.data.title, description: a.data.description, pubDate: a.data.pubDate, link: `/articles/${a.id}/`, categories: [a.data.category, ...a.data.tags] })),
  });
}
