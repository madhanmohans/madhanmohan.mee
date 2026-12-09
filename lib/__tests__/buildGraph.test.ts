import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockGetPages = vi.fn();
const mockGetText = vi.fn();

vi.mock('@/lib/source', () => ({
  source: {
    getPages: mockGetPages,
  },
}));

function pageData(data: Record<string, unknown> = {}) {
  return { getText: mockGetText, ...data };
}

describe('buildGraph', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('builds a graph from pages with wikilinks', async () => {
    mockGetPages.mockReturnValue([
      {
        url: '/note/page-a',
        slugs: ['page-a'],
        path: 'page-a.md',
        data: pageData({
          title: 'Page A',
          description: 'Desc A',
          extractedReferences: [{ href: 'page-b' }],
        }),
      },
      {
        url: '/note/page-b',
        slugs: ['page-b'],
        path: 'page-b.md',
        data: pageData({
          title: 'Page B',
          description: 'Desc B',
          extractedReferences: [],
        }),
      },
    ]);

    mockGetText.mockResolvedValue('Content.');

    const { buildGraph } = await import('@/lib/buildGraph');
    const graph = await buildGraph();

    expect(graph.nodes).toHaveLength(2);
    expect(graph.links).toHaveLength(1);
    expect(graph.links[0].source).toBe('/note/page-a');
    expect(graph.links[0].target).toBe('/note/page-b');
  });

  it('handles pages without wikilinks', async () => {
    mockGetPages.mockReturnValue([
      {
        url: '/note/solo',
        slugs: ['solo'],
        path: 'solo.md',
        data: pageData({ title: 'Solo', description: 'Just one' }),
      },
    ]);

    mockGetText.mockResolvedValue('Just some content');

    const { buildGraph } = await import('@/lib/buildGraph');
    const graph = await buildGraph();

    expect(graph.nodes).toHaveLength(1);
    expect(graph.links).toHaveLength(0);
  });

  it('handles unresolvable wikilinks gracefully', async () => {
    mockGetPages.mockReturnValue([
      {
        url: '/note/source',
        slugs: ['source'],
        path: 'source.md',
        data: pageData({
          title: 'Source',
          extractedReferences: [{ href: 'nonexistent' }],
          description: 'Fallback',
        }),
      },
    ]);

    mockGetText.mockResolvedValue('Content');

    const { buildGraph } = await import('@/lib/buildGraph');
    const graph = await buildGraph();

    expect(graph.nodes).toHaveLength(1);
    expect(graph.links).toHaveLength(0);
  });

  it('uses description as fallback when processed markdown fails', async () => {
    mockGetPages.mockReturnValue([
      {
        url: '/note/error',
        slugs: ['error'],
        path: 'nonexistent.md',
        data: pageData({
          title: 'Error Page',
          description: 'Fallback desc',
        }),
      },
    ]);

    mockGetText.mockRejectedValue(new Error('Not found'));

    const { buildGraph } = await import('@/lib/buildGraph');
    const graph = await buildGraph();

    expect(graph.nodes).toHaveLength(1);
    expect(graph.nodes[0].content).toBe('Fallback desc');
  });

  it('resolves relative and extension-suffixed references', async () => {
    mockGetPages.mockReturnValue([
      {
        url: '/note/source',
        slugs: ['source'],
        path: 'source.md',
        data: pageData({
          title: 'Source',
          extractedReferences: [
            { href: './target.md' },
            { href: 'nested/deep.mdx' },
            { href: 'Deep' },
          ],
        }),
      },
      {
        url: '/note/target',
        slugs: ['target'],
        path: 'target.md',
        data: pageData({ title: 'T' }),
      },
      {
        url: '/note/nested/deep',
        slugs: ['nested', 'deep'],
        path: 'nested/deep.md',
        data: pageData({ title: 'D' }),
      },
    ]);
    mockGetText.mockResolvedValue('');

    const { buildGraph } = await import('@/lib/buildGraph');
    const graph = await buildGraph();

    expect(graph.links.map((link) => link.target)).toEqual([
      '/note/target',
      '/note/nested/deep',
      '/note/nested/deep',
    ]);
  });

  it('falls back to the slug for missing titles and to empty content', async () => {
    mockGetPages.mockReturnValue([
      {
        url: '/note/untitled',
        slugs: ['untitled'],
        path: 'untitled.md',
        data: pageData(),
      },
      {
        url: '/note',
        slugs: [],
        path: 'index.md',
        data: pageData(),
      },
    ]);
    mockGetText.mockRejectedValue(new Error('ENOENT'));

    const { buildGraph } = await import('@/lib/buildGraph');
    const graph = await buildGraph();

    expect(graph.nodes.map((node) => node.text)).toEqual(['untitled', '']);
    expect(graph.nodes.map((node) => node.content)).toEqual(['', '']);
  });

  it('truncates hover previews', async () => {
    mockGetPages.mockReturnValue([
      {
        url: '/note/long',
        slugs: ['long'],
        path: 'long.md',
        data: pageData({ title: 'L' }),
      },
    ]);
    mockGetText.mockResolvedValue('x'.repeat(2000));

    const { buildGraph } = await import('@/lib/buildGraph');
    const graph = await buildGraph();

    expect(graph.nodes[0].content).toHaveLength(800);
  });

  it('removes processing artifacts from hover previews', async () => {
    mockGetPages.mockReturnValue([
      {
        url: '/note/artifacts',
        slugs: ['artifacts'],
        path: 'artifacts.md',
        data: pageData({ title: 'A' }),
      },
    ]);
    mockGetText.mockResolvedValue(
      '## Section [#section]\n\nSome <mark>highlighted</mark> text\\\n',
    );

    const { buildGraph } = await import('@/lib/buildGraph');
    const graph = await buildGraph();

    expect(graph.nodes[0].content).toBe('## Section\n\nSome highlighted text');
  });

  it('normalizes slugs correctly', () => {
    const normalizeSlug = (slug: string) =>
      decodeURI(slug)
        .toLowerCase()
        .replace(/[`'"!?()[\]{},.:;@#$%^&*~<>]/g, '')
        .replace(/[\s_]+/g, '-')
        .replace(/-{2,}/g, '-')
        .replace(/^-|-$/g, '');

    expect(normalizeSlug('Hello World')).toBe('hello-world');
    expect(normalizeSlug("What's New!")).toBe('whats-new');
    expect(normalizeSlug('Multiple   Spaces')).toBe('multiple-spaces');
    expect(normalizeSlug('Leading---Trailing---')).toBe('leading-trailing');
  });
});
