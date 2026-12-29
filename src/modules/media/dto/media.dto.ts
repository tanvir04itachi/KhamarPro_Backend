import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MediaPurpose, MediaStatus } from '@prisma/client';
import { IsEnum, IsInt, IsString, IsUUID, Length, Matches, Min } from 'class-validator';

import { IsOptionalNotNull } from '../../../common/validation/is-optional-not-null';

export class StartUploadDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Client id of the file. Records name it, also before the upload. Again: continue',
  })
  @IsUUID('all')
  readonly id!: string;

  @ApiPropertyOptional({ example: 'photo_01.jpg', description: 'Not stored' })
  @IsOptionalNotNull()
  @IsString()
  @Length(1, 255)
  readonly fileName?: string;

  @ApiProperty({
    example: 'image/jpeg',
    description: 'image/jpeg, image/png, image/webp, video/mp4, application/pdf',
  })
  @IsString()
  @Length(1, 100)
  readonly mimeType!: string;

  @ApiProperty({ example: 184320 })
  @IsInt()
  @Min(1)
  readonly sizeBytes!: number;

  @ApiProperty({ description: 'SHA-256 of the whole file, in hex' })
  @Matches(/^[0-9a-f]{64}$/i)
  readonly sha256!: string;

  @ApiProperty({ enum: MediaPurpose, description: 'So far only MORTALITY' })
  @IsEnum(MediaPurpose)
  readonly purpose!: MediaPurpose;
}

export class UploadResponse {
  @ApiProperty({ format: 'uuid' }) readonly uploadId!: string;
  @ApiProperty({ format: 'uuid' }) readonly mediaId!: string;
  @ApiProperty({ enum: MediaStatus, description: 'READY: nothing left to send' })
  readonly status!: MediaStatus;
  @ApiProperty({ example: 262144 }) readonly chunkSize!: number;
  @ApiProperty({ example: 3 }) readonly totalChunks!: number;
  @ApiProperty({ type: [Number], example: [0], description: 'Send the others' })
  readonly uploadedChunks!: readonly number[];
}

export class ChunkResponse {
  @ApiProperty({ type: [Number], example: [0, 1] }) readonly uploadedChunks!: readonly number[];
}

export class CompletedUploadResponse {
  @ApiProperty({ format: 'uuid' }) readonly mediaId!: string;
}
