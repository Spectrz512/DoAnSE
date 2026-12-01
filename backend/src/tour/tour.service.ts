/**
 * ==============================================================================
 * MODULE: TOURS & ITINERARY (LỘ TRÌNH THAM QUAN GỢI Ý)
 * TẦNG: BUSINESS LOGIC LAYER (TÍNH TOÁN LỘ TRÌNH & THỜI GIAN ĐI BỘ)
 * ==============================================================================
 * Vai trò & Thuật toán:
 * - Sắp xếp các điểm dừng TourStop theo thứ tự position tăng dần.
 * - Tính toán tổng khoảng cách di chuyển và ước tính thời gian đi bộ + nghe thuyết minh.
 * ==============================================================================
 */

import { Injectable, NotFoundException } from '@nestjs/common';
import { Language } from '@prisma/client';
import { haversineMeters } from '../poi/poi-overlap.js';
import { CustomRouteDto, TourQueryDto } from './dto.js';
import { TourRepository } from './tour.repository.js';

@Injectable()
export class TourService {
  constructor(private readonly repository: TourRepository) {}

  async suggested(language?: Language) {
    const tours = await this.repository.findSuggested(language);
    return tours.map((tour) => this.enrichTourMetrics(tour));
  }

  async getTours(query?: TourQueryDto) {
    const lang = query?.language ?? Language.vi;
    const tours = await this.repository.findAll(lang);
    return tours.map((tour) => this.enrichTourMetrics(tour));
  }

  async detail(id: string, language?: Language) {
    const tour = await this.repository.findById(id, language);
    if (!tour) throw new NotFoundException('Tour not found');
    return this.enrichTourMetrics(tour);
  }

  /**
   * UC8: Tải trọn gói dữ liệu Tour ngoại tuyến (Offline Package)
   */
  async getPackage(id: string, language: Language = Language.vi) {
    const pkg = await this.repository.findTourPackage(id, language);
    if (!pkg) {
      throw new NotFoundException(`Tour với ID [${id}] không tồn tại.`);
    }
    return pkg;
  }

  async plan(poiIds: string[], language: Language = Language.vi, walkingSpeedKmh: number = 4) {
    const pois = await this.repository.findPoisByIds(poiIds, language);
    if (pois.length !== poiIds.length) {
      throw new NotFoundException('One or more POIs were not found');
    }

    const byId = new Map(pois.map((poi) => [poi.id, poi]));
    const orderedPois = poiIds.map((id) => byId.get(id)!);
    const walkingSpeedMps = (walkingSpeedKmh * 1000) / 3600;

    let totalAudioSec = 0;
    let totalWalkSec = 0;
    let totalDistanceM = 0;

    const stops = orderedPois.map((poi, idx) => {
      const narration = poi.narrations?.[0] ?? null;
      const durationSec = narration?.durationSeconds ?? 120;
      totalAudioSec += durationSec;

      let legDistanceM = 0;
      let legWalkSec = 0;

      if (idx > 0) {
        const prev = orderedPois[idx - 1];
        legDistanceM = haversineMeters(
          prev.latitude,
          prev.longitude,
          poi.latitude,
          poi.longitude,
        );
        legWalkSec = Math.round(legDistanceM / walkingSpeedMps);
        totalDistanceM += legDistanceM;
        totalWalkSec += legWalkSec;
      }

      return {
        position: idx + 1,
        poi,
        legDistanceM: Math.round(legDistanceM),
        legWalkSec,
      };
    });

    const calculatedMinutes = Math.max(
      1,
      Math.ceil((totalAudioSec + totalWalkSec) / 60),
    );
    const roundedDistanceM = Math.round(totalDistanceM);
    const totalDistanceKm = Math.round((roundedDistanceM / 1000) * 1000) / 1000;

    return {
      stops,
      totalStops: stops.length,
      totalDistanceM: roundedDistanceM,
      totalDistanceKm,
      totalAudioDurationSec: totalAudioSec,
      totalWalkingDurationSec: totalWalkSec,
      walkingMinutes: Math.round(totalWalkSec / 60),
      listeningMinutes: Math.round(totalAudioSec / 60),
      estimatedMinutes: calculatedMinutes,
    };
  }

  createCustomRoute(dto: CustomRouteDto) {
    return this.plan(dto.poiIds, dto.language ?? Language.vi, dto.walkingSpeedKmh ?? 4);
  }

  /**
   * Tính tổng quãng đường (m / km) và từng chặng của một Tour theo thứ tự TourStop.
   */
  async getDistance(id: string, language?: Language) {
    const tour = await this.repository.findById(id, language);
    if (!tour) throw new NotFoundException('Tour not found');

    const stops = tour.stops ?? [];
    let totalDistanceM = 0;
    const legs: Array<{
      fromPoiId: string;
      fromName: string;
      toPoiId: string;
      toName: string;
      distanceMeters: number;
    }> = [];

    for (let i = 1; i < stops.length; i++) {
      const prevPoi = stops[i - 1]?.poi;
      const curPoi = stops[i]?.poi;
      if (!prevPoi || !curPoi) continue;
      const legM = haversineMeters(prevPoi.latitude, prevPoi.longitude, curPoi.latitude, curPoi.longitude);
      totalDistanceM += legM;
      legs.push({
        fromPoiId: prevPoi.id,
        fromName: prevPoi.name,
        toPoiId: curPoi.id,
        toName: curPoi.name,
        distanceMeters: Math.round(legM * 100) / 100,
      });
    }

    const roundedDistanceM = Math.round(totalDistanceM);
    const totalDistanceKm = Math.round((roundedDistanceM / 1000) * 1000) / 1000;

    return {
      tourId: tour.id,
      tourName: tour.name,
      totalStops: stops.length,
      totalDistanceM: roundedDistanceM,
      totalDistanceKm,
      formatted: roundedDistanceM >= 1000 ? `${totalDistanceKm.toFixed(2)} km` : `${roundedDistanceM} m`,
      legs,
    };
  }

  private enrichTourMetrics(tour: any) {
    let totalDistanceM = 0;
    let totalAudioSec = 0;
    const walkingSpeedMps = (4 * 1000) / 3600;

    const stops = tour.stops ?? [];
    for (let i = 0; i < stops.length; i++) {
      const poi = stops[i].poi;
      const narration = poi?.narrations?.[0] ?? null;
      totalAudioSec += narration?.durationSeconds ?? 120;

      if (i > 0 && stops[i - 1].poi && poi) {
        totalDistanceM += haversineMeters(
          stops[i - 1].poi.latitude,
          stops[i - 1].poi.longitude,
          poi.latitude,
          poi.longitude,
        );
      }
    }

    const totalWalkSec = Math.round(totalDistanceM / walkingSpeedMps);
    const calculatedDurationMin = Math.max(1, Math.ceil((totalAudioSec + totalWalkSec) / 60));
    const roundedDistanceM = Math.round(totalDistanceM);
    const totalDistanceKm = Math.round((roundedDistanceM / 1000) * 1000) / 1000;

    return {
      ...tour,
      totalStops: stops.length,
      totalDistanceM: roundedDistanceM,
      totalDistanceKm,
      calculatedDurationMin,
    };
  }
}
