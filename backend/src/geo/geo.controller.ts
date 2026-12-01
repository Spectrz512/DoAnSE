/**
 * ==============================================================================
 * MODULE: GEO SPATIAL (ĐỊNH VỊ KHÔNG GIAN ĐỊA LÝ)
 * TẦNG: PRESENTATION LAYER (GIAO TIẾP HTTP)
 * ==============================================================================
 * Vai trò:
 * - Tiếp nhận tọa độ du khách từ GPS và tìm kiếm ứng viên Geofence lân cận
 *   (GET /api/geo/trigger-candidates?lat=&lng=&language=vi).
 * ==============================================================================
 */

import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { Language } from '@prisma/client';
import { GeoService } from './geo.service.js';
const supported = new Set(Object.values(Language));
@Controller('geo')
export class GeoController {
  constructor(private readonly geo: GeoService) { }
  @Get('trigger-candidates')
  candidates(@Query('lat') lat: string, @Query('lng') lng: string, @Query('language') language = 'vi') {
    const latitude = Number(lat); const longitude = Number(lng);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !supported.has(language as Language)) throw new BadRequestException('lat, lng and supported language are required');
    return this.geo.candidates(latitude, longitude, language as Language);
  }

  @Get('distance')
  distance(
    @Query('lat1') lat1: string,
    @Query('lng1') lng1: string,
    @Query('lat2') lat2: string,
    @Query('lng2') lng2: string,
  ) {
    const a1 = Number(lat1);
    const o1 = Number(lng1);
    const a2 = Number(lat2);
    const o2 = Number(lng2);
    if (![a1, o1, a2, o2].every(Number.isFinite)) {
      throw new BadRequestException('lat1, lng1, lat2, lng2 must be valid numbers');
    }
    return this.geo.calculateDistance(a1, o1, a2, o2);
  }
}
