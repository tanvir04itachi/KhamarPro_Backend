import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Capability, Ctx, type RequestContext } from '../../../common/auth';
import { Envelope } from '../../../common/http/envelope';
import { expectedVersion } from '../../../common/http/if-match';
import { IdParamPipe } from '../../../common/pipes/id-param.pipe';
import {
  CreateSupplierDto,
  ListSuppliersQuery,
  SupplierResponse,
  UpdateSupplierDto,
} from '../dto/supplier.dto';
import { SuppliersService } from '../services/suppliers.service';

/** Suppliers (APIEndpoint §16; M-88). */
@ApiTags('suppliers')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Tenant-Id', required: true })
@Controller('suppliers')
export class SuppliersController {
  constructor(private readonly suppliers: SuppliersService) {}

  @Get()
  @Capability('supplier.view')
  @ApiOperation({ summary: 'Suppliers of the tenant, oldest first' })
  @ApiResponse({ status: 200, type: [SupplierResponse] })
  async list(@Ctx() ctx: RequestContext, @Query() query: ListSuppliersQuery): Promise<Envelope<unknown>> {
    const page = await this.suppliers.list(ctx, query);
    return new Envelope(page.items, { nextCursor: page.nextCursor, limit: page.limit, total: null });
  }

  @Post()
  @Capability('supplier.manage')
  @ApiOperation({ summary: 'Add a supplier (OWNER, MANAGER, ACCOUNTANT)' })
  @ApiResponse({ status: 201, type: SupplierResponse })
  create(@Ctx() ctx: RequestContext, @Body() dto: CreateSupplierDto): Promise<SupplierResponse> {
    return this.suppliers.create(ctx, dto);
  }

  @Get(':supplierId')
  @Capability('supplier.view')
  @ApiOperation({ summary: 'One supplier' })
  @ApiResponse({ status: 200, type: SupplierResponse })
  get(
    @Ctx() ctx: RequestContext,
    @Param('supplierId', IdParamPipe) supplierId: string,
  ): Promise<SupplierResponse> {
    return this.suppliers.get(ctx, supplierId);
  }

  @Patch(':supplierId')
  @Capability('supplier.manage')
  @ApiHeader({ name: 'If-Match', required: false, description: 'The version, unless sent in the body' })
  @ApiOperation({
    summary: 'Edit a supplier',
    description: 'Fields left out stay; null clears an optional one.',
  })
  @ApiResponse({ status: 200, type: SupplierResponse })
  update(
    @Ctx() ctx: RequestContext,
    @Param('supplierId', IdParamPipe) supplierId: string,
    @Body() dto: UpdateSupplierDto,
    @Headers('if-match') ifMatch?: string,
  ): Promise<SupplierResponse> {
    return this.suppliers.update(ctx, supplierId, dto, expectedVersion(ifMatch, dto.version));
  }
}
