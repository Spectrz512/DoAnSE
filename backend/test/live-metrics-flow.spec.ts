import { describe, expect, it } from 'vitest';
import { Language, ListeningMode, ListeningStatus } from '@prisma/client';
import { AdminRepository } from '../src/admin/admin.repository.js';
import { AdminService } from '../src/admin/admin.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import { ListeningRepository } from '../src/listening/listening.repository.js';
import { ListeningService } from '../src/listening/listening.service.js';
import type { PoiRepository } from '../src/poi/poi.repository.js';

interface VisitorRow {
  visitorId: string;
  passCode: string | null;
  language: Language;
  deviceInfo: string | null;
  lastActivePoiId: string | null;
  latitude: number | null;
  longitude: number | null;
  isSpeaking: boolean;
  connectedAt: Date;
  lastSeenAt: Date;
  isActive: boolean;
}

interface ListeningSessionRow {
  id: string;
  visitorId: string;
  poiId: string;
  language: Language;
  mode: ListeningMode;
  status: ListeningStatus;
  startedAt: Date;
  lastHeartbeatAt: Date;
  endedAt: Date | null;
  durationSeconds: number;
  errorMessage: string | null;
}

function createInMemoryPrisma() {
  const pois = [{ id: 'dinh-doc-lap', name: 'Dinh Độc Lập' }];
  const visitorSessions = new Map<string, VisitorRow>();
  const listeningSessions: ListeningSessionRow[] = [];
  const listeningEvents: Array<Record<string, unknown>> = [];
  let seq = 1;

  const matchesVisitorWhere = (row: VisitorRow, where?: Record<string, unknown>) => {
    if (!where) return true;
    if (where.isActive !== undefined && row.isActive !== where.isActive) return false;
    const lastSeenFilter = where.lastSeenAt as { gte?: Date } | undefined;
    if (lastSeenFilter?.gte && row.lastSeenAt < lastSeenFilter.gte) return false;
    return true;
  };

  const matchesSessionWhere = (row: ListeningSessionRow, where?: Record<string, unknown>) => {
    if (!where) return true;
    if (where.visitorId !== undefined && row.visitorId !== where.visitorId) return false;
    if (where.poiId !== undefined && row.poiId !== where.poiId) return false;
    const statusFilter = where.status as ListeningStatus | { in?: ListeningStatus[] } | undefined;
    if (statusFilter) {
      if (typeof statusFilter === 'string' && row.status !== statusFilter) return false;
      if (typeof statusFilter === 'object' && Array.isArray(statusFilter.in) && !statusFilter.in.includes(row.status)) {
        return false;
      }
    }
    const hbFilter = where.lastHeartbeatAt as { gte?: Date } | undefined;
    if (hbFilter?.gte && row.lastHeartbeatAt < hbFilter.gte) return false;
    return true;
  };

  const prismaMock = {
    poi: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        pois.find((p) => p.id === where.id) ?? null,
      findMany: async () => pois,
      count: async () => pois.length,
    },
    visitorSession: {
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { visitorId: string };
        create: VisitorRow;
        update: Partial<VisitorRow>;
      }) => {
        const existing = visitorSessions.get(where.visitorId);
        const next: VisitorRow = existing ? { ...existing, ...update } : { ...create };
        visitorSessions.set(where.visitorId, next);
        return next;
      },
      update: async ({ where, data }: { where: { visitorId: string }; data: Partial<VisitorRow> }) => {
        const existing = visitorSessions.get(where.visitorId);
        if (!existing) throw new Error('Not found');
        const next = { ...existing, ...data };
        visitorSessions.set(where.visitorId, next);
        return next;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { visitorId?: string };
        data: Partial<VisitorRow>;
      }) => {
        let count = 0;
        for (const [id, row] of visitorSessions.entries()) {
          if (!where.visitorId || id === where.visitorId) {
            visitorSessions.set(id, { ...row, ...data });
            count++;
          }
        }
        return { count };
      },
      findMany: async ({ where }: { where?: Record<string, unknown> } = {}) =>
        Array.from(visitorSessions.values())
          .filter((row) => matchesVisitorWhere(row, where))
          .sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime()),
      count: async ({ where }: { where?: Record<string, unknown> } = {}) =>
        Array.from(visitorSessions.values()).filter((row) => matchesVisitorWhere(row, where)).length,
    },
    listeningSession: {
      findFirst: async ({ where }: { where?: Record<string, unknown> }) =>
        listeningSessions.find((row) => matchesSessionWhere(row, where)) ?? null,
      create: async ({ data }: { data: Omit<ListeningSessionRow, 'id' | 'endedAt' | 'durationSeconds' | 'errorMessage'> }) => {
        const created: ListeningSessionRow = {
          id: `ls-${seq++}`,
          endedAt: null,
          durationSeconds: 0,
          errorMessage: null,
          ...data,
        };
        listeningSessions.push(created);
        return { ...created, poi: pois.find((p) => p.id === created.poiId) ?? null };
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<ListeningSessionRow> }) => {
        const idx = listeningSessions.findIndex((s) => s.id === where.id);
        if (idx === -1) throw new Error('Not found');
        listeningSessions[idx] = { ...listeningSessions[idx], ...data };
        return {
          ...listeningSessions[idx],
          poi: pois.find((p) => p.id === listeningSessions[idx].poiId) ?? null,
        };
      },
      updateMany: async ({
        where,
        data,
      }: {
        where?: Record<string, unknown>;
        data: Partial<ListeningSessionRow>;
      }) => {
        let count = 0;
        for (let i = 0; i < listeningSessions.length; i++) {
          if (matchesSessionWhere(listeningSessions[i], where)) {
            listeningSessions[i] = { ...listeningSessions[i], ...data };
            count++;
          }
        }
        return { count };
      },
      findMany: async ({ where }: { where?: Record<string, unknown> } = {}) =>
        listeningSessions
          .filter((row) => matchesSessionWhere(row, where))
          .sort((a, b) => b.lastHeartbeatAt.getTime() - a.lastHeartbeatAt.getTime())
          .map((row) => ({ ...row, poi: pois.find((p) => p.id === row.poiId) ?? null })),
      count: async ({ where }: { where?: Record<string, unknown> } = {}) =>
        listeningSessions.filter((row) => matchesSessionWhere(row, where)).length,
    },
    listeningEvent: {
      findFirst: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `le-${seq++}`, createdAt: new Date(), ...data };
        listeningEvents.push(row);
        return { ...row, poi: pois[0] };
      },
      findMany: async () => [],
      groupBy: async () => [],
      count: async () => listeningEvents.length,
    },
    accessEvent: {
      count: async () => 0,
      findMany: async () => [],
      groupBy: async () => [],
    },
    narration: { count: async () => 0 },
    tour: { count: async () => 0 },
    languageCatalog: { count: async () => 20 },
    auditEvent: { findMany: async () => [] },
  };

  return prismaMock as unknown as PrismaService;
}

describe('Live Metrics End-to-End Flow (Heartbeat -> StartSession -> Admin Stats & Live)', () => {
  it('heartbeat(visitorA) -> startSession(visitorA, PLAYING) trả về onlineVisitors=1, liveListeners=1, preparingSessions=0', async () => {
    const prisma = createInMemoryPrisma();
    const listeningRepo = new ListeningRepository(prisma);
    const listeningService = new ListeningService(listeningRepo);
    const adminRepo = new AdminRepository(prisma);
    const adminService = new AdminService(adminRepo, {} as PoiRepository);

    await listeningService.heartbeat({
      visitorId: 'visitorA',
      language: Language.vi,
      currentPoiId: 'dinh-doc-lap',
      isSpeaking: false,
    });

    await listeningService.startSession({
      visitorId: 'visitorA',
      poiId: 'dinh-doc-lap',
      language: Language.vi,
      mode: ListeningMode.MANUAL,
      status: ListeningStatus.PLAYING,
    });

    const stats = await adminService.getStats();
    const live = await adminService.getLive();

    expect(stats.onlineVisitors).toBe(1);
    expect(stats.liveListeners).toBe(1);
    expect(stats.preparingSessions).toBe(0);
    expect(stats.liveMetrics).toMatchObject({
      onlineVisitors: 1,
      liveListeners: 1,
      preparingSessions: 0,
      playingSessions: 1,
      speakingCount: 1,
      walkingCount: 0,
    });
    expect(stats.activeVisitorsCount).toBe(1);
    expect(stats.concurrentListenersCount).toBe(1);
    expect(stats.preparingSessionsCount).toBe(0);

    expect(live.onlineVisitors).toBe(1);
    expect(live.liveListeners).toBe(1);
    expect(live.preparingSessions).toBe(0);
    expect(live.liveMetrics).toMatchObject({
      onlineVisitors: 1,
      liveListeners: 1,
      preparingSessions: 0,
    });
  });

  it('startSession(visitorB, PREPARING -> PLAYING) tự đồng bộ VisitorSession active và cập nhật liveMetrics chính xác khi kết thúc/rời trang', async () => {
    const prisma = createInMemoryPrisma();
    const listeningRepo = new ListeningRepository(prisma);
    const listeningService = new ListeningService(listeningRepo);
    const adminRepo = new AdminRepository(prisma);
    const adminService = new AdminService(adminRepo, {} as PoiRepository);

    await listeningService.heartbeat({
      visitorId: 'visitorA',
      language: Language.vi,
    });
    await listeningService.startSession({
      visitorId: 'visitorA',
      poiId: 'dinh-doc-lap',
      language: Language.vi,
      mode: ListeningMode.AUTO,
      status: ListeningStatus.PLAYING,
    });

    // visitorB gọi thẳng startSession PREPARING trước khi có heartbeat định kỳ
    await listeningService.startSession({
      visitorId: 'visitorB',
      poiId: 'dinh-doc-lap',
      language: Language.en,
      mode: ListeningMode.MANUAL,
      status: ListeningStatus.PREPARING,
    });

    const preparingLive = await adminService.getLive();
    expect(preparingLive.onlineVisitors).toBe(2);
    expect(preparingLive.liveListeners).toBe(1);
    expect(preparingLive.preparingSessions).toBe(1);

    // visitorB chuyển từ PREPARING -> PLAYING
    await listeningService.startSession({
      visitorId: 'visitorB',
      poiId: 'dinh-doc-lap',
      language: Language.en,
      mode: ListeningMode.MANUAL,
      status: ListeningStatus.PLAYING,
    });

    const bothPlayingLive = await adminService.getLive();
    expect(bothPlayingLive.onlineVisitors).toBe(2);
    expect(bothPlayingLive.liveListeners).toBe(2);
    expect(bothPlayingLive.preparingSessions).toBe(0);

    // visitorA nghe xong -> vẫn online (walking), không còn listening
    await listeningService.endSession({
      visitorId: 'visitorA',
      poiId: 'dinh-doc-lap',
      durationSeconds: 45,
      status: ListeningStatus.COMPLETED,
    });

    const afterEndStats = await adminService.getStats();
    expect(afterEndStats.onlineVisitors).toBe(2);
    expect(afterEndStats.liveListeners).toBe(1);
    expect(afterEndStats.liveMetrics.walkingCount).toBe(1);

    // visitorB rời trang -> giảm cả onlineVisitors lẫn liveListeners
    await listeningService.leave({ visitorId: 'visitorB' });

    const afterLeaveLive = await adminService.getLive();
    expect(afterLeaveLive.onlineVisitors).toBe(1);
    expect(afterLeaveLive.liveListeners).toBe(0);
    expect(afterLeaveLive.preparingSessions).toBe(0);
  });
});
