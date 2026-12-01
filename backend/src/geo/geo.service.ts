/**
 * ==============================================================================
 * MODULE: GEO SPATIAL (ĐỊNH VỊ KHÔNG GIAN ĐỊA LÝ)
 * TẦNG: BUSINESS LOGIC LAYER (THUẬT TOÁN KHOẢNG CÁCH)
 * ==============================================================================
 * Vai trò & Thuật toán:
 * - Tính toán khoảng cách lượng giác và xếp hạng các điểm di tích ưu tiên kích hoạt.
 * ==============================================================================
 */

import { Injectable } from '@nestjs/common';
import { Language } from '@prisma/client';
import { haversineMeters } from '../poi/poi-overlap.js';
import { GeoRepository } from './geo.repository.js';

@Injectable()
export class GeoService {
  constructor(private readonly geoRepository: GeoRepository) {}

  calculateDistance(lat1: number, lng1: number, lat2: number, lng2: number) {
    const rawMeters = haversineMeters(lat1, lng1, lat2, lng2);
    const meters = Math.round(rawMeters * 100) / 100;
    const km = Math.round((rawMeters / 1000) * 1000) / 1000;
    return {
      lat1,
      lng1,
      lat2,
      lng2,
      meters,
      km,
      formatted: meters >= 1000 ? `${km.toFixed(2)} km` : `${Math.round(meters)} m`,
    };
  }

  async candidates(latitude: number, longitude: number, language: Language) {
    const nearby = await this.geoRepository.findNearbyPois(
      latitude,
      longitude,
      1000,
      language,
    );

    // Chỉ trả về POI nằm trong activationRadius của nó
    return nearby
      .filter((poi) => poi.distanceM <= poi.activationRadius)
      .map((poi) => ({
        poiId: poi.id,
        name: poi.name,
        distanceMetres: poi.distanceM,
        activationRadius: poi.activationRadius,
        priority: poi.priority,
        narration: poi.narration,
      }));
  }
}
