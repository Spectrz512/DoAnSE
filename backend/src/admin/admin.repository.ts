/**
 * ==============================================================================
 * MODULE: ADMIN MANAGEMENT & AUDIT LOGS (QUẢN TRỊ VIÊN)
 * TẦNG: DATA ACCESS LAYER (TRUY VẤN THỐNG KÊ & BẢNG AUDIT_EVENT)
 * ==============================================================================
 * Vai trò:
 * - Đếm số lượng du khách online trong cửa sổ trượt 45 giây gần nhất từ ListeningSession.
 * - Thống kê tổng lượt nghe, số POI, phân bổ ngôn ngữ từ bảng ListeningEvent.
 * - Quản lý truy vấn bảng 'AuditEvent' phục vụ hiển thị và xuất báo cáo CSV.
 * ==============================================================================
 */

import { Injectable } from '@nestjs/common';
import { Language, ListeningMode, ListeningStatus, PoiStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service.js';
import { CreatePoiDto, UpdatePoiDto } from '../poi/dto.js';
import { UpsertNarrationDto } from './dto.js';
import { computeLiveMetrics, LIVE_TTL_SECONDS } from './live-metrics.js';

export interface LiveMetrics {
  onlineVisitors: number;
  liveListeners: number;
  preparingSessions: number;
  playingSessions: number;
  activeSessions: number;
  speakingCount: number;
  walkingCount: number;
}

/**
 * Tính toán đồng nhất các chỉ số trực tuyến & đang nghe từ VisitorSession và ListeningSession.
 */
export function computeLiveMetrics(
  activeVisitorSessions: Array<{ visitorId: string; isActive?: boolean; isSpeaking?: boolean }>,
  activeListeningSessions: Array<{ visitorId: string; status: ListeningStatus }>,
): LiveMetrics {
  const activeVisitors = activeVisitorSessions.filter((v) => v.isActive !== false);
  const activeVisitorIds = new Set(activeVisitors.map((v) => v.visitorId));

  const activeSessionsForOnlineVisitors = activeListeningSessions.filter(
    (s) =>
      activeVisitorIds.has(s.visitorId) &&
      (s.status === ListeningStatus.PLAYING || s.status === ListeningStatus.PREPARING),
  );

  const playingList = activeSessionsForOnlineVisitors.filter(
    (s) => s.status === ListeningStatus.PLAYING,
  );
  const preparingList = activeSessionsForOnlineVisitors.filter(
    (s) => s.status === ListeningStatus.PREPARING,
  );

  const listenerIds = new Set(playingList.map((s) => s.visitorId));
  for (const v of activeVisitors) {
    if (v.isSpeaking) {
      listenerIds.add(v.visitorId);
    }
  }

  const onlineVisitors = activeVisitorIds.size;
  const liveListeners = listenerIds.size;
  const preparingSessions = preparingList.length;
  const playingSessions = playingList.length;
  const activeSessions = liveListeners + preparingSessions;
  const speakingCount = liveListeners;
  const walkingCount = Math.max(0, onlineVisitors - speakingCount);

  return {
    onlineVisitors,
    liveListeners,
    preparingSessions,
    playingSessions,
    activeSessions,
    speakingCount,
    walkingCount,
  };
}

@Injectable()
export class AdminRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Trả về riêng các chỉ số trực tiếp (Live Radar & Active Listeners) cho GET /api/admin/live.
   */
  async getLive() {
    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
    const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);

    const [activeVisitorSessions, activeListeningSessions] = await Promise.all([
      this.prisma.visitorSession.findMany({
        where: {
          isActive: true,
          lastSeenAt: { gte: twoMinutesAgo },
        },
        orderBy: { lastSeenAt: 'desc' },
        take: 100,
      }),
      this.prisma.listeningSession.findMany({
        where: {
          status: { in: [ListeningStatus.PLAYING, ListeningStatus.PREPARING] },
          lastHeartbeatAt: { gte: tenMinutesAgo },
        },
        include: { poi: { select: { id: true, name: true } } },
        orderBy: { lastHeartbeatAt: 'desc' },
        take: 100,
      }),
    ]);

    const liveMetrics = computeLiveMetrics(activeVisitorSessions, activeListeningSessions);
    const mappedLiveSessions = activeListeningSessions.map((s) => ({
      id: s.id,
      visitorId: s.visitorId,
      poiId: s.poiId,
      poiName: s.poi ? s.poi.name : s.poiId,
      language: s.language,
      mode: s.mode,
      status: s.status,
      startedAt: s.startedAt,
      lastHeartbeatAt: s.lastHeartbeatAt,
      durationSeconds: s.durationSeconds,
      errorMessage: s.errorMessage,
    }));

    return {
      ...liveMetrics,
      liveMetrics,
      activeVisitorsCount: liveMetrics.onlineVisitors,
      concurrentListenersCount: liveMetrics.liveListeners,
      activeListeningSessionsCount: liveMetrics.activeSessions,
      activeSessionsCount: liveMetrics.activeSessions,
      preparingSessionsCount: liveMetrics.preparingSessions,
      playingSessionsCount: liveMetrics.playingSessions,
      activeVisitorSessions,
      liveListeningSessions: mappedLiveSessions,
    };
  }

  /**
   * Thống kê tổng hợp toàn diện phục vụ Admin Dashboard (Nhóm A & Nhóm B)
   */
  async getStats() {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    sevenDaysAgo.setHours(0, 0, 0, 0);

    const [
      liveSnapshot,
      totalVisits,
      todayVisits,
      totalPois,
      publishedPois,
      draftPois,
      totalNarrations,
      totalTours,
      totalListeningEvents,
      completedSessionsCount,
      errorSessionsCount,
      activeVisitorSessions,
      activeLiveListeningSessions,
      recentListeningSessions,
      totalLanguages,
      availableLanguagesCount,
      topPois,
      modeGroups,
      languageGroups,
      recentEvents,
      recentAudits,
      recentVisits,
      accessByLang,
      accessBySource,
      accessByDevice,
      visitsLast7Days,
      topVisitedPoisRaw,
    ] = await Promise.all([
      // Nguồn chuẩn duy nhất cho toàn bộ chỉ số trực tuyến (TTL 45s)
      this.getLiveSnapshot(LIVE_TTL_SECONDS),

      // Lượt truy cập
      this.prisma.accessEvent.count(),
      this.prisma.accessEvent.count({ where: { createdAt: { gte: todayStart } } }),

      // POI & Nội dung
      this.prisma.poi.count(),
      this.prisma.poi.count({ where: { status: PoiStatus.PUBLISHED } }),
      this.prisma.poi.count({ where: { status: PoiStatus.DRAFT } }),
      this.prisma.narration.count(),
      this.prisma.tour.count(),

      // Lượt nghe tích lũy
      this.prisma.listeningEvent.count(),
      this.prisma.listeningEvent.count({
        where: { status: ListeningStatus.COMPLETED },
      }),
      this.prisma.listeningEvent.count({
        where: { status: ListeningStatus.ERROR },
      }),

      // Telemetry du khách online (cửa sổ 2 phút cho heartbeat thời gian thực)
      this.prisma.visitorSession.findMany({
        where: {
          isActive: true,
          lastSeenAt: { gte: twoMinutesAgo },
        },
        orderBy: { lastSeenAt: 'desc' },
        take: 100,
      }),

      // Các phiên đang hoạt động (PLAYING / PREPARING trong 10 phút gần nhất)
      this.prisma.listeningSession.findMany({
        where: {
          status: { in: [ListeningStatus.PLAYING, ListeningStatus.PREPARING] },
          lastHeartbeatAt: { gte: tenMinutesAgo },
        },
        include: { poi: { select: { id: true, name: true } } },
        orderBy: { lastHeartbeatAt: 'desc' },
        take: 100,
      }),

      // Danh sách phiên nghe gần nhất cho bảng theo dõi
      this.prisma.listeningSession.findMany({
        include: { poi: { select: { id: true, name: true } } },
        orderBy: { lastHeartbeatAt: 'desc' },
        take: 50,
      }),

      // Ngôn ngữ
      this.prisma.languageCatalog.count(),
      this.prisma.languageCatalog.count({ where: { isAvailable: true } }),

      // Top POI được nghe
      this.prisma.listeningEvent.groupBy({
        by: ['poiId'],
        _count: { poiId: true },
        orderBy: { _count: { poiId: 'desc' } },
        take: 5,
      }),

      // Phân bổ chế độ & ngôn ngữ nghe
      this.prisma.listeningEvent.groupBy({
        by: ['mode'],
        _count: { mode: true },
      }),
      this.prisma.listeningEvent.groupBy({
        by: ['language'],
        _count: { language: true },
      }),

      // Nhật ký gần nhất
      this.prisma.listeningEvent.findMany({
        take: 30,
        orderBy: { createdAt: 'desc' },
        include: { poi: { select: { id: true, name: true } } },
      }),
      this.prisma.auditEvent.findMany({
        take: 20,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.accessEvent.findMany({
        take: 20,
        orderBy: { createdAt: 'desc' },
        include: { poi: { select: { id: true, name: true } } },
      }),

      // Phân tích truy cập
      this.prisma.accessEvent.groupBy({
        by: ['language'],
        _count: { language: true },
      }),
      this.prisma.accessEvent.groupBy({
        by: ['source'],
        _count: { source: true },
      }),
      this.prisma.accessEvent.groupBy({
        by: ['deviceType'],
        _count: { deviceType: true },
      }),
      this.prisma.accessEvent.findMany({
        where: { createdAt: { gte: sevenDaysAgo } },
        select: { createdAt: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.accessEvent.groupBy({
        by: ['poiId'],
        where: { poiId: { not: null } },
        _count: { poiId: true },
        orderBy: { _count: { poiId: 'desc' } },
        take: 5,
      }),
    ]);

    // Tính toán đồng nhất các chỉ số trực tuyến & đang nghe qua computeLiveMetrics
    const liveMetrics = computeLiveMetrics(activeVisitorSessions, activeLiveListeningSessions);

    // Lấy tên các POI cho topPois
    const topPoiIds = topPois.map((p) => p.poiId);
    const topVisitedPoiIds = topVisitedPoisRaw
      .map((p) => p.poiId)
      .filter((id): id is string => Boolean(id));

    const allNeededPoiIds = Array.from(new Set([...topPoiIds, ...topVisitedPoiIds]));
    const poiDetails = await this.prisma.poi.findMany({
      where: { id: { in: allNeededPoiIds } },
      select: { id: true, name: true },
    });
    const nameMap = new Map(poiDetails.map((p) => [p.id, p.name]));

    // Gom dữ liệu lượt nghe theo chế độ
    const byMode: Record<ListeningMode, number> = {
      AUTO: 0,
      MANUAL: 0,
    };
    for (const item of modeGroups) {
      byMode[item.mode] = item._count.mode;
    }

    // Gom dữ liệu lượt nghe theo ngôn ngữ
    const byLanguage: Record<string, number> = {};
    for (const item of languageGroups) {
      byLanguage[item.language] = item._count.language;
    }

    // Xử lý biểu đồ truy cập 7 ngày
    const countsByDate = new Map<string, number>();
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().split('T')[0];
      countsByDate.set(key, 0);
    }
    for (const ev of visitsLast7Days) {
      const key = ev.createdAt.toISOString().split('T')[0];
      if (countsByDate.has(key)) {
        countsByDate.set(key, (countsByDate.get(key) || 0) + 1);
      }
    }
    const visitsByDate = Array.from(countsByDate.entries()).map(([date, count]) => ({
      date,
      count,
    }));

    const mappedVisitsBySource = accessBySource.map((b) => ({
      source: b.source,
      count: b._count.source,
    }));

    const seenSessionIds = new Set<string>();
    const combinedSessions = [...activeLiveListeningSessions, ...recentListeningSessions].filter((s) => {
      if (seenSessionIds.has(s.id)) return false;
      seenSessionIds.add(s.id);
      return true;
    });

    const mappedLiveSessions = combinedSessions.map((s) => ({
      id: s.id,
      visitorId: s.visitorId,
      poiId: s.poiId,
      poiName: s.poi ? s.poi.name : (nameMap.get(s.poiId) || s.poiId),
      language: s.language,
      mode: s.mode,
      status: s.status,
      startedAt: s.startedAt,
      lastHeartbeatAt: s.lastHeartbeatAt,
      durationSeconds: s.durationSeconds,
      errorMessage: s.errorMessage,
    }));
    const mappedRecentEvents = recentEvents.map((e) => ({
      ...e,
      poiName: e.poi ? e.poi.name : (nameMap.get(e.poiId) || e.poiId),
    }));

    return {
      // ══════════════════════════════════════════════
      // NHÓM A — THỐNG KÊ TỔNG QUAN
      // ══════════════════════════════════════════════
      totalVisits,
      totalAccessEvents: totalVisits,
      todayVisits,
      todayAccessEvents: todayVisits,
      totalListeningEvents,
      totalListenings: totalListeningEvents,
      liveMetrics,
      onlineVisitors: liveMetrics.onlineVisitors,
      liveListeners: liveMetrics.liveListeners,
      preparingSessions: liveMetrics.preparingSessions,
      activeListeningSessionsCount: liveMetrics.activeSessions,
      activeSessionsCount: liveMetrics.activeSessions,
      concurrentListenersCount: liveMetrics.liveListeners,
      preparingSessionsCount: liveMetrics.preparingSessions,
      playingSessionsCount: liveMetrics.playingSessions,
      completedSessionsCount,
      completedListenings: completedSessionsCount,
      errorSessionsCount,
      totalPois,
      publishedPois,
      draftPois,
      totalNarrations,
      totalTours,
      totalLanguages: totalLanguages || 20,
      availableLanguagesCount: availableLanguagesCount || 20,
      activeVisitorsCount: liveMetrics.onlineVisitors,

      // ══════════════════════════════════════════════
      // NHÓM B — TRẠNG THÁI NGHE TRỰC TIẾP & CHI TIẾT
      // ══════════════════════════════════════════════
      liveListeningSessions: mappedLiveSessions,
      activeVisitorSessions,
      byMode,
      byLanguage,
      topPois: topPois.map((p) => ({
        poiId: p.poiId,
        name: nameMap.get(p.poiId) ?? p.poiId,
        count: p._count.poiId,
      })),
      topVisitedPois: topVisitedPoisRaw.map((p) => ({
        poiId: p.poiId ?? '',
        name: (p.poiId && nameMap.get(p.poiId)) || 'Vào trang chủ / Tour',
        count: p._count.poiId,
      })),
      visitsByDate,
      visitsByLanguage: accessByLang.map((b) => ({ language: b.language, count: b._count.language })),
      visitsBySource: mappedVisitsBySource,
      accessBySource: mappedVisitsBySource,
      visitsByDevice: accessByDevice.map((b) => ({ deviceType: b.deviceType || 'Unknown', count: b._count.deviceType })),
      recentEvents: mappedRecentEvents,
      recentListenings: mappedRecentEvents,
      recentAudits,
      recentAuditEvents: recentAudits,
      recentVisits,
    };
  }

  async createPoi(dto: CreatePoiDto) {
    const poi = await this.prisma.poi.create({
      data: {
        name: dto.name,
        description: dto.description,
        latitude: dto.latitude,
        longitude: dto.longitude,
        category: dto.category,
        address: dto.address,
        activationRadius: dto.activationRadius,
        priority: dto.priority,
        imageUrl: dto.imageUrl,
        status: dto.status ?? PoiStatus.PUBLISHED,
      },
    });
    await this.recordAudit('CREATE_POI', 'POI', poi.id, { name: poi.name, status: poi.status });
    return poi;
  }

  async updatePoi(id: string, dto: UpdatePoiDto) {
    const poi = await this.prisma.poi.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.latitude !== undefined ? { latitude: dto.latitude } : {}),
        ...(dto.longitude !== undefined ? { longitude: dto.longitude } : {}),
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.address !== undefined ? { address: dto.address } : {}),
        ...(dto.activationRadius !== undefined ? { activationRadius: dto.activationRadius } : {}),
        ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
        ...(dto.imageUrl !== undefined ? { imageUrl: dto.imageUrl } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
      },
    });
    await this.recordAudit('UPDATE_POI', 'POI', poi.id, { name: poi.name, status: poi.status });
    return poi;
  }

  async updatePoiStatus(id: string, status: PoiStatus) {
    const poi = await this.prisma.poi.update({
      where: { id },
      data: { status },
    });
    const action = status === PoiStatus.PUBLISHED ? 'PUBLISH_POI' : 'DRAFT_POI';
    await this.recordAudit(action, 'POI', poi.id, { status });
    return poi;
  }

  async deletePoi(id: string) {
    const deleted = await this.prisma.poi.delete({ where: { id } });
    await this.recordAudit('DELETE_POI', 'POI', id, { name: deleted.name });
    return deleted;
  }

  async upsertNarration(poiId: string, dto: UpsertNarrationDto) {
    const data = {
      title: dto.title,
      content: dto.content,
      audioUrl: dto.audioUrl,
      durationSeconds: dto.durationSeconds,
    };
    const narration = await this.prisma.narration.upsert({
      where: { poiId_language: { poiId, language: dto.language } },
      create: { poiId, language: dto.language, ...data },
      update: data,
    });
    await this.recordAudit('UPSERT_NARRATION', 'NARRATION', narration.id, {
      poiId,
      language: dto.language,
      title: dto.title,
    });
    return narration;
  }

  async updateNarrationAudio(
    poiId: string,
    language: Language,
    audioUrl: string,
    durationSeconds?: number,
  ) {
    const poi = await this.prisma.poi.findUnique({
      where: { id: poiId },
      select: { name: true, description: true },
    });

    const narration = await this.prisma.narration.upsert({
      where: { poiId_language: { poiId, language } },
      create: {
        poiId,
        language,
        title: poi?.name ?? 'Audio Guide',
        content: poi?.description ?? '',
        audioUrl,
        ...(durationSeconds !== undefined ? { durationSeconds } : {}),
      },
      update: {
        audioUrl,
        ...(durationSeconds !== undefined ? { durationSeconds } : {}),
      },
    });

    await this.recordAudit('UPLOAD_AUDIO', 'NARRATION', narration.id, {
      poiId,
      language,
      audioUrl,
    });
    return narration;
  }

  listAuditEvents(take = 50) {
    return this.prisma.auditEvent.findMany({
      take,
      orderBy: { createdAt: 'desc' },
    });
  }

  recordAudit(action: string, entityType: string, entityId: string, metadata?: Record<string, unknown>) {
    return this.prisma.auditEvent.create({
      data: {
        action,
        entityType,
        entityId,
        metadata: metadata ? JSON.stringify(metadata) : null,
      },
    });
  }
}