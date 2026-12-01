/**
 * ==============================================================================
 * MODULE: ADMIN LIVE METRICS (NGUỒN TÍNH SỐ LIỆU TRỰC TUYẾN CHUẨN DUY NHẤT)
 * TẦNG: BUSINESS LOGIC LAYER
 * ==============================================================================
 * Vai trò:
 * - Dùng chung 1 ngưỡng TTL (45 giây gần nhất) để xác định tập activeVisitors.
 * - Tính duy nhất theo visitorId (distinct):
 *   + onlineVisitors: số visitorId đang trực tuyến (isActive=true & lastSeenAt >= now - 45s).
 *   + liveListeners: số visitorId thuộc activeVisitors có phiên PLAYING chưa quá TTL (luôn <= onlineVisitors).
 *   + preparingSessions: số visitorId thuộc activeVisitors có phiên PREPARING chưa quá TTL.
 *   + walkingVisitors: Math.max(0, onlineVisitors - liveListeners).
 *   + hottestPoi: điểm di tích có nhiều activeVisitors nhất.
 * ==============================================================================
 */

import { ListeningStatus } from '@prisma/client';

export const LIVE_TTL_SECONDS = 45;

export interface LiveVisitorRow {
  visitorId: string;
  isActive: boolean;
  lastSeenAt: Date | string;
  lastActivePoiId?: string | null;
  isSpeaking?: boolean;
}

export interface LiveListeningRow {
  visitorId: string;
  poiId: string;
  status: ListeningStatus;
  lastHeartbeatAt: Date | string;
  poi?: { id: string; name: string } | null;
}

export interface HottestPoiMetric {
  poiId: string;
  name: string;
  count: number;
}

export interface LiveMetricsSummary {
  ttlSeconds: number;
  onlineVisitors: number;
  liveListeners: number;
  preparingSessions: number;
  walkingVisitors: number;
  hottestPoi: HottestPoiMetric | null;
  activeVisitorIds: string[];
  liveListenerIds: string[];
  preparingVisitorIds: string[];
}

function toTimestampMs(value: Date | string | null | undefined): number {
  if (!value) return 0;
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

/**
 * Hàm tính toàn bộ chỉ số trực tuyến từ đúng 1 tập activeVisitors (TTL 45s).
 */
export function computeLiveMetrics(
  visitors: LiveVisitorRow[],
  listeningSessions: LiveListeningRow[],
  poiNameMap: Map<string, string> = new Map(),
  nowMs: number = Date.now(),
  ttlSeconds: number = LIVE_TTL_SECONDS,
): LiveMetricsSummary {
  const thresholdMs = nowMs - ttlSeconds * 1000;

  // 1. Lọc tập activeVisitors duy nhất theo visitorId trong ngưỡng TTL
  const activeVisitorMap = new Map<string, LiveVisitorRow>();
  for (const v of visitors) {
    if (!v.isActive) continue;
    const seenMs = toTimestampMs(v.lastSeenAt);
    if (seenMs < thresholdMs) continue;

    const existing = activeVisitorMap.get(v.visitorId);
    if (!existing || seenMs > toTimestampMs(existing.lastSeenAt)) {
      activeVisitorMap.set(v.visitorId, v);
    }
  }

  // 2. Lấy phiên nghe mới nhất còn hạn TTL cho từng visitorId thuộc activeVisitors
  const latestSessionByVisitor = new Map<string, LiveListeningRow>();
  const resolvedPoiNames = new Map<string, string>(poiNameMap);

  for (const s of listeningSessions) {
    if (s.poi?.id && s.poi?.name) {
      resolvedPoiNames.set(s.poi.id, s.poi.name);
    }
    if (!activeVisitorMap.has(s.visitorId)) continue;
    if (s.status !== ListeningStatus.PLAYING && s.status !== ListeningStatus.PREPARING) continue;

    const hbMs = toTimestampMs(s.lastHeartbeatAt);
    if (hbMs < thresholdMs) continue;

    const prev = latestSessionByVisitor.get(s.visitorId);
    if (!prev || hbMs > toTimestampMs(prev.lastHeartbeatAt)) {
      latestSessionByVisitor.set(s.visitorId, s);
    }
  }

  const liveListenerIds: string[] = [];
  const preparingVisitorIds: string[] = [];

  for (const [visitorId, session] of latestSessionByVisitor.entries()) {
    if (session.status === ListeningStatus.PLAYING) {
      liveListenerIds.push(visitorId);
    } else if (session.status === ListeningStatus.PREPARING) {
      preparingVisitorIds.push(visitorId);
    }
  }

  const onlineVisitors = activeVisitorMap.size;
  const liveListeners = liveListenerIds.length;
  const preparingSessions = preparingVisitorIds.length;
  const walkingVisitors = Math.max(0, onlineVisitors - liveListeners);

  // 3. Tính điểm nóng (hottestPoi) dựa trên currentPoiId hoặc poiId đang PLAYING
  const poiCountMap = new Map<string, number>();
  for (const [visitorId, visitor] of activeVisitorMap.entries()) {
    const session = latestSessionByVisitor.get(visitorId);
    const poiId =
      (session && session.status === ListeningStatus.PLAYING ? session.poiId : null) ||
      visitor.lastActivePoiId ||
      (session ? session.poiId : null) ||
      null;
    if (!poiId) continue;
    poiCountMap.set(poiId, (poiCountMap.get(poiId) ?? 0) + 1);
  }

  let hottestPoi: HottestPoiMetric | null = null;
  for (const [poiId, count] of poiCountMap.entries()) {
    if (!hottestPoi || count > hottestPoi.count) {
      hottestPoi = {
        poiId,
        name: resolvedPoiNames.get(poiId) || poiId,
        count,
      };
    }
  }

  return {
    ttlSeconds,
    onlineVisitors,
    liveListeners,
    preparingSessions,
    walkingVisitors,
    hottestPoi,
    activeVisitorIds: Array.from(activeVisitorMap.keys()),
    liveListenerIds,
    preparingVisitorIds,
  };
}
