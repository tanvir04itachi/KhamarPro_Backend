import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Response } from 'express';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import {
  ApiDocument,
  type DocumentFormat,
  DocumentFormatPipe,
  documentNumber,
  DocumentsService,
  PrintQuery,
} from '../../../integrations/pdf';
import { IncidentService } from '../services/incident.service';

/** The summary of a suspected notifiable disease (APIEndpoint §14.4). */
@ApiTags('health')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('health-events')
export class HealthDocumentsController {
  constructor(
    private readonly incidents: IncidentService,
    private readonly documents: DocumentsService,
  ) {}

  @Get(':eventId/incident.:format')
  @Capability('health.view', 'disease.view')
  @ApiOperation({
    summary: 'Incident summary to print for the livestock or fisheries office (FR-HLT-17)',
    description: '404 when nothing has to be reported, and for a cancelled record.',
  })
  @ApiDocument()
  async incident(
    @Ctx() ctx: RequestContext,
    @Param('eventId', IdParamPipe) id: string,
    @Param('format', DocumentFormatPipe) format: DocumentFormat,
    @Query() query: PrintQuery,
    @Res() res: Response,
  ): Promise<void> {
    await this.documents.send(res, format, query, `incident-${documentNumber(id)}`, (f) =>
      this.incidents.summary(ctx, id, f),
    );
  }
}
