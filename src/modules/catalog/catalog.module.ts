import { Module } from '@nestjs/common';

import { CatalogController } from './controllers/catalog.controller';
import { CatalogEtagInterceptor } from './controllers/catalog-etag.interceptor';
import { CatalogRepository } from './repositories/catalog.repository';
import { CatalogService } from './services/catalog.service';

/** Expert-maintained reference data, read only (B13; APIEndpoint §7). */
@Module({
  controllers: [CatalogController],
  providers: [CatalogRepository, CatalogService, CatalogEtagInterceptor],
})
export class CatalogModule {}
