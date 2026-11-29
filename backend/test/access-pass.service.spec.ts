import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Language, PassStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessPassRepository } from '../src/access-pass/access-pass.repository.js';
import { AccessPassService } from '../src/access-pass/access-pass.service.js';

describe('AccessPassService', () => {
  let service: AccessPassService;
  let repoMock: Partial<AccessPassRepository>;

  beforeEach(() => {
    repoMock = {
      findByCode: vi.fn(),
      create: vi.fn(),
      updateStatus: vi.fn(),
      getTourPackage: vi.fn(),
    };
    service = new AccessPassService(repoMock as AccessPassRepository);
  });

  it('tạo access pass mới với thời hạn mặc định 24h', async () => {
    const mockPass = {
      id: 'pass-1',
      code: 'QR-TEST-1234',
      tourId: null,
      status: PassStatus.ACTIVE,
      expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
      activatedAt: null,
      deviceInfo: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    (repoMock.create as any).mockResolvedValue(mockPass);

    const result = await service.create({ code: 'QR-TEST-1234' });
    expect(result.code).toBe('QR-TEST-1234');
    expect(repoMock.create).toHaveBeenCalledOnce();
  });

  it('báo lỗi NotFoundException khi mã pass không tồn tại trong hệ thống', async () => {
    (repoMock.findByCode as any).mockResolvedValue(null);

    await expect(service.validateCode('INVALID-CODE')).rejects.toThrow(NotFoundException);
  });

  it('xác thực đúng trạng thái hợp lệ của access pass còn hạn', async () => {
    const mockPass = {
      id: 'pass-2',
      code: 'QR-VALID-1',
      tourId: 'tour-hcm',
      status: PassStatus.ACTIVE,
      expiresAt: new Date(Date.now() + 100000),
      activatedAt: new Date(),
      deviceInfo: 'iOS Safari',
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    (repoMock.findByCode as any).mockResolvedValue(mockPass);

    const check = await service.validateCode('QR-VALID-1');
    expect(check.isValid).toBe(true);
    expect(check.status).toBe(PassStatus.ACTIVE);
  });

  it('kích hoạt thành công pass và trả về gói dữ liệu tour đầy đủ', async () => {
    const mockPass = {
      id: 'pass-3',
      code: 'DEMO-PASS',
      tourId: null,
      status: PassStatus.ACTIVE,
      expiresAt: new Date(Date.now() + 100000),
      activatedAt: null,
      deviceInfo: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const mockPackage = {
      selectedTour: null,
      pois: [
        { id: 'dinh-doc-lap', name: 'Dinh Độc Lập', narration: { title: 'Dinh Độc Lập', content: 'Thuyết minh...' } },
      ],
    };

    (repoMock.findByCode as any).mockResolvedValue(mockPass);
    (repoMock.updateStatus as any).mockResolvedValue({ ...mockPass, status: PassStatus.ACTIVE, activatedAt: new Date() });
    (repoMock.getTourPackage as any).mockResolvedValue(mockPackage);

    const res = await service.activate({
      code: 'DEMO-PASS',
      language: Language.vi,
      deviceInfo: 'Android Chrome',
    });

    expect(res.accessPass.code).toBe('DEMO-PASS');
    expect(res.package.pois).toHaveLength(1);
    expect(repoMock.updateStatus).toHaveBeenCalled();
  });

  it('từ chối kích hoạt nếu pass đã hết hạn', async () => {
    const expiredPass = {
      id: 'pass-expired',
      code: 'EXPIRED-PASS',
      tourId: null,
      status: PassStatus.ACTIVE,
      expiresAt: new Date(Date.now() - 50000), // đã hết hạn trong quá khứ
      activatedAt: null,
      deviceInfo: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    (repoMock.findByCode as any).mockResolvedValue(expiredPass);
    (repoMock.updateStatus as any).mockResolvedValue({ ...expiredPass, status: PassStatus.EXPIRED });

    await expect(
      service.activate({ code: 'EXPIRED-PASS', language: Language.vi })
    ).rejects.toThrow(BadRequestException);
  });

  describe('Daily QR Token 24h (HMAC-SHA256 theo múi giờ Asia/Ho_Chi_Minh)', () => {
    it('sinh token QR theo ngày và xác thực hợp lệ trong cùng ngày (cấp phiên 24h)', () => {
      const now = new Date('2026-11-29T10:30:00+07:00');
      const daily = service.getDailyQr('dinh-doc-lap', now);

      expect(daily.qrDate).toBe('2026-11-29');
      expect(daily.qrToken).toMatch(/^[a-f0-9]{64}$/);
      expect(daily.ttlSeconds).toBeGreaterThan(0);
      expect(daily.ttlSeconds).toBeLessThanOrEqual(24 * 3600);

      const verified = service.verifyDailyQr(
        {
          poiId: 'dinh-doc-lap',
          qrDate: daily.qrDate,
          qrToken: daily.qrToken,
        },
        new Date('2026-11-29T15:00:00+07:00'),
      );

      expect(verified.valid).toBe(true);
      expect('sessionExpiresAt' in verified && verified.sessionExpiresAt).toBe(
        new Date('2026-11-29T15:00:00+07:00').getTime() + 24 * 60 * 60 * 1000,
      );
    });

    it('từ chối token QR của ngày hôm qua / đã quá 24h với mã QR_EXPIRED', () => {
      const yesterday = new Date('2026-11-28T23:55:00+07:00');
      const oldDaily = service.getDailyQr('dinh-doc-lap', yesterday);

      const today = new Date('2026-11-29T00:05:00+07:00');
      const verified = service.verifyDailyQr(
        {
          poiId: 'dinh-doc-lap',
          qrDate: oldDaily.qrDate,
          qrToken: oldDaily.qrToken,
        },
        today,
      );

      expect(verified).toEqual({
        valid: false,
        reason: 'QR_EXPIRED',
        message: 'Mã QR đã hết hạn (quá 24h hoặc đã sang ngày mới). Vui lòng quét mã QR mới.',
      });
    });

    it('từ chối token bị giả mạo hoặc sai chữ ký HMAC với mã QR_EXPIRED', () => {
      const now = new Date('2026-11-29T10:30:00+07:00');
      const daily = service.getDailyQr('dinh-doc-lap', now);

      const verified = service.verifyDailyQr(
        {
          poiId: 'dinh-doc-lap',
          qrDate: daily.qrDate,
          qrToken: '0'.repeat(64),
        },
        now,
      );

      expect(verified.valid).toBe(false);
      expect('reason' in verified && verified.reason).toBe('QR_EXPIRED');
    });
  });
});
