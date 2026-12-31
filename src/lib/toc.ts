export type TocHeading = {
  id: string;
  text: string;
  level: number;
};

const headingPattern = /<h([1-3])([^>]*)>([\s\S]*?)<\/h\1>/gi;
const existingIdPattern = /\bid=["']([^"']+)["']/i;

const namedEntities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

export function buildToc(html: string) {
  const usedSlugs = new Map<string, number>();
  const headings: TocHeading[] = [];

  const contentHtml = html.replace(
    headingPattern,
    (match: string, level: string, attributes: string, inner: string) => {
      const text = extractText(inner);
      if (!text) return match;

      const existingId = existingIdPattern.exec(attributes)?.[1];
      if (existingId) {
        usedSlugs.set(existingId, Math.max(usedSlugs.get(existingId) ?? 1, 1));
      }

      const id = existingId || uniqueSlug(slugify(text), usedSlugs);
      headings.push({ id, text, level: Number(level) });

      if (existingId) return match;

      return `<h${level}${attributes} id="${id}">${inner}</h${level}>`;
    },
  );

  return { contentHtml, headings };
}

function extractText(html: string) {
  return decodeEntities(html.replace(/<[^>]*>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeEntities(value: string) {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower in namedEntities) return namedEntities[lower];

    const code = lower.startsWith('#x')
      ? Number.parseInt(lower.slice(2), 16)
      : lower.startsWith('#')
        ? Number.parseInt(lower.slice(1), 10)
        : Number.NaN;

    return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : match;
  });
}

function slugify(text: string) {
  return text
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

function uniqueSlug(base: string, usedSlugs: Map<string, number>) {
  const slug = base || 'section';
  const count = usedSlugs.get(slug) ?? 0;
  usedSlugs.set(slug, count + 1);

  return count === 0 ? slug : `${slug}-${count + 1}`;
}
