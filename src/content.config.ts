import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const articles = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/articles' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    keyword: z.string(),
    category: z.enum(['people', 'history', 'mysteries', 'legends', 'lost-places', 'true-crime']),
    tags: z.array(z.string()).default([]),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    image: z
      .object({
        src: z.string(),
        alt: z.string(),
        credit: z.string().optional(),
        creditUrl: z.string().optional(),
        license: z.string().optional(),
      })
      .optional(),
    sources: z.array(z.object({ title: z.string(), url: z.string() })).default([]),
    draft: z.boolean().default(false),
  }),
});

export const collections = { articles };
