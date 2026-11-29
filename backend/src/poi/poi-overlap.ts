/**
 * ==============================================================================
 * MODULE: POI — KIỂM TRA CHỒNG LẤN BÁN KÍNH GEOFENCE KHI THÊM POI MỚI
 * TẦNG: BUSINESS LOGIC LAYER (QUY TẮC NGHIỆP VỤ DÙNG CHUNG)
 * ==============================================================================
 * Vai trò:
 * - Tính khoảng cách Haversine (mét) từ tọa độ POI mới đến các POI hiện có.
 * - Phát hiện chồng lấn khi:
 *     (a) POI mới nằm lọt trong bán kính POI cũ: distance <= radiusCũ, HOẶC
 *     (b) Hai vòng Geofence giao nhau: distance < radiusCũ + radiusMới.
 * - Tạo ConflictException (HTTP 409) với mã OVERLAPPING_POI_RADIUS.
 * Được dùng bởi PoiService.create() và AdminService.createPoi()
 * (endpoint thực tế: POST /api/admin/pois).
 * ==============================================================================
 */

import { ConflictException } from '@nestjs/common';

/** Bán kính mặc định của POI mới khi không truyền activationRadius (khớp default của schema). */
export const DEFAULT_ACTIVATION_RADIUS_M = 50;

export interface OverlapCandidatePoi {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  activationRadius: number;
}

export interface PoiOverlapResult {
  poi: OverlapCandidatePoi;
  distanceMeters: number;
}

const EARTH_RADIUS_M = 6_371_000;

/** Khoảng cách đường tròn lớn giữa 2 tọa độ GPS (đơn vị mét, chưa làm tròn). */
export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLng = (lng2 - lng1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLng / 2) ** 2;
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Tìm POI cũ gần nhất bị chồng lấn với vòng bán kính của POI mới.
 * Trả về null nếu không có chồng lấn.
 */
export function findOverlappingPoi(
  candidates: OverlapCandidatePoi[],
  latitude: number,
  longitude: number,
  newRadius: number = DEFAULT_ACTIVATION_RADIUS_M,
): PoiOverlapResult | null {
  let closest: PoiOverlapResult | null = null;

  for (const poi of candidates) {
    const distance = haversineMeters(latitude, longitude, poi.latitude, poi.longitude);
    const insideExisting = distance <= poi.activationRadius;
    const circlesIntersect = distance < poi.activationRadius + newRadius;
    if (!insideExisting && !circlesIntersect) continue;

    if (!closest || distance < closest.distanceMeters) {
      closest = { poi, distanceMeters: distance };
    }
  }

  return closest
    ? { poi: closest.poi, distanceMeters: Math.round(closest.distanceMeters) }
    : null;
}

/** Tạo lỗi HTTP 409 với payload mô tả POI cũ bị chồng lấn. */
export function buildOverlapConflict(overlap: PoiOverlapResult): ConflictException {
  return new ConflictException({
    statusCode: 409,
    code: 'OVERLAPPING_POI_RADIUS',
    message: 'POI mới đang chồng lên vùng bán kính của POI cũ',
    distanceMeters: overlap.distanceMeters,
    existingPoi: {
      id: overlap.poi.id,
      // Schema không có cột `code` riêng: mã định danh của POI chính là `id` (vd: dinh-doc-lap).
      code: overlap.poi.id,
      nameVi: overlap.poi.name,
      triggerRadiusMeters: overlap.poi.activationRadius,
    },
  });
}

/**
 * Ném 409 nếu POI mới chồng lấn và người dùng chưa xác nhận (force !== true).
 */
export function assertNoPoiOverlap(
  candidates: OverlapCandidatePoi[],
  dto: { latitude: number; longitude: number; activationRadius?: number; force?: boolean },
): void {
  if (dto.force === true) return;
  const overlap = findOverlappingPoi(
    candidates,
    dto.latitude,
    dto.longitude,
    dto.activationRadius ?? DEFAULT_ACTIVATION_RADIUS_M,
  );
  if (overlap) throw buildOverlapConflict(overlap);
}
