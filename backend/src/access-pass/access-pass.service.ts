/**
 * ==============================================================================
 * MODULE: ACCESS PASS (MÃ VÉ THAM QUAN QR)
 * TẦNG: BUSINESS LOGIC LAYER (QUY TẮC THỜI HẠN VÉ 72H)
 * ==============================================================================
 * Vai trò:
 * - Sinh mã vé ngẫu nhiên, kiểm tra trạng thái kích hoạt và thời hạn 72 giờ.
 * ==============================================================================
 */

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Language, PassStatus } from '@prisma/client';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { AccessPassRepository } from './access-pass.repository.js';
import { ActivateAccessPassDto, CreateAccessPassDto, VerifyDailyQrDto } from './dto.js';

const DAILY_QR_SESSION_MS = 24 * 60 * 60 * 1000;
const QR_EXPIRED_MESSAGE =
  'Mã QR đã hết hạn (quá 24h hoặc đã sang ngày mới). Vui lòng quét mã QR mới.';

/**
 * Lấy ngày hiện tại theo múi giờ Việt Nam (Asia/Ho_Chi_Minh, định dạng YYYY-MM-DD).
 */
function formatHoChiMinhDate(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/**
 * Tính mốc 00:00:00 của ngày hôm sau theo giờ Việt Nam (UTC+7, không có DST).
 */
function getNextHoChiMinhMidnightMs(qrDate: string): number {
  const startOfDayMs = new Date(`${qrDate}T00:00:00+07:00`).getTime();
  return startOfDayMs + DAILY_QR_SESSION_MS;
}

@Injectable()
export class AccessPassService {
  constructor(private readonly repository: AccessPassRepository) {}

  private getQrSecret(): string {
    return (process.env.QR_TOKEN_SECRET || 'saigon-di-san-qr-secret').trim();
  }

  private signDailyQr(poiId: string | undefined, qrDate: string): string {
    const normalizedPoi = (poiId || 'all').trim() || 'all';
    return createHmac('sha256', this.getQrSecret())
      .update(`${normalizedPoi}:${qrDate}`)
      .digest('hex');
  }

  /**
   * Sinh token QR hiệu lực trong ngày hiện tại (múi giờ Asia/Ho_Chi_Minh).
   * Trả về qrDate, qrToken, issuedAt, expiresAt (23:59:59+07:00) và ttlSeconds đến 00:00 hôm sau.
   */
  getDailyQr(poiId?: string, now: Date = new Date()) {
    const qrDate = formatHoChiMinhDate(now);
    const qrToken = this.signDailyQr(poiId, qrDate);
    const nextMidnightMs = getNextHoChiMinhMidnightMs(qrDate);
    const ttlSeconds = Math.max(0, Math.ceil((nextMidnightMs - now.getTime()) / 1000));
    const expiresAt = new Date(nextMidnightMs - 1000).toISOString();

    return {
      poiId: (poiId || '').trim(),
      qrDate,
      qrToken,
      issuedAt: now.toISOString(),
      expiresAt,
      ttlSeconds,
    };
  }

  /**
   * Xác thực chữ ký HMAC và ngày hiệu lực của mã QR hàng ngày.
   * - Hợp lệ: cấp phiên sử dụng 24h (sessionExpiresAt).
   * - Sai chữ ký hoặc đã sang ngày mới / quá 24h: trả về { valid: false, reason: 'QR_EXPIRED' }.
   */
  verifyDailyQr(dto: VerifyDailyQrDto, now: Date = new Date()) {
    const qrDate = (dto.qrDate || '').trim();
    const qrToken = (dto.qrToken || '').trim();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(qrDate) || !qrToken) {
      return {
        valid: false,
        reason: 'QR_EXPIRED' as const,
        message: QR_EXPIRED_MESSAGE,
      };
    }

    const today = formatHoChiMinhDate(now);
    const issuedDayStartMs = new Date(`${qrDate}T00:00:00+07:00`).getTime();
    const ageMs = now.getTime() - issuedDayStartMs;

    if (qrDate !== today || Number.isNaN(issuedDayStartMs) || ageMs < 0 || ageMs >= DAILY_QR_SESSION_MS) {
      return {
        valid: false,
        reason: 'QR_EXPIRED' as const,
        message: QR_EXPIRED_MESSAGE,
      };
    }

    const expectedToken = this.signDailyQr(dto.poiId, qrDate);
    const expectedBuf = Buffer.from(expectedToken, 'utf8');
    const providedBuf = Buffer.from(qrToken, 'utf8');

    const isMatch =
      expectedBuf.length === providedBuf.length && timingSafeEqual(expectedBuf, providedBuf);

    if (!isMatch) {
      return {
        valid: false,
        reason: 'QR_EXPIRED' as const,
        message: QR_EXPIRED_MESSAGE,
      };
    }

    return {
      valid: true,
      qrDate,
      sessionExpiresAt: now.getTime() + DAILY_QR_SESSION_MS,
    };
  }

  async create(dto: CreateAccessPassDto) {
    const code = dto.code || `QR-${randomBytes(4).toString('hex').toUpperCase()}`;
    const hours = dto.expiresInHours ?? 24;
    const expiresAt = new Date(Date.now() + hours * 3600 * 1000);

    return this.repository.create({
      code,
      tourId: dto.tourId ?? null,
      status: PassStatus.ACTIVE,
      expiresAt,
    });
  }

  async validateCode(code: string) {
    const pass = await this.repository.findByCode(code);
    if (!pass) {
      throw new NotFoundException(`Access pass với mã ${code} không tồn tại.`);
    }

    const now = new Date();
    const isExpired = pass.expiresAt ? pass.expiresAt < now : false;
    const isRevoked = pass.status === PassStatus.REVOKED;

    return {
      code: pass.code,
      status: isExpired ? PassStatus.EXPIRED : pass.status,
      isValid: !isExpired && !isRevoked,
      expiresAt: pass.expiresAt,
      tourId: pass.tourId,
    };
  }

  async activate(dto: ActivateAccessPassDto) {
    const code = dto.code.trim();
    let pass = await this.repository.findByCode(code);

    // Hỗ trợ chế độ Demo / Quick Pass: nếu pass chưa có trong DB mà có prefix DEMO hoặc PASS thì tự khởi tạo pass hợp lệ 24h
    if (!pass && (code.startsWith('DEMO-') || code.startsWith('PASS-') || code.startsWith('TOUR-'))) {
      pass = await this.create({
        code,
        expiresInHours: 24,
      });
    }

    if (!pass) {
      throw new NotFoundException(`Mã Access Pass [${code}] không hợp lệ hoặc chưa được đăng ký.`);
    }

    const now = new Date();
    if (pass.expiresAt && pass.expiresAt < now) {
      await this.repository.updateStatus(pass.id, PassStatus.EXPIRED);
      throw new BadRequestException('Mã Access Pass đã hết hạn sử dụng. Vui lòng quét mã QR mới.');
    }

    if (pass.status === PassStatus.REVOKED) {
      throw new BadRequestException('Mã Access Pass này đã bị thu hồi hoặc đã bị hủy.');
    }

    // Đánh dấu kích hoạt
    const updatedPass = await this.repository.updateStatus(
      pass.id,
      PassStatus.ACTIVE,
      pass.activatedAt ?? now,
      dto.deviceInfo
    );

    const lang = (dto.language ?? Language.vi) as Language;
    const packageData = await this.repository.getTourPackage(pass.tourId, lang);

    return {
      message: 'Kích hoạt Access Pass thành công! Dữ liệu tour đã sẵn sàng.',
      accessPass: {
        code: updatedPass.code,
        status: updatedPass.status,
        expiresAt: updatedPass.expiresAt,
        activatedAt: updatedPass.activatedAt,
      },
      language: lang,
      package: packageData,
    };
  }
}
