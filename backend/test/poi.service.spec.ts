import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PoiRepository } from '../src/poi/poi.repository.js';
import { PoiService } from '../src/poi/poi.service.js';

describe('PoiService — Kiểm tra chồng lấn bán kính Geofence khi tạo POI mới', () => {
  const existingPois = [
    {
      id: 'dinh-doc-lap',
      name: 'Dinh Độc Lập',
      latitude: 10.777,
      longitude: 106.6953,
      activationRadius: 60,
    },
  ];

  const createRepoMock = () => {
    const createMock = vi.fn().mockImplementation((dto) =>
      Promise.resolve({ id: 'poi-created-1', ...dto }),
    );
    const repo = {
      findAllForOverlapCheck: vi.fn().mockResolvedValue(existingPois),
      create: createMock,
    } as unknown as PoiRepository;
    return { repo, createMock };
  };

  it('ném HTTP 409 OVERLAPPING_POI_RADIUS khi POI mới nằm trong bán kính POI cũ và force=false', async () => {
    const { repo, createMock } = createRepoMock();
    const service = new PoiService(repo);

    let error: unknown;
    try {
      await service.create({
        name: 'Điểm Tham Quan Trùng Vị Trí',
        description: 'Điểm thử nghiệm nằm cách Dinh Độc Lập ~18m',
        latitude: 10.77716,
        longitude: 106.6953,
        category: 'culture',
        activationRadius: 50,
        force: false,
      });
    } catch (err) {
      error = err;
    }

    expect(error).toBeInstanceOf(ConflictException);
    const payload = (error as ConflictException).getResponse() as Record<string, unknown>;
    expect(payload.statusCode).toBe(409);
    expect(payload.code).toBe('OVERLAPPING_POI_RADIUS');
    expect(payload.distanceMeters).toBeLessThanOrEqual(60);
    expect(payload.existingPoi).toEqual({
      id: 'dinh-doc-lap',
      code: 'dinh-doc-lap',
      nameVi: 'Dinh Độc Lập',
      triggerRadiusMeters: 60,
    });
    expect(createMock).not.toHaveBeenCalled();
  });

  it('cho phép tạo POI mới khi force=true dù chồng lên bán kính POI cũ', async () => {
    const { repo, createMock } = createRepoMock();
    const service = new PoiService(repo);

    const saved = await service.create({
      name: 'Điểm Tham Quan Force Save',
      description: 'Điểm thử nghiệm xác nhận lưu chồng bán kính',
      latitude: 10.77716,
      longitude: 106.6953,
      category: 'culture',
      activationRadius: 50,
      force: true,
    });

    expect(saved.id).toBe('poi-created-1');
    expect(createMock).toHaveBeenCalledOnce();
  });

  it('cho phép tạo POI mới bình thường khi nằm ngoài vùng chồng lấn', async () => {
    const { repo, createMock } = createRepoMock();
    const service = new PoiService(repo);

    const saved = await service.create({
      name: 'Bến Nhà Rồng',
      description: 'Di tích lịch sử bên sông Sài Gòn, Quận 4',
      latitude: 10.7682,
      longitude: 106.7068,
      category: 'culture',
      activationRadius: 50,
      force: false,
    });

    expect(saved.id).toBe('poi-created-1');
    expect(createMock).toHaveBeenCalledOnce();
  });
});
