import { Global, Module } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../config/configuration';
import { ChromiumPdfAdapter, launchChromium } from './chromium.adapter';
import { DocumentsService } from './documents.service';
import { PDF_PORT, type PdfPort } from './pdf.port';

/** Picks the adapter from PDF_RENDERER. */
export const createPdfAdapter = (
  env: Pick<AppConfig['env'], 'PDF_RENDERER' | 'CHROMIUM_PATH'>,
): PdfPort | null =>
  env.PDF_RENDERER === 'chromium' ? new ChromiumPdfAdapter(launchChromium(env.CHROMIUM_PATH)) : null;

@Global()
@Module({
  providers: [
    {
      provide: PDF_PORT,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): PdfPort | null => createPdfAdapter(config.env),
    },
    DocumentsService,
  ],
  exports: [DocumentsService],
})
export class PdfModule {}
