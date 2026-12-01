/**
 * ==============================================================================
 * MODULE: TTS (TEXT-TO-SPEECH) -> AUDIO -> FOLDER 1 & FOLDER 2
 * TẦNG: PRESENTATION LAYER (DTO kiểm tra dữ liệu đầu vào)
 * ==============================================================================
 */

import { IsEnum, IsIn, IsOptional, IsString, MinLength } from 'class-validator';
import { Language } from '@prisma/client';

/** Yêu cầu sinh audio từ bản thuyết minh (Narration) của một POI. */
export class GenerateTtsDto {
  @IsString()
  @MinLength(1)
  poiId!: string;

  @IsEnum(Language)
  language!: Language;
}

/** Yêu cầu chuyển file audio từ folder 1 sang folder 2. */
export class TransferAudioDto extends GenerateTtsDto {
  /** move: chuyển hẳn (xóa ở folder 1). copy: sao chép (giữ lại ở folder 1). Mặc định move. */
  @IsOptional()
  @IsIn(['move', 'copy'])
  mode?: 'move' | 'copy';
}
