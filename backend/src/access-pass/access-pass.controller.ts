/**
 * ==============================================================================
 * MODULE: ACCESS PASS (MÃ VÉ THAM QUAN QR)
 * TẦNG: PRESENTATION LAYER (GIAO TIẾP HTTP)
 * ==============================================================================
 * Vai trò:
 * - Kích hoạt vé tham quan (POST /api/access-passes/activate).
 * - Xác thực tính hợp lệ của mã vé (GET /api/access-passes/validate/:code).
 * ==============================================================================
 */

import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { AccessPassService } from './access-pass.service.js';
import { ActivateAccessPassDto, CreateAccessPassDto, VerifyDailyQrDto } from './dto.js';

@Controller(['access-passes', 'access-pass'])
export class AccessPassController {
  constructor(private readonly service: AccessPassService) {}

  @Get('daily-qr')
  getDailyQr(@Query('poiId') poiId?: string) {
    return this.service.getDailyQr(poiId);
  }

  @Post('verify-qr')
  @HttpCode(HttpStatus.OK)
  verifyDailyQr(@Body() dto: VerifyDailyQrDto) {
    return this.service.verifyDailyQr(dto);
  }

  @Post('activate')
  activate(@Body() dto: ActivateAccessPassDto) {
    return this.service.activate(dto);
  }

  @Get('validate/:code')
  validate(@Param('code') code: string) {
    return this.service.validateCode(code);
  }

  @Post('create')
  create(@Body() dto: CreateAccessPassDto) {
    return this.service.create(dto);
  }
}
