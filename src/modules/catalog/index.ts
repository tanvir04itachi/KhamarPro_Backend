/** Public API of the catalog module (CodingStandards §3: other modules import only from here). */
export { CatalogModule } from './catalog.module';
export { type AdviceItem, type AlertRule, CatalogService } from './services/catalog.service';
export { BatchTemplatesService, type TemplateSnapshot } from './services/batch-templates.service';
