// Excalidraw has no PDF export: the board's SVG export is converted with jsPDF and svg2pdf.js (ADR 0013).
// Both libraries are loaded when a PDF is made, so they are not part of the initial bundle.
import type { jsPDF as JsPdf } from 'jspdf';
import { loadPart } from './load-part';
import {
  drawEmoji,
  hasEmoji,
  placeLine,
  replaceEmoji,
  withoutEmoji,
  type DrawEmoji,
} from './pdf-emoji';

/** jsPDF's `px_scaling` hotfix makes one CSS pixel 0.75 points, the unit of a PDF page. */
const POINTS_PER_PIXEL = 0.75;

/** The largest page Acrobat opens, 14,400 points (200 inches), in pixels. */
export const MAX_PAGE_PX = 14_400 / POINTS_PER_PIXEL;

/**
 * The size of the PDF page for content of this size: the content itself, scaled down uniformly when its
 * longer side is more than a PDF page can be.
 */
export function pageSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, MAX_PAGE_PX / Math.max(width, height));
  return { width: width * scale, height: height * scale };
}

/**
 * Excalidraw's font families are not known to svg2pdf.js, which then falls back to a serif font. The PDF
 * has Helvetica built in, so text is set in it (it carries no font data and looks like the canvas's
 * sans-serif).
 */
export function setTextInHelvetica(svg: SVGSVGElement): void {
  for (const text of svg.querySelectorAll('text, tspan')) {
    text.setAttribute('font-family', 'helvetica');
  }
}

/** A4 and Letter in CSS pixels (96 per inch), portrait. */
const PAGE_FORMATS = {
  a4: { width: 793.7, height: 1122.52 },
  letter: { width: 816, height: 1056 },
} as const;

/** The space around the content of a page of a fixed format, in pixels, and the band for a page's title above it. */
const MARGIN = 38;
const TITLE_BAND = 30;

export interface PdfLayout {
  format?: 'fit' | 'a4' | 'letter';
  orientation?: 'auto' | 'portrait' | 'landscape';
}

export interface PlacedPage {
  /** The page, in pixels. */
  page: { width: number; height: number };
  /** Where the content goes on it, in pixels. */
  content: { x: number; y: number; width: number; height: number };
  orientation: 'portrait' | 'landscape';
}

/**
 * The page for content of a given size and where the content sits on it. `fit` makes the page as large as the content (plus a
 * band for the title, when there is one), scaled down uniformly when a PDF page cannot be that large; A4 and Letter have a margin
 * and the content is scaled, up or down, to the largest size that fits and centered, the page turned the way the content is shaped
 * unless an orientation is given.
 */
export function placePage(
  content: { width: number; height: number },
  withTitle: boolean,
  layout: PdfLayout = {},
): PlacedPage {
  const band = withTitle ? TITLE_BAND : 0;
  const format = layout.format ?? 'fit';
  if (format === 'fit') {
    const page = pageSize(content.width, content.height + band);
    const scale = page.width / content.width;
    return {
      page,
      content: {
        x: 0,
        y: band * scale,
        width: content.width * scale,
        height: content.height * scale,
      },
      orientation: page.width > page.height ? 'landscape' : 'portrait',
    };
  }
  const base = PAGE_FORMATS[format];
  const landscape =
    layout.orientation === 'landscape' ||
    (layout.orientation !== 'portrait' && content.width > content.height);
  const page = landscape ? { width: base.height, height: base.width } : { ...base };
  const boxWidth = page.width - 2 * MARGIN;
  const boxHeight = page.height - 2 * MARGIN - band;
  const scale = Math.min(boxWidth / content.width, boxHeight / content.height);
  const width = content.width * scale;
  const height = content.height * scale;
  return {
    page,
    content: {
      x: MARGIN + (boxWidth - width) / 2,
      y: MARGIN + band + (boxHeight - height) / 2,
      width,
      height,
    },
    orientation: landscape ? 'landscape' : 'portrait',
  };
}

/** The comments of the board as text pages after the board's pages (#733). */
export interface PdfAppendix {
  title: string;
  sections: {
    heading: string;
    threads: {
      where: string;
      resolvedBy?: string;
      messages: { author: string; date: string; text: string }[];
    }[];
  }[];
}

/**
 * A page of text before the board's pages (the agenda, #849): a title, then lines, each with its size and weight. A4, portrait;
 * it runs on to another page when it is longer than one.
 */
export interface PdfTextPage {
  title: string;
  lines: { text: string; size?: number; bold?: boolean; indent?: number; after?: number }[];
}

export interface PdfPage {
  svg: SVGSVGElement;
  /** A line above the content, the name of a frame. */
  title?: string;
}

/** A one-page PDF with the content of the SVG; the page has the size of the SVG (see {@link pageSize}). */
export async function svgToPdf(svg: SVGSVGElement): Promise<Blob> {
  return svgsToPdf([{ svg }]);
}

/**
 * A PDF with one page per entry: the content of each SVG (text in Helvetica), laid out by {@link placePage}, with its title
 * as a line above when it has one. The first page decides how the document starts; every page has its own size.
 */
export async function svgsToPdf(
  pages: readonly PdfPage[],
  layout: PdfLayout = {},
  appendix?: PdfAppendix | null,
  /** A page of text that comes first (the agenda, #849). */
  cover?: PdfTextPage | null,
  draw: DrawEmoji = drawEmoji,
): Promise<Blob> {
  // One picture per emoji and color for the whole document.
  const pictures = new Map<string, ReturnType<DrawEmoji>>();
  const drawOnce: DrawEmoji = (emoji, color) => {
    const key = `${emoji} ${color}`;
    if (!pictures.has(key)) pictures.set(key, draw(emoji, color));
    return pictures.get(key) ?? null;
  };
  if (pages.length === 0) throw new Error('A PDF needs at least one page.');
  const [{ jsPDF }, { svg2pdf }] = await Promise.all([
    loadPart(() => import('jspdf')),
    loadPart(() => import('svg2pdf.js')),
  ]);
  let document: InstanceType<typeof jsPDF> | null = null;
  if (cover) {
    const a4 = PAGE_FORMATS.a4;
    document = new jsPDF({
      unit: 'px',
      format: [a4.width, a4.height],
      orientation: 'portrait',
      compress: true,
      hotfixes: ['px_scaling'],
    });
    writeTextPage(document, cover);
  }
  for (const { svg, title } of pages) {
    const width = Number(svg.getAttribute('width'));
    const height = Number(svg.getAttribute('height'));
    // A page smaller than the content is the same drawing scaled, which svg2pdf takes from the viewBox.
    if (!svg.hasAttribute('viewBox')) {
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    }
    setTextInHelvetica(svg);
    const placed = placePage({ width, height }, title !== undefined, layout);
    const size: [number, number] = [placed.page.width, placed.page.height];
    if (document === null) {
      document = new jsPDF({
        unit: 'px',
        format: size,
        orientation: placed.orientation,
        compress: true,
        hotfixes: ['px_scaling'],
      });
    } else {
      document.addPage(size, placed.orientation);
    }
    const pdf = document;
    replaceEmoji(svg, (text, fontSize) => widthInHelvetica(pdf, text, fontSize), drawOnce);
    if (title !== undefined) {
      document.setFont('helvetica', 'bold');
      document.setFontSize(14);
      const margin = layout.format === undefined || layout.format === 'fit' ? 8 : MARGIN;
      // A bookmark per page too: the pages can be found in a viewer's outline, and the titles are readable in the file.
      document.outline.add(null, withoutEmoji(title).trim(), {
        pageNumber: document.getNumberOfPages(),
      });
      writeTitle(document, title, margin, placed.page.width - 2 * margin, drawOnce);
    }
    // svg2pdf writes the board's text in the weight set last (a title, the agenda); the emoji are placed for normal.
    document.setFont('helvetica', 'normal');
    await svg2pdf(svg, document, {
      x: placed.content.x,
      y: placed.content.y,
      width: placed.content.width,
      height: placed.content.height,
    });
  }
  if (document === null) throw new Error('A PDF needs at least one page.');
  if (appendix) writeAppendix(document, appendix);
  return new Blob([document.output('arraybuffer')], { type: 'application/pdf' });
}

type PdfDocument = JsPdf;

/** The width in font sizes, without kerning: jsPDF measures with it but writes the words without. */
function unitWidth(document: PdfDocument, text: string): number {
  return document.getStringUnitWidth(text, { doKerning: false });
}

/** The width of a text in the board's font, the built-in Helvetica normal, in the unit of `fontSize`. */
function widthInHelvetica(document: PdfDocument, text: string, fontSize: number): number {
  document.setFont('helvetica', 'normal');
  return unitWidth(document, text) * fontSize;
}

/** A page's title, 14 pt bold. With emoji it is one line, made smaller when it is wider than the page. */
function writeTitle(
  document: PdfDocument,
  title: string,
  margin: number,
  maxWidth: number,
  draw: DrawEmoji,
): void {
  const baseline = margin + 14;
  document.setFont('helvetica', 'bold');
  document.setFontSize(14);
  if (!hasEmoji(title)) {
    document.text(title, margin, baseline, { maxWidth });
    return;
  }
  // jsPDF takes a font size in points; places and lengths are in the document's pixels.
  const emOf = (size: number) => size / POINTS_PER_PIXEL;
  const widthAt = (size: number) =>
    placeLine(title, 0, 'start', (piece) =>
      piece.emoji
        ? (draw(piece.text, '#000000')?.advance ?? 0) * emOf(size)
        : unitWidth(document, piece.text) * emOf(size),
    );
  const end = widthAt(14).at(-1);
  const size = 14 * Math.min(1, maxWidth / ((end?.x ?? 0) + (end?.width ?? 0) || 1));
  document.setFontSize(size);
  for (const piece of widthAt(size)) {
    if (!piece.emoji) {
      document.text(piece.text, margin + piece.x, baseline);
      continue;
    }
    const picture = draw(piece.text, '#000000');
    if (!picture) continue;
    document.addImage(
      picture.href,
      'PNG',
      margin + piece.x - picture.left * emOf(size),
      baseline - picture.ascent * emOf(size),
      picture.width * emOf(size),
      picture.height * emOf(size),
    );
  }
}

/**
 * Writes the appendix on A4 pages in Helvetica: the title, a heading per section, and per thread the place it hangs on and its
 * messages. A line is wrapped to the page, and a new page starts when the next lines do not fit.
 */
export function writeAppendix(document: PdfDocument, appendix: PdfAppendix): void {
  const line = textWriter(document, true);
  document.outline.add(null, withoutEmoji(appendix.title), {
    pageNumber: document.getNumberOfPages(),
  });
  line(appendix.title, 18, true, 0, 10);
  for (const section of appendix.sections) {
    line(section.heading, 14, true, 0, 6);
    for (const thread of section.threads) {
      line(thread.where, 11, true, 0, 2);
      for (const message of thread.messages) {
        line(`${message.author}, ${message.date}`, 10, true, 12, 0);
        line(message.text, 11, false, 12, 4);
      }
      if (thread.resolvedBy) line(thread.resolvedBy, 10, false, 12, 10);
      else line('', 0, false, 0, 8);
    }
  }
}

/** Writes a page of text on the document's current page, which is A4 portrait (the agenda before the board, #849). */
export function writeTextPage(document: PdfDocument, page: PdfTextPage): void {
  const line = textWriter(document, false);
  document.outline.add(null, withoutEmoji(page.title), {
    pageNumber: document.getNumberOfPages(),
  });
  line(page.title, 18, true, 0, 10);
  for (const entry of page.lines) {
    line(entry.text, entry.size ?? 11, entry.bold ?? false, entry.indent ?? 0, entry.after ?? 4);
  }
}

/**
 * Lines of Helvetica on A4 pages, without emoji (Helvetica has none): a line is wrapped to the page, and a new page starts when
 * the next line does not fit.
 * `startOnNewPage` adds a page first (an appendix after the board); otherwise the text starts on the current page.
 */
function textWriter(
  document: PdfDocument,
  startOnNewPage: boolean,
): (text: string, size: number, bold?: boolean, indent?: number, after?: number) => void {
  const page = PAGE_FORMATS.a4;
  const width = page.width - 2 * MARGIN;
  let y = MARGIN;
  const newPage = () => {
    document.addPage([page.width, page.height], 'portrait');
    y = MARGIN;
  };
  if (startOnNewPage) newPage();
  return (written, size, bold = false, indent = 0, after = 4) => {
    const text = withoutEmoji(written);
    if (text !== '') {
      document.setFont('helvetica', bold ? 'bold' : 'normal');
      document.setFontSize(size);
      for (const part of document.splitTextToSize(text, width - indent) as string[]) {
        if (y + size * 1.3 > page.height - MARGIN) newPage();
        document.text(part, MARGIN + indent, y + size);
        y += size * 1.3;
      }
    }
    y += after;
  };
}
