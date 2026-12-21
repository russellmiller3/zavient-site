// Generates https://zavient.com/rss.xml from src/content/essays/*.md on every build.
import { getCollection } from 'astro:content';

const esc = (s) =>
  String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export async function GET() {
  const essays = (await getCollection('essays')).sort((a, b) =>
    b.data.date.localeCompare(a.data.date),
  );
  const items = essays
    .map((e) => {
      const link = `https://zavient.com/essays/${e.id}.html`;
      const pubDate = new Date(`${e.data.date}T12:00:00Z`).toUTCString();
      return [
        '    <item>',
        `      <title>${esc(e.data.title)}</title>`,
        `      <link>${link}</link>`,
        `      <guid>${link}</guid>`,
        `      <pubDate>${pubDate}</pubDate>`,
        `      <description>${esc(e.data.description)}</description>`,
        '    </item>',
      ].join('\n');
    })
    .join('\n');

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0">',
    '  <channel>',
    '    <title>Zavient Essays — Russell Miller</title>',
    '    <link>https://zavient.com/essays.html</link>',
    '    <description>Practical essays on deterministic AI, financial accuracy, and revenue systems.</description>',
    '    <language>en-us</language>',
    items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');

  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
}
