/**
 * ==============================================================================
 * MODULE: TTS
 * TẦNG: DATA ACCESS LAYER (TRUY VẤN CSDL QUA PRISMA)
 * ==============================================================================
 * Vai trò:
 * - Đọc bản thuyết minh (Narration) để lấy văn bản cần đọc.
 * - Cập nhật audioUrl của Narration sau khi audio được chuyển sang folder 2.
 * - Ghi nhật ký kiểm toán (AuditEvent) cho 2 thao tác: sinh audio và chuyển audio.
 * ==============================================================================
 */

import { Injectable } from '@nestjs/common';
import type { Language } from '@prisma/client';
import { PrismaService } from '../database/prisma.service.js';

@Injectable()
export class TtsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findNarration(poiId: string, language: Language) {
    return this.prisma.narration.findUnique({
      where: { poiId_language: { poiId, language } },
      select: { id: true, poiId: true, language: true, title: true, content: true, audioUrl: true },
    });
  }

  setAudioUrl(poiId: string, language: Language, audioUrl: string) {
    return this.prisma.narration.update({
      where: { poiId_language: { poiId, language } },
      data: { audioUrl },
      select: { id: true, poiId: true, language: true, audioUrl: true },
    });
  }

  recordAudit(action: 'TTS_GENERATE' | 'TTS_TRANSFER', entityId: string, metadata: Record<string, unknown>) {
    return this.prisma.auditEvent.create({
      data: {
        action,
        entityType: 'NARRATION',
        entityId,
        actor: 'admin',
        metadata: JSON.stringify(metadata),
      },
    });
  }
}
