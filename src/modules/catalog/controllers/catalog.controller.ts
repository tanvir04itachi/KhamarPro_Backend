import { Controller, Get, Param, Query, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import {
  AlertDefaultResponse,
  CatalogVersionResponse,
  MortalityCauseResponse,
  ProductResponse,
  ProductsQuery,
  SpeciesQuery,
  SpeciesResponse,
  SymptomResponse,
  SymptomsQuery,
  TemplateDetailResponse,
  TemplateResponse,
  TemplatesQuery,
  UnitConversionResponse,
} from '../dto/catalog.dto';
import { CatalogService } from '../services/catalog.service';
import { CatalogEtagInterceptor } from './catalog-etag.interceptor';

/**
 * Reference data for every signed-in user (APIEndpoint §7). It belongs to no tenant, so X-Tenant-Id is
 * not needed. Lists are complete, not paged: clients keep them until the version changes.
 */
@ApiTags('catalog')
@ApiBearerAuth()
@ApiHeader({ name: 'If-None-Match', required: false, description: 'The last ETag; 304 when unchanged' })
@ApiResponse({ status: 304, description: 'Unchanged since If-None-Match' })
@UseInterceptors(CatalogEtagInterceptor)
@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('version')
  @ApiOperation({ summary: 'Version of the whole catalog' })
  @ApiResponse({ status: 200, type: CatalogVersionResponse })
  async version(): Promise<CatalogVersionResponse> {
    return this.catalog.version();
  }

  @Get('species')
  @ApiOperation({ summary: 'Species with their breeds' })
  @ApiResponse({ status: 200, type: [SpeciesResponse] })
  async species(@Query() query: SpeciesQuery): Promise<SpeciesResponse[]> {
    return this.catalog.species(query.category);
  }

  @Get('templates')
  @ApiOperation({
    summary: 'Batch templates in use (FR-BAT-10)',
    description: 'With breedId: templates of that breed first, then those for every breed of the species.',
  })
  @ApiResponse({ status: 200, type: [TemplateResponse] })
  async templates(@Query() query: TemplatesQuery): Promise<TemplateResponse[]> {
    return this.catalog.templates(query);
  }

  @Get('templates/:templateId')
  @ApiOperation({ summary: 'Curves, schedule, thresholds and feed phases of the version in use' })
  @ApiResponse({ status: 200, type: TemplateDetailResponse })
  async template(@Param('templateId', IdParamPipe) templateId: string): Promise<TemplateDetailResponse> {
    return this.catalog.template(templateId);
  }

  @Get('symptoms')
  @ApiOperation({ summary: 'Illustrated symptom list (FR-HLT-09)' })
  @ApiResponse({ status: 200, type: [SymptomResponse] })
  async symptoms(@Query() query: SymptomsQuery): Promise<SymptomResponse[]> {
    return this.catalog.symptoms(query.speciesCategory);
  }

  @Get('mortality-causes')
  @ApiOperation({ summary: 'Causes for the mortality picker (FR-DLY-02)' })
  @ApiResponse({ status: 200, type: [MortalityCauseResponse] })
  async mortalityCauses(): Promise<MortalityCauseResponse[]> {
    return this.catalog.mortalityCauses();
  }

  @Get('products')
  @ApiOperation({
    summary: 'Medicines and vaccines with withdrawal data (FR-HLT-07, -18)',
    description: 'withdrawalDays null means unknown, never zero.',
  })
  @ApiResponse({ status: 200, type: [ProductResponse] })
  async products(@Query() query: ProductsQuery): Promise<ProductResponse[]> {
    return this.catalog.products(query);
  }

  @Get('units')
  @ApiOperation({ summary: 'Unit conversions: 1 fromUnit = factor toUnit' })
  @ApiResponse({ status: 200, type: [UnitConversionResponse] })
  async units(): Promise<UnitConversionResponse[]> {
    return this.catalog.units();
  }

  @Get('alert-defaults')
  @ApiOperation({ summary: 'Platform defaults of the alert rules (SRS §8.7)' })
  @ApiResponse({ status: 200, type: [AlertDefaultResponse] })
  async alertDefaults(): Promise<AlertDefaultResponse[]> {
    return this.catalog.alertDefaults();
  }
}
