import { inflateSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_PAGE_PX, pageSize, placePage, svgToPdf, svgsToPdf, setTextInHelvetica } from './pdf';

/** What jsdom lacks and svg2pdf.js asks every element for. */
beforeEach(() => {
  (SVGElement.prototype as unknown as { getBBox: () => object }).getBBox = () => ({
    x: 0,
    y: 0,
    width: 50,
    height: 20,
  });
});

function svgOf(width: number, height: number, inner = '', viewBox = true): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  if (viewBox) svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.innerHTML = inner;
  document.body.appendChild(svg);
  return svg;
}

/** The raw PDF as text: enough to count pages and read the page box and the fonts, which are not compressed. */
async function inspect(blob: Blob) {
  const text = new TextDecoder('latin1').decode(await blob.arrayBuffer());
  const box = text.match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/);
  return {
    text,
    pages: (text.match(/\/Type \/Page\b/g) ?? []).length,
    width: Number(box?.[1]),
    height: Number(box?.[2]),
  };
}

describe('pageSize', () => {
  it('is the size of the content when it fits', () => {
    expect(pageSize(800, 600)).toEqual({ width: 800, height: 600 });
    expect(pageSize(MAX_PAGE_PX, 100)).toEqual({ width: MAX_PAGE_PX, height: 100 });
  });

  it('scales the content down uniformly when the longer side is above the PDF page limit', () => {
    const wide = pageSize(MAX_PAGE_PX * 2, MAX_PAGE_PX);
    expect(wide).toEqual({ width: MAX_PAGE_PX, height: MAX_PAGE_PX / 2 });

    const tall = pageSize(1000, 100_000);
    expect(tall.height).toBe(MAX_PAGE_PX);
    expect(tall.width / tall.height).toBeCloseTo(1000 / 100_000, 10);
  });

  it('limits a page to the 14,400 points Acrobat opens', () => {
    expect(MAX_PAGE_PX * 0.75).toBe(14_400);
  });
});

describe('setTextInHelvetica', () => {
  it('sets every text and tspan in Helvetica and leaves other elements alone', () => {
    const svg = svgOf(
      100,
      100,
      '<g font-family="Nunito"><text font-family="Virgil">a<tspan font-family="Nunito">b</tspan></text><rect/></g>',
    );

    setTextInHelvetica(svg);

    expect(svg.querySelector('text')?.getAttribute('font-family')).toBe('helvetica');
    expect(svg.querySelector('tspan')?.getAttribute('font-family')).toBe('helvetica');
    expect(svg.querySelector('g')?.getAttribute('font-family')).toBe('Nunito');
    expect(svg.querySelector('rect')?.hasAttribute('font-family')).toBe(false);
  });
});

describe('svgToPdf', () => {
  const content =
    '<rect x="10" y="10" width="50" height="30" fill="#ff0000"/>' +
    '<text x="20" y="80" font-family="Nunito" font-size="16">Hello PDF</text>';

  it('makes a PDF with exactly one page', async () => {
    const blob = await svgToPdf(svgOf(400, 200, content));

    expect(blob.type).toBe('application/pdf');
    const pdf = await inspect(blob);
    expect(pdf.text.startsWith('%PDF-')).toBe(true);
    expect(pdf.pages).toBe(1);
  });

  it('sizes the page to the content: pixels become points at 0.75', async () => {
    const pdf = await inspect(await svgToPdf(svgOf(400, 200, content)));

    expect(pdf.width).toBeCloseTo(300, 1);
    expect(pdf.height).toBeCloseTo(150, 1);
  });

  it('scales a board that is larger than a PDF page down to the page limit', async () => {
    const pdf = await inspect(await svgToPdf(svgOf(60_000, 3_000, content)));

    expect(pdf.width).toBeCloseTo(14_400, 0);
    expect(pdf.height).toBeCloseTo(720, 0);
    expect(pdf.pages).toBe(1);
  });

  it('sets the text in the built-in Helvetica, not in a font it would have to embed', async () => {
    const pdf = await inspect(await svgToPdf(svgOf(400, 200, content)));

    expect(pdf.text).toContain('/BaseFont /Helvetica');
    expect(pdf.text).not.toContain('Nunito');
  });

  it('takes the page size from width and height when the SVG has no viewBox', async () => {
    const pdf = await inspect(await svgToPdf(svgOf(400, 200, content, false)));

    expect(pdf.width).toBeCloseTo(300, 1);
  });
});

describe('placePage', () => {
  it('makes the page as large as the content when the format is fit, with a band above it for a title', () => {
    const plain = placePage({ width: 400, height: 200 }, false);
    const titled = placePage({ width: 400, height: 200 }, true);

    expect(plain.page).toEqual({ width: 400, height: 200 });
    expect(plain.content).toEqual({ x: 0, y: 0, width: 400, height: 200 });
    expect(titled.page.height).toBeGreaterThan(200);
    expect(titled.content.y).toBeGreaterThan(0);
  });

  it('gives A4 and Letter their sizes, portrait for content that is higher than wide and landscape otherwise', () => {
    const tall = placePage({ width: 100, height: 300 }, false, { format: 'a4' });
    const wide = placePage({ width: 300, height: 100 }, false, { format: 'a4' });
    const letter = placePage({ width: 100, height: 300 }, false, { format: 'letter' });

    expect(tall.page.width).toBeCloseTo(793.7, 1);
    expect(tall.page.height).toBeCloseTo(1122.52, 1);
    expect(tall.orientation).toBe('portrait');
    expect(wide.page.width).toBeCloseTo(1122.52, 1);
    expect(wide.orientation).toBe('landscape');
    expect(letter.page).toEqual({ width: 816, height: 1056 });
  });

  it('turns the page the way it is told, whatever the content', () => {
    const forced = placePage({ width: 300, height: 100 }, false, {
      format: 'a4',
      orientation: 'portrait',
    });

    expect(forced.orientation).toBe('portrait');
    expect(forced.page.height).toBeGreaterThan(forced.page.width);
  });

  it('scales the content to the largest size inside the margins and centers it', () => {
    const placed = placePage({ width: 100, height: 100 }, false, { format: 'a4' });

    expect(placed.content.width).toBeCloseTo(placed.content.height, 5);
    expect(placed.content.x).toBeCloseTo(38, 5); // the width is the limit: it fills the box
    expect(placed.content.y).toBeGreaterThan(38); // and is centered in the height
    expect(placed.content.x + placed.content.width).toBeCloseTo(placed.page.width - 38, 5);
  });
});

describe('the comments appendix (#733)', () => {
  const appendix = {
    title: 'Comments',
    sections: [
      {
        heading: 'Open',
        threads: [
          {
            where: 'On Sticky',
            messages: [{ author: 'Ann', date: 'today', text: 'Why this one?' }],
          },
        ],
      },
      {
        heading: 'Resolved',
        threads: [
          {
            where: 'On a point of the board',
            resolvedBy: 'Resolved by Bob',
            messages: [{ author: 'Bob', date: 'today', text: 'Done' }],
          },
        ],
      },
    ],
  };

  it('adds an A4 page of text after the board and a bookmark for it', async () => {
    const content = '<rect x="0" y="0" width="100" height="50" fill="red"/>';

    const result = await inspect(
      await svgsToPdf([{ svg: svgOf(400, 200, content) }], {}, appendix),
    );

    expect(result.pages).toBe(2);
    expect(result.text).toContain('/Title (Comments)');
  });

  it('starts a new page when the text is longer than one', async () => {
    const long = {
      ...appendix,
      sections: [
        {
          heading: 'Open',
          threads: Array.from({ length: 60 }, (_, index) => ({
            where: `On element ${index}`,
            messages: [{ author: 'Ann', date: 'today', text: 'A comment. '.repeat(20) }],
          })),
        },
      ],
    };

    const result = await inspect(await svgsToPdf([{ svg: svgOf(400, 200) }], {}, long));

    expect(result.pages).toBeGreaterThan(3);
  });

  it('adds nothing without an appendix', async () => {
    expect((await inspect(await svgsToPdf([{ svg: svgOf(400, 200) }], {}, null))).pages).toBe(1);
  });
});

describe('the agenda page (#849)', () => {
  const cover = {
    title: 'Agenda',
    lines: [
      { text: '1. Intro', bold: true },
      { text: 'Planned 5 min, spent 4 min', indent: 12 },
    ],
  };

  it('is the first page, A4 portrait, with a bookmark, before the board', async () => {
    const result = await inspect(
      await svgsToPdf([{ svg: svgOf(400, 200), title: 'Frame' }], {}, null, cover),
    );

    expect(result.pages).toBe(2);
    expect(result.width).toBeCloseTo(595, 0); // A4: 794 px, 595 points
    expect(result.height).toBeCloseTo(842, 0);
    expect(result.text.indexOf('/Title (Agenda)')).toBeGreaterThan(-1);
    expect(result.text).toContain('/Title (Frame)');
  });

  it('runs on to another page when it is long, and comes before an appendix too', async () => {
    const long = {
      title: 'Agenda',
      lines: Array.from({ length: 80 }, (_, index) => ({ text: `${index + 1}. An item` })),
    };
    const appendix = { title: 'Comments', sections: [] };

    const result = await inspect(await svgsToPdf([{ svg: svgOf(400, 200) }], {}, appendix, long));

    expect(result.pages).toBe(4); // two of agenda, the board, the appendix
  });
});

describe('svgsToPdf', () => {
  const content = '<rect x="10" y="10" width="50" height="30" fill="#ff0000"/>';

  it('makes one page per entry, each with a title that is text in the page', async () => {
    const blob = await svgsToPdf([
      { svg: svgOf(400, 200, content), title: 'First frame' },
      { svg: svgOf(300, 300, content), title: 'Second frame' },
      { svg: svgOf(200, 400, content), title: 'Third frame' },
    ]);

    const pdf = await inspect(blob);
    expect(pdf.pages).toBe(3);
    // Each title is a line on its page (a compressed stream) and a bookmark in the document's outline (readable in the file).
    expect(pdf.text).toContain('/Title (First frame)');
    expect(pdf.text).toContain('/Title (Third frame)');
  });

  it('gives every page of a fixed format the same size', async () => {
    const pdf = await inspect(
      await svgsToPdf([{ svg: svgOf(400, 200, content) }, { svg: svgOf(400, 200, content) }], {
        format: 'letter',
      }),
    );

    expect(pdf.pages).toBe(2);
    expect(pdf.width).toBeCloseTo(792, 0); // 816 px, 792 points
    expect(pdf.height).toBeCloseTo(612, 0); // landscape
  });

  it('refuses a document without a page', async () => {
    await expect(svgsToPdf([])).rejects.toThrow();
  });
});

describe('emoji', () => {
  /** A PNG of one pixel: jsdom draws no canvas, so the drawing is passed in. */
  const PNG =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
  const draw = vi.fn((_emoji: string, _color: string) => ({
    href: PNG,
    advance: 1,
    left: 0,
    ascent: 0.8,
    width: 1,
    height: 1,
  }));

  beforeEach(() => {
    draw.mockClear();
    // jsdom loads no images, and svg2pdf.js asks one for its size.
    vi.stubGlobal(
      'Image',
      class {
        width = 1;
        height = 1;
        onload: (() => void) | null = null;
        set src(_value: string) {
          queueMicrotask(() => this.onload?.());
        }
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  /** Everything in the file, with the compressed streams unpacked. */
  async function unpacked(blob: Blob): Promise<string> {
    const raw = Buffer.from(await blob.arrayBuffer()).toString('latin1');
    const streams = [...raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].map(([, data]) => {
      try {
        return inflateSync(Buffer.from(data ?? '', 'latin1')).toString('latin1');
      } catch {
        return '';
      }
    });
    return [raw, ...streams].join('\n');
  }

  const images = (pdf: string) => (pdf.match(/\/Subtype \/Image/g) ?? []).length;
  const line = (text: string) =>
    `<g transform="rotate(30 50 50)"><text x="0" y="20" font-size="16" fill="#1e1e1e" style="white-space: pre;">${text}</text></g>`;
  const make = async (svgs: string[], title?: string) =>
    unpacked(
      await svgsToPdf(
        svgs.map((inner) => ({ svg: svgOf(400, 200, inner), title })),
        {},
        null,
        null,
        draw,
      ),
    );

  it('draws an emoji as a picture and keeps the words around it as text', async () => {
    const pdf = await make([line('Hello 😀 world')]);

    expect(pdf).toContain('(Hello ) Tj');
    expect(pdf).toContain('( world) Tj');
    expect(pdf).not.toContain('Ø=Þ');
    expect(images(pdf)).toBeGreaterThan(0);
  });

  it('stores an emoji used often once, also on several pages', async () => {
    const once = await make([line('😀')]);
    const often = await make([line('😀 a 😀') + line('😀'), line('😀')]);

    expect(images(often)).toBe(images(once));
    expect(draw).toHaveBeenCalledTimes(2); // once per export
  });

  it('does not draw anything for a text without emoji', async () => {
    const pdf = await make([line('Hello world © 2027')]);

    expect(draw).not.toHaveBeenCalled();
    expect(images(pdf)).toBe(0);
    expect(pdf).toContain('(Hello world © 2027) Tj');
  });

  it('draws the emoji of a page title and leaves it out of the bookmark', async () => {
    const pdf = await make([''], 'Mood 🚀');

    expect(pdf).toContain('/Title (Mood)');
    expect(pdf).toContain('(Mood ) Tj');
    expect(images(pdf)).toBeGreaterThan(0);
  });

  /** Where the streams put a run of text, in points from the left. */
  const textX = (pdf: string, words: string) => {
    const before = pdf.slice(0, pdf.indexOf(`(${words}) Tj`));
    return Number([...before.matchAll(/([\d.]+) [\d.]+ Td/g)].at(-1)?.[1]);
  };
  /** The picture of a title: `width 0 0 height x y cm`. */
  const titlePicture = (pdf: string) => {
    const found = pdf.match(/([\d.]+) 0\.? 0\.? [\d.]+ ([\d.]+) [\d.]+ cm\s+\/I\d+ Do/);
    return { width: Number(found?.[1]), x: Number(found?.[2]) };
  };
  /** The picture in the board's SVG, which svg2pdf.js places with a matrix of its own: `size 0 0 size x y cm`. */
  const boardPicture = (pdf: string) =>
    Number(pdf.match(/20\. 0\. 0\. 20\. ([\d.]+) [\d.]+ cm/)?.[1]);

  it('places the emoji and the words of a page title one after the other', async () => {
    const pdf = await make([''], 'My long frame 🚀 name');
    // "My long frame " is 7.04 em of Helvetica-Bold: at 14 pt, after a margin of 8 px (6 pt).
    const before = 6 + 14 * 7.04;
    const picture = titlePicture(pdf);

    expect(picture.x).toBeCloseTo(before, 0);
    expect(picture.width).toBeCloseTo(14, 1); // the picture of the stub is one font size wide
    expect(textX(pdf, ' name')).toBeCloseTo(before + 14, 0);
  });

  /** The font a run of text is written in: the one set last before it. */
  const fontOf = (pdf: string, words: string) => {
    const before = pdf.slice(0, pdf.indexOf(`(${words}) Tj`));
    const key = [...before.matchAll(/\/(F\d+) [\d.]+ Tf/g)].at(-1)?.[1];
    const id = pdf.match(new RegExp(`/${key} (\\d+) 0 R`))?.[1];
    return pdf.match(new RegExp(`(?:^|\\n)${id} 0 obj[\\s\\S]*?/BaseFont /([\\w-]+)`))?.[1];
  };

  it('writes a board text without emoji in the weight it had before emoji were drawn', async () => {
    const words = line('Plain words');

    expect(fontOf(await make([words]), 'Plain words')).toBe('Helvetica');
    expect(fontOf(await make([words], 'Frame'), 'Plain words')).toBe('Helvetica-Bold');
  });

  it('keeps the bookmark of a title without emoji as it is', async () => {
    expect(await make([''], ' Frame ')).toContain('/Title ( Frame )');
  });

  it.each([
    // The widths of "Wide words " in the two fonts, in em, from Adobe's metrics.
    { title: undefined, font: 'Helvetica', em: 5.501 },
    { title: 'Frame', font: 'Helvetica-Bold', em: 5.89 },
  ])('places an emoji after words written in $font', async ({ title, font, em }) => {
    const svg = '<text x="0" y="20" font-size="20">Wide words 🚀 end</text>';

    const pdf = await make([svg], title);

    expect(fontOf(pdf, 'Wide words')).toBe(font);
    // jsPDF knows the widths to two decimals; the two weights are 8 px apart here.
    expect(Math.abs(boardPicture(pdf) - 20 * em)).toBeLessThan(1);
    // The picture of the stub is one font size wide. svg2pdf.js places the words after it with a text matrix.
    const endX = Number(pdf.match(/([\d.]+) [\d.]+ Tm\s+\(end\) Tj/)?.[1]);
    expect(Math.abs(endX - (20 * em + 20))).toBeLessThan(1);
  });

  it('leaves emoji out of the agenda page and the appendix', async () => {
    const appendix = {
      title: 'Comments',
      sections: [
        {
          heading: 'Open',
          threads: [
            { where: 'On a note', messages: [{ author: 'Ada', date: 'today', text: 'Yes 👍🏽' }] },
          ],
        },
      ],
    };
    const agenda = { title: 'Agenda', lines: [{ text: 'Warm up ❤️' }] };

    const pdf = await unpacked(
      await svgsToPdf([{ svg: svgOf(400, 200) }], {}, appendix, agenda, draw),
    );

    expect(pdf).toContain('(Yes ) Tj');
    expect(pdf).toContain('(Warm up ) Tj');
    expect(pdf).not.toMatch(/Ø|þÿ/);
  });
});
