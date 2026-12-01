import { describe, expect, it } from 'vitest';
import { GeoService } from '../src/geo/geo.service.js';
import type { GeoRepository } from '../src/geo/geo.repository.js';
import { haversineMeters } from '../src/poi/poi-overlap.js';

describe('GeoService.calculateDistance & haversineMeters (Tính khoảng cách 2 POI)', () => {
  const geoService = new GeoService({} as unknown as GeoRepository);

  it('trả về 0m khi 2 điểm trùng tọa độ', () => {
    expect(haversineMeters(10.777, 106.6953, 10.777, 106.6953)).toBe(0);
    const res = geoService.calculateDistance(10.777, 106.6953, 10.777, 106.6953);
    expect(res.meters).toBe(0);
    expect(res.km).toBe(0);
    expect(res.formatted).toBe('0 m');
  });

  it('tính chính xác khoảng cách Dinh Độc Lập -> Nhà thờ Đức Bà (450m–600m)', () => {
    const res = geoService.calculateDistance(10.777, 106.6953, 10.7798, 106.699);
    expect(res.meters).toBeGreaterThanOrEqual(450);
    expect(res.meters).toBeLessThanOrEqual(600);
    expect(res.km).toBeGreaterThan(0.45);
    expect(res.km).toBeLessThan(0.6);
  });
});
