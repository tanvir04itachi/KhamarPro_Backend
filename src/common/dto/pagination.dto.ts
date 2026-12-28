import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsString, Max, MaxLength, Min } from 'class-validator';

import { DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT } from '../../shared';
import { IsOptionalNotNull } from '../validation/is-optional-not-null';

/** ?limit=50&cursor=<opaque> (APIEndpoint §1.3). */
export class PaginationQuery {
  @ApiPropertyOptional({ default: DEFAULT_PAGE_LIMIT, maximum: MAX_PAGE_LIMIT })
  @IsOptionalNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_LIMIT)
  readonly limit?: number;

  @ApiPropertyOptional({ description: 'meta.nextCursor of the previous page' })
  @IsOptionalNotNull()
  @IsString()
  @MaxLength(500)
  readonly cursor?: string;
}
