import { type OnModuleDestroy } from '@nestjs/common';
import { type Browser } from 'playwright-core';

import { IntegrationError } from '../integration-error';
import { type PdfPort } from './pdf.port';

/** BackgroundJobsAndIntegrations §8. */
const MAX_PAGES = 4;
const TIMEOUT_MS = 60_000;

export type Launch = () => Promise<Browser>;

/** The browser is only loaded when it is used: most installations never do. */
export const launchChromium =
  (executablePath: string | undefined): Launch =>
  async () => {
    const { chromium } = await import('playwright-core');
    return chromium.launch(executablePath ? { executablePath } : {});
  };

/** PDF_RENDERER=chromium: one browser for the process, a clean context for every page. */
export class ChromiumPdfAdapter implements PdfPort, OnModuleDestroy {
  private browser: Promise<Browser> | null = null;
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(
    private readonly launch: Launch,
    private readonly timeoutMs = TIMEOUT_MS,
  ) {}

  async toPdf(html: string): Promise<Buffer> {
    // Who waits is handed the place of the one that ends, so the count does not change then.
    if (this.running >= MAX_PAGES) await new Promise<void>((resolve) => this.waiting.push(resolve));
    else this.running += 1;
    try {
      return await this.print(html);
    } catch (error) {
      if (error instanceof IntegrationError) throw error;
      throw new IntegrationError('chromium', 'FAILED', true);
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.running -= 1;
    }
  }

  async onModuleDestroy(): Promise<void> {
    const browser = await this.browser?.catch(() => null);
    await browser?.close();
  }

  private async print(html: string): Promise<Buffer> {
    const browser = await this.open();
    // Nothing in a document runs or loads, whatever somebody typed into a name.
    const context = await browser.newContext({ javaScriptEnabled: false, offline: true });
    let timer: NodeJS.Timeout | undefined;
    const tooLate = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new IntegrationError('chromium', 'TIMEOUT', true)), this.timeoutMs);
    });
    const pdf = async (): Promise<Buffer> => {
      const page = await context.newPage();
      await page.setContent(html, { waitUntil: 'load' });
      return page.pdf({ preferCSSPageSize: true, printBackground: true });
    };
    try {
      return await Promise.race([pdf(), tooLate]);
    } finally {
      clearTimeout(timer);
      await context.close().catch(() => undefined);
    }
  }

  /** Starts it again after it crashed or could not start. */
  private open(): Promise<Browser> {
    if (!this.browser) {
      const forget = () => {
        this.browser = null;
      };
      this.browser = this.launch().then((browser) => {
        browser.once('disconnected', forget);
        return browser;
      });
      this.browser.catch(forget);
    }
    return this.browser;
  }
}
