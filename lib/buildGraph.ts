import { source } from '@/lib/source';
import { slugify } from '@/lib/slugify';
import type { Graph } from '@/components/graph/types';
import type { InferPageType } from 'fumadocs-core/source';

type Page = InferPageType<typeof source>;

const HOVER_PREVIEW_LENGTH = 800;

function normalizeSlug(slug: string): string {
  return slugify(decodeURI(slug));
}

function buildSlugToUrlLookupMap(pages: Page[]): Map<string, string> {
  const slugToUrlLookupMap = new Map<string, string>();
  for (const page of pages) {
    slugToUrlLookupMap.set(normalizeSlug(page.url), page.url);
    const lastSlugSegment = page.slugs.at(-1);
    if (lastSlugSegment)
      slugToUrlLookupMap.set(normalizeSlug(lastSlugSegment), page.url);
    slugToUrlLookupMap.set(normalizeSlug(page.slugs.join('/')), page.url);
  }
  return slugToUrlLookupMap;
}

function resolveWikilinkReference(
  rawHref: string,
  slugToUrlLookupMap: Map<string, string>,
): string | undefined {
  const cleaned = rawHref.startsWith('./') ? rawHref.slice(2) : rawHref;
  const hrefWithoutExtension = cleaned.replace(/\.mdx?$/, '');
  return (
    slugToUrlLookupMap.get(normalizeSlug(hrefWithoutExtension)) ??
    slugToUrlLookupMap.get(normalizeSlug(cleaned)) ??
    slugToUrlLookupMap.get(normalizeSlug(rawHref))
  );
}

// The processed markdown is exported when the collection is compiled, so
// previews come from memory instead of 400+ file reads per graph request.
// Drop the artifacts that processing adds: heading anchors, <mark> tags, and
// hard-break markers.
function toHoverPreview(markdown: string): string {
  return markdown
    .split('\n')
    .map((line) =>
      line
        .replace(/^(#{1,6}\s+.*?)\s*\[#[^\]]*\]\s*$/, '$1')
        .replace(/<\/?mark>/g, '')
        .replace(/\\$/, ''),
    )
    .join('\n')
    .trim()
    .slice(0, HOVER_PREVIEW_LENGTH);
}

async function readHoverPreviewContent(page: Page): Promise<string> {
  try {
    return toHoverPreview(await page.data.getText('processed'));
  } catch {
    return page.data.description ?? '';
  }
}

export async function buildGraph(): Promise<Graph> {
  const pages = source.getPages();
  const slugToUrlLookupMap = buildSlugToUrlLookupMap(pages);
  const previews = await Promise.all(pages.map(readHoverPreviewContent));
  const graph: Graph = { links: [], nodes: [] };

  for (const [index, page] of pages.entries()) {
    graph.nodes.push({
      id: page.url,
      url: page.url,
      text: page.data.title ?? page.slugs.at(-1) ?? '',
      description: page.data.description,
      content: previews[index],
    });

    const { extractedReferences = [] } = page.data;
    for (const reference of extractedReferences) {
      const targetUrl = resolveWikilinkReference(
        reference.href,
        slugToUrlLookupMap,
      );
      if (targetUrl) graph.links.push({ source: page.url, target: targetUrl });
    }
  }

  return graph;
}
