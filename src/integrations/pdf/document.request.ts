import { applyDecorators, Injectable, type PipeTransform } from '@nestjs/common';
import { ApiParam, ApiPropertyOptional, ApiProduces, ApiResponse } from '@nestjs/swagger';
import { type Language } from '@khamarpro/shared';
import { IsIn } from 'class-validator';

import { IsOptionalNotNull } from '../../common/validation/is-optional-not-null';
import { DomainError } from '../../shared/errors/domain-error';

const FORMATS = ['html', 'pdf'] as const;
export type DocumentFormat = (typeof FORMATS)[number];
const LANGUAGES: readonly Language[] = ['bn', 'en'];

/** `memo.html` or `memo.pdf`; there is no other file. */
@Injectable()
export class DocumentFormatPipe implements PipeTransform<string, DocumentFormat> {
  transform(value: string): DocumentFormat {
    const format = FORMATS.find((f) => f === value);
    if (!format) throw new DomainError('NOT_FOUND');
    return format;
  }
}

export class PrintQuery {
  @ApiPropertyOptional({
    enum: LANGUAGES,
    default: 'bn',
    description: 'Of the page. Accept-Language does not count: a browser often asks for English by itself',
  })
  @IsOptionalNotNull()
  @IsIn(LANGUAGES)
  readonly lang?: Language;
}

/** For the OpenAPI document. */
export const ApiDocument = (): MethodDecorator =>
  applyDecorators(
    ApiParam({ name: 'format', enum: FORMATS }),
    ApiProduces('text/html', 'application/pdf'),
    ApiResponse({ status: 200, description: 'A4 page, ready to print', schema: { type: 'string' } }),
    ApiResponse({ status: 501, description: 'PDF_RENDERER_DISABLED: take the .html and print that' }),
  );
