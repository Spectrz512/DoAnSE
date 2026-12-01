/**
 * ==============================================================================
 * MODULE: TTS (TEXT-TO-SPEECH) -> AUDIO -> FOLDER 1 & FOLDER 2
 * TẦNG: PRESENTATION LAYER (GIAO TIẾP HTTP & ĐỊNH TUYẾN API)
 * ==============================================================================
 * Vai trò:
 * - Cung cấp các endpoint (bảo vệ bằng AdminKeyGuard, header 'x-admin-key'):
 *   + POST /api/admin/tts/generate: Văn bản thuyết minh -> TTS -> file MP3 ở folder 1.
 *   + POST /api/admin/tts/transfer: Chuyển file từ folder 1 sang folder 2, cập nhật audioUrl.
 *   + GET  /api/admin/tts/files: Xem file đang có ở folder 1 và folder 2.
 * - Điều phối sang: TtsService (Tầng Business Logic).
 * ==============================================================================
 */

import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { AdminKeyGuard } from '../admin/admin-key.guard.js';
import { GenerateTtsDto, TransferAudioDto } from './dto.js';
import { TtsService } from './tts.service.js';

@Controller('admin/tts')
@UseGuards(AdminKeyGuard)
export class TtsController {
  constructor(private readonly tts: TtsService) {}

  @Post('generate')
  generate(@Body() dto: GenerateTtsDto) {
    return this.tts.generate(dto);
  }

  @Post('transfer')
  transfer(@Body() dto: TransferAudioDto) {
    return this.tts.transfer(dto);
  }

  @Get('files')
  files() {
    return this.tts.list();
  }
}
