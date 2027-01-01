import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import Handlebars from 'handlebars';

import { type PrintDocument, type PrintOptions, type PrintTable } from './print-document';

const FONT = '@fontsource/noto-sans-bengali';
/** Latin first: both files have a space, and the later one wins. */
const SUBSETS = {
  latin: 'U+21-7E, U+A0-FF, U+2013-2014, U+2018-201A, U+201C-201E, U+2022, U+2026, U+20AC, U+2212',
  bengali: 'U+20, U+951-952, U+964-965, U+980-9FE, U+200B-200D, U+25CC',
};

/**
 * The font inside the page (LocalizationGuide §7). The phone turns the page into a PDF without knowing
 * where it came from, so a link to a font file would lead nowhere.
 */
function fontFaces(): string {
  const files = join(dirname(require.resolve(`${FONT}/package.json`)), 'files');
  return [400, 700]
    .flatMap((weight) =>
      Object.entries(SUBSETS).map(([subset, range]) => {
        const file = readFileSync(join(files, `noto-sans-bengali-${subset}-${weight}-normal.woff2`));
        return (
          `@font-face { font-family: "Noto Sans Bengali"; font-weight: ${weight}; font-display: block; ` +
          `src: url(data:font/woff2;base64,${file.toString('base64')}) format("woff2"); unicode-range: ${range}; }`
        );
      }),
    )
    .join('\n');
}

const cellsOf = ({ title, columns, rows }: PrintTable) => ({
  title,
  head: columns.map((c) => ({ text: c.label, number: c.number })),
  rows: rows.map((row) => row.map((text, i) => ({ text, number: columns[i]?.number }))),
});

let page: ((data: object) => string) | undefined;

/** Read once, when the first page is asked for. */
function template(): (data: object) => string {
  if (!page) {
    const source = readFileSync(join(__dirname, 'templates', 'document.hbs'), 'utf8');
    const render = Handlebars.compile(source, { knownHelpersOnly: true });
    const fonts = fontFaces();
    page = (data) => render({ ...data, fontFaces: fonts });
  }
  return page;
}

/** A complete A4 page (BackgroundJobsAndIntegrations §8). Every text in it is escaped. */
export function renderHtml(doc: PrintDocument, { lang, footer }: PrintOptions): string {
  return template()({
    doc,
    lang,
    footer,
    counter: lang === 'bn' ? 'bengali' : 'decimal',
    tables: doc.tables?.map(cellsOf),
  });
}
