import { Language, ListeningMode, ListeningStatus } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { computeLiveMetrics, LIVE_TTL_SECONDS } from '../src/admin/live-metrics.js';
import { ListeningService } from '../src/listening/listening.service.js';
import type { ListeningRepository } from '../src/listening/listening.repository.js';

describe('Live Metrics & ListeningSession Single-Active Guard (TTL 45s)', () => {
  it('1 visitor bấm phát liên tiếp 3 lần chỉ được tính là 1 Đang Nghe Trực Tiếp (không phải 3)', async () => {
    const now = new Date('2026-11-30T10:00:00+07:00');
    const sessions: Array<{
      id: string;
      visitorId: string;
      poiId: string;
      status: ListeningStatus;
      lastHeartbeatAt: Date;
      endedAt: Date | null;
      poi: { id: string; name: string };
    }> = [];

    const poiNames: Record<string, string> = {
      'dinh-doc-lap': 'Dinh Độc Lập',
      'nha-tho-duc-ba': 'Nhà thờ Đức Bà Sài Gòn',
      'cho-ben-thanh': 'Chợ Bến Thành',
    };

    const repoMock = {
      findPoiById: vi.fn().mockImplementation((id: string) =>
        Promise.resolve(poiNames[id] ? { id, name: poiNames[id] } : null),
      ),
      closeActiveSessionsForVisitor: vi.fn().mockImplementation((visitorId: string) => {
        for (const s of sessions) {
          if (
            s.visitorId === visitorId &&
            (s.status === ListeningStatus.PLAYING || s.status === ListeningStatus.PREPARING)
          ) {
            s.status = ListeningStatus.PAUSED;
            s.endedAt = now;
          }
        }
        return Promise.resolve({ count: 1 });
      }),
      startSession: vi.fn().mockImplementation((dto) => {
        const created = {
          id: `sess-${sessions.length + 1}`,
          visitorId: dto.visitorId,
          poiId: dto.poiId,
          status: dto.status ?? ListeningStatus.PLAYING,
          lastHeartbeatAt: now,
          endedAt: null,
          poi: { id: dto.poiId, name: poiNames[dto.poiId] },
        };
        sessions.push(created);
        return Promise.resolve(created);
      }),
      markLeave: vi.fn().mockResolvedValue(null),
    } as unknown as ListeningRepository;

    const listeningService = new ListeningService(repoMock);

    // 1 visitor bấm phát liên tiếp 3 lần (đổi qua 3 điểm di tích khác nhau)
    await listeningService.startSession({
      visitorId: 'VIS-001',
      poiId: 'dinh-doc-lap',
      language: Language.vi,
      mode: ListeningMode.MANUAL,
      status: ListeningStatus.PLAYING,
    });
    await listeningService.startSession({
      visitorId: 'VIS-001',
      poiId: 'nha-tho-duc-ba',
      language: Language.vi,
      mode: ListeningMode.MANUAL,
      status: ListeningStatus.PLAYING,
    });
    await listeningService.startSession({
      visitorId: 'VIS-001',
      poiId: 'cho-ben-thanh',
      language: Language.vi,
      mode: ListeningMode.MANUAL,
      status: ListeningStatus.PLAYING,
    });

    // 2 phiên cũ bắt buộc đã bị đóng (PAUSED, có endedAt), chỉ còn đúng 1 phiên PLAYING
    expect(sessions).toHaveLength(3);
    expect(sessions[0].status).toBe(ListeningStatus.PAUSED);
    expect(sessions[0].endedAt).not.toBeNull();
    expect(sessions[1].status).toBe(ListeningStatus.PAUSED);
    expect(sessions[1].endedAt).not.toBeNull();
    expect(sessions[2].status).toBe(ListeningStatus.PLAYING);

    const activeVisitors = [
      {
        visitorId: 'VIS-001',
        isActive: true,
        lastSeenAt: now,
        lastActivePoiId: 'cho-ben-thanh',
      },
    ];

    const metrics = computeLiveMetrics(activeVisitors, sessions, new Map(Object.entries(poiNames)), now.getTime());
    expect(metrics.onlineVisitors).toBe(1);
    expect(metrics.liveListeners).toBe(1);
    expect(metrics.walkingVisitors).toBe(0);
    expect(metrics.hottestPoi).toEqual({
      poiId: 'cho-ben-thanh',
      name: 'Chợ Bến Thành',
      count: 1,
    });

    // Khi visitor rời trang (leave), toàn bộ phiên PLAYING đều bị đóng
    await listeningService.leave({ visitorId: 'VIS-001' });
    expect(sessions[2].status).toBe(ListeningStatus.PAUSED);
    expect(sessions[2].endedAt).not.toBeNull();
  });

  it('đảm bảo liveListeners luôn <= onlineVisitors, loại phiên quá TTL 45s và tính đúng walkingVisitors & hottestPoi', () => {
    const nowMs = new Date('2026-11-30T10:00:00+07:00').getTime();
    const withinTtl = new Date(nowMs - 10_000); // 10s trước (hợp lệ)
    const expiredTtl = new Date(nowMs - (LIVE_TTL_SECONDS + 15) * 1000); // 60s trước (quá hạn)

    const visitors = [
      { visitorId: 'V1', isActive: true, lastSeenAt: withinTtl, lastActivePoiId: 'dinh-doc-lap' },
      { visitorId: 'V2', isActive: true, lastSeenAt: withinTtl, lastActivePoiId: 'dinh-doc-lap' },
      { visitorId: 'V3', isActive: true, lastSeenAt: withinTtl, lastActivePoiId: 'cho-ben-thanh' },
      // Quá TTL 45s -> không tính online
      { visitorId: 'V-STALE', isActive: true, lastSeenAt: expiredTtl, lastActivePoiId: 'cho-ben-thanh' },
      // Đã leave -> không tính online
      { visitorId: 'V-LEFT', isActive: false, lastSeenAt: withinTtl, lastActivePoiId: 'cho-ben-thanh' },
    ];

    const listeningSessions = [
      // V1 có 2 dòng PLAYING còn hạn -> chỉ tính là 1 distinct listener
      { visitorId: 'V1', poiId: 'dinh-doc-lap', status: ListeningStatus.PLAYING, lastHeartbeatAt: withinTtl },
      { visitorId: 'V1', poiId: 'dinh-doc-lap', status: ListeningStatus.PLAYING, lastHeartbeatAt: withinTtl },
      // V2 đang PREPARING
      { visitorId: 'V2', poiId: 'dinh-doc-lap', status: ListeningStatus.PREPARING, lastHeartbeatAt: withinTtl },
      // Phiên mồ côi của visitor đã offline / quá TTL -> KHÔNG được tính vào liveListeners
      { visitorId: 'V-STALE', poiId: 'cho-ben-thanh', status: ListeningStatus.PLAYING, lastHeartbeatAt: withinTtl },
      { visitorId: 'V-LEFT', poiId: 'cho-ben-thanh', status: ListeningStatus.PLAYING, lastHeartbeatAt: withinTtl },
      { visitorId: 'V-GHOST', poiId: 'cho-ben-thanh', status: ListeningStatus.PLAYING, lastHeartbeatAt: withinTtl },
    ];

    const poiNameMap = new Map<string, string>([
      ['dinh-doc-lap', 'Dinh Độc Lập'],
      ['cho-ben-thanh', 'Chợ Bến Thành'],
    ]);

    const metrics = computeLiveMetrics(visitors, listeningSessions, poiNameMap, nowMs, LIVE_TTL_SECONDS);

    expect(metrics.onlineVisitors).toBe(3);
    expect(metrics.liveListeners).toBe(1);
    expect(metrics.liveListeners).toBeLessThanOrEqual(metrics.onlineVisitors);
    expect(metrics.preparingSessions).toBe(1);
    expect(metrics.walkingVisitors).toBe(2);
    expect(metrics.hottestPoi).toEqual({
      poiId: 'dinh-doc-lap',
      name: 'Dinh Độc Lập',
      count: 2,
    });
  });
});
