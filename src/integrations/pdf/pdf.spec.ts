import { type Response } from 'express';
import { type Browser } from 'playwright-core';

import { FixedClock } from '../../shared/time/clock';
import { IntegrationError } from '../integration-error';
import { ChromiumPdfAdapter } from './chromium.adapter';
import { DocumentFormatPipe } from './document.request';
import { DocumentsService } from './documents.service';
import { renderHtml } from './html.renderer';
import { createPdfAdapter } from './pdf.module';
import { type PdfPort } from './pdf.port';
import { documentNumber, type PrintDocument } from './print-document';

const DOC: PrintDocument = {
  title: 'বিক্রয় মেমো',
  number: '7F3A19C2',
  date: '২৮ ডিসে ২০২৬',
  from: { name: 'মদিনা পোল্ট্রি', lines: ['শ্রীপুর, গাজীপুর'] },
  facts: [{ label: 'ক্রেতা', value: '<script>alert(1)</script> & "করিম"' }],
  tables: [
    {
      columns: [{ label: 'বিবরণ' }, { label: 'টাকা', number: true }],
      rows: [['ক্ষ, জ্ঞ, ন্ত্র, র‍্যা', '৳ ১০০.০০']],
    },
  ],
  totals: [{ label: 'মোট', value: '৳ ১০০.০০', strong: true }],
  signatures: ['খামারির সই'],
};
const html = (over: Partial<PrintDocument> = {}) =>
  renderHtml({ ...DOC, ...over }, { lang: 'bn', footer: 'KhamarPro' });

describe('renderHtml', () => {
  it('makes a page that is complete without anything from outside', () => {
    const page = html();
    expect(page).toMatch(/^<!doctype html>\n<html lang="bn">/);
    expect(page).toContain('<title>বিক্রয় মেমো 7F3A19C2</title>');
    expect(page).toContain('size: A4');
    expect(page.match(/src: url\(data:font\/woff2;base64,/g)).toHaveLength(4);
    expect(page.replace(/data:font[^)]*/g, '')).not.toMatch(/https?:|url\((?!\))|<link|<img|<script/);
    expect(page).toContain('<td>ক্ষ, জ্ঞ, ন্ত্র, র‍্যা</td><td class="number">৳ ১০০.০০</td>');
    expect(page).toContain('<tr class="strong"><td>মোট</td>');
  });

  it('escapes whatever somebody typed', () => {
    expect(html()).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;করিম&quot;');
    const name = '</style><img src=x onerror=alert(1)>';
    const page = html({ title: name, stamp: name, notes: [name], from: { name, lines: [name] } });
    expect(page).not.toContain('<img');
    expect(page.match(/<\/style>/g)).toHaveLength(1);
  });

  it('leaves out what a document does not have', () => {
    const { title, date, from, facts } = DOC;
    const page = renderHtml({ title, date, from, facts }, { lang: 'en', footer: '' });
    const body = page.slice(page.indexOf('<body>'));
    expect(body).not.toMatch(/<table|class="(stamp|notes|signatures)|#/);
    expect(page).toContain('counter(page, decimal)');
  });
});

describe('DocumentsService', () => {
  const clock = new FixedClock('2026-12-27T19:00:00Z');
  const send = async (pdf: PdfPort | null, format: 'html' | 'pdf', build = () => Promise.resolve(DOC)) => {
    const sent: Record<string, unknown> = {};
    const res = {
      status: (code: number) => Object.assign(sent, { code }) && res,
      set: (name: string | object, value?: string) =>
        Object.assign(sent, typeof name === 'string' ? { [name]: value } : name) && res,
      type: (type: string) => Object.assign(sent, { type }) && res,
      send: (body: unknown) => Object.assign(sent, { body }) && res,
    };
    await new DocumentsService(pdf, clock).send(res as unknown as Response, format, {}, 'memo-1', build);
    return sent;
  };

  it('sends the page, which may be neither kept nor framed elsewhere', async () => {
    expect(await send(null, 'html')).toMatchObject({
      code: 200,
      type: 'html',
      body: expect.stringContaining('KhamarPro দিয়ে তৈরি · ২৮ ডিসে ২০২৬, রাত ১:০০'),
      'Cache-Control': 'private, no-store',
      'Content-Disposition': 'inline; filename="memo-1.html"',
      'Content-Security-Policy': expect.stringMatching(/default-src 'none'.*frame-ancestors 'self'/),
    });
  });

  it('makes a PDF of the same page only where that is switched on', async () => {
    const build = jest.fn(() => Promise.resolve(DOC));
    await expect(send(null, 'pdf', build)).rejects.toMatchObject({ code: 'PDF_RENDERER_DISABLED' });
    expect(build).not.toHaveBeenCalled();
    const pdf = { toPdf: jest.fn(() => Promise.resolve(Buffer.from('%PDF'))) };
    expect(await send(pdf, 'pdf')).toMatchObject({ type: 'pdf', body: Buffer.from('%PDF') });
    expect(pdf.toPdf).toHaveBeenCalledWith((await send(null, 'html'))['body']);
    expect(new DocumentsService(pdf, clock).path('sales/1/memo')).toBe('/sales/1/memo.pdf');
    expect(new DocumentsService(null, clock).path('sales/1/memo')).toBe('/sales/1/memo.html');
  });

  it('says so when the browser fails', async () => {
    const pdf = { toPdf: () => Promise.reject(new IntegrationError('chromium', 'TIMEOUT', true)) };
    await expect(send(pdf, 'pdf')).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
  });
});

describe('ChromiumPdfAdapter', () => {
  /** A browser whose pages take as long as the test wants. */
  const fakeBrowser = (pdf: () => Promise<Buffer>) => {
    let gone: () => void = () => undefined;
    const context = {
      newPage: () => Promise.resolve({ setContent: () => Promise.resolve(), pdf }),
      close: jest.fn(() => Promise.resolve()),
    };
    const browser = {
      newContext: jest.fn(() => Promise.resolve(context)),
      once: (_: string, listener: () => void) => (gone = listener),
      close: jest.fn(() => Promise.resolve()),
    };
    return { browser: browser as unknown as Browser, context, calls: browser, crash: () => gone() };
  };
  const soon = () => Promise.resolve(Buffer.from('%PDF'));

  it('starts one browser, and a clean context without scripts and network for every page', async () => {
    const fake = fakeBrowser(soon);
    const launch = jest.fn(() => Promise.resolve(fake.browser));
    const adapter = new ChromiumPdfAdapter(launch);
    await adapter.onModuleDestroy();
    expect(await Promise.all([adapter.toPdf('a'), adapter.toPdf('b')])).toHaveLength(2);
    expect(launch).toHaveBeenCalledTimes(1);
    expect(fake.calls.newContext).toHaveBeenCalledWith({ javaScriptEnabled: false, offline: true });
    expect(fake.context.close).toHaveBeenCalledTimes(2);
    fake.crash();
    await adapter.toPdf('c');
    expect(launch).toHaveBeenCalledTimes(2);
    await adapter.onModuleDestroy();
    expect(fake.calls.close).toHaveBeenCalledTimes(1);
  });

  it('prints four pages at a time', async () => {
    const open: (() => void)[] = [];
    const fake = fakeBrowser(() => new Promise((done) => open.push(() => done(Buffer.from('%PDF')))));
    const adapter = new ChromiumPdfAdapter(() => Promise.resolve(fake.browser));
    const all = Promise.all(Array.from({ length: 6 }, () => adapter.toPdf('x')));
    const settle = () => new Promise((done) => setImmediate(done));
    await settle();
    expect(open).toHaveLength(4);
    open.shift()?.();
    await settle();
    expect(open).toHaveLength(4);
    while (open.length) {
      open.shift()?.();
      await settle();
    }
    expect(await all).toHaveLength(6);
  });

  it('gives up after a while, and tries again after a failed start', async () => {
    const fake = fakeBrowser(() => new Promise(() => undefined));
    const slow = new ChromiumPdfAdapter(() => Promise.resolve(fake.browser), 10);
    await expect(slow.toPdf('x')).rejects.toMatchObject({ code: 'TIMEOUT' });
    expect(fake.context.close).toHaveBeenCalledTimes(1);

    const launch = jest.fn<Promise<Browser>, []>(() => Promise.resolve(fakeBrowser(soon).browser));
    launch.mockRejectedValueOnce(new Error('no browser at C:\\secret'));
    const adapter = new ChromiumPdfAdapter(launch);
    await expect(adapter.toPdf('x')).rejects.toEqual(new IntegrationError('chromium', 'FAILED', true));
    expect(await adapter.toPdf('x')).toEqual(Buffer.from('%PDF'));
  });

  it('is only there with PDF_RENDERER=chromium', () => {
    expect(createPdfAdapter({ PDF_RENDERER: 'client', CHROMIUM_PATH: undefined })).toBeNull();
    expect(createPdfAdapter({ PDF_RENDERER: 'chromium', CHROMIUM_PATH: 'x' })).toBeInstanceOf(
      ChromiumPdfAdapter,
    );
  });
});

it('knows two formats, and names a document by the end of its id', () => {
  const pipe = new DocumentFormatPipe();
  expect([pipe.transform('html'), pipe.transform('pdf')]).toEqual(['html', 'pdf']);
  for (const other of ['docx', 'HTML', '']) expect(() => pipe.transform(other)).toThrow('NOT_FOUND');
  expect(documentNumber('01a2b8df-bb80-78cd-a1c5-7e67cb8428c0')).toBe('CB8428C0');
});
