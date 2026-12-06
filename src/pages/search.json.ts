import { getArticles, categoryName } from '../lib/articles';
export async function GET() {
  const all = await getArticles();
  const data = all.map((a) => ({ u: `/articles/${a.id}/`, t: a.data.title, d: a.data.description, c: categoryName(a.data.category), k: [a.data.keyword, ...a.data.tags].join(' ') }));
  return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
}
