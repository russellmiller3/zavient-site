import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';
import { pageSchema } from '../lib/page-schema.mjs';

// One AI-work page = one JSON file in src/content/ai-work. The schema is strict on purpose: these pages are
// written and refreshed by an AI, so a missing source, a missing offer or a malformed field fails the build
// instead of shipping. Keyword fields are for planning and are never rendered.
// The schema itself lives in src/lib/page-schema.mjs, so scripts/check-page.mjs validates against the same one.
const aiwork = defineCollection({
  loader: glob({ pattern: '**/*.json', base: './src/content/ai-work' }),
  schema: pageSchema,
});

// Thought pieces & essays by Russell Miller live in src/content/essays/*.md.
const essays = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/essays' }),
  schema: z.object({
    title: z.string().min(5),
    description: z.string().min(20),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    tag: z.string().min(2),
    readingTime: z.string().min(3),
    takeaway: z.string().min(15),
    question: z.string().min(10).optional(),
  }),
});

export const collections = { aiwork, essays };
