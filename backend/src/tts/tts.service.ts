/**
 * ==============================================================================
 * MODULE: TTS (TEXT-TO-SPEECH) -> AUDIO -> FOLDER 1 & FOLDER 2
 * TẦNG: BUSINESS LOGIC LAYER (LUẬT NGHIỆP VỤ)
 * ==============================================================================
 * Luồng xử lý:
 *   1. generate: đọc văn bản Narration -> gọi TTS -> lưu file MP3 vào FOLDER 1.
 *   2. transfer: chuyển (hoặc sao chép) file từ FOLDER 1 sang FOLDER 2
 *                -> cập nhật Narration.audioUrl trỏ tới file ở FOLDER 2.
 *   3. list: xem danh sách file đang có ở cả 2 thư mục.
 * Dùng lại PoiService.generateTtsAudio (Google Translate TTS, tự tách câu <= 175 ký tự).
 * ==============================================================================
 */

import { BadGatewayException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Language } from '@prisma/client';
import { PoiService } from '../poi/poi.service.js';
import { AudioFolderStore } from './audio-folder.store.js';
import type { GenerateTtsDto, TransferAudioDto } from './dto.js';
import { TtsRepository } from './tts.repository.js';

/** Tên file an toàn: chỉ giữ chữ, số, dấu gạch ngang và gạch dưới. */
export function buildAudioFilename(poiId: string, language: Language): string {
  const safePoi = poiId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeLang = String(language).replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${safePoi}-${safeLang}.mp3`;
}

@Injectable()
export class TtsService {
  constructor(
    private readonly poi: PoiService,
    private readonly repository: TtsRepository,
    private readonly store: AudioFolderStore,
  ) {}

  /** Bước 1: Text -> TTS -> file MP3 ở folder 1. */
  async generate(dto: GenerateTtsDto) {
    const narration = await this.repository.findNarration(dto.poiId, dto.language);
    if (!narration) {
      throw new NotFoundException(`Không có bản thuyết minh [${dto.language}] cho POI [${dto.poiId}].`);
    }
    const text = narration.content?.trim();
    if (!text) {
      throw new UnprocessableEntityException('Bản thuyết minh không có nội dung văn bản để chuyển thành giọng nói.');
    }

    const audio = await this.poi.generateTtsAudio(text, dto.language);
    if (!audio || audio.length === 0) {
      throw new BadGatewayException('Không thể tạo âm thanh từ máy chủ TTS. Kiểm tra kết nối mạng và thử lại.');
    }

    const filename = buildAudioFilename(dto.poiId, dto.language);
    await this.store.saveToFolder1(filename, audio);

    await this.repository.recordAudit('TTS_GENERATE', `${dto.poiId}-${dto.language}`, {
      filename,
      folder1: this.store.label(this.store.folder1),
      size: audio.length,
      textLength: text.length,
    });

    return {
      poiId: dto.poiId,
      language: dto.language,
      filename,
      size: audio.length,
      textLength: text.length,
      folder1: this.store.label(this.store.folder1),
      saved: `${this.store.label(this.store.folder1)}/${filename}`,
      nextStep: 'POST /api/admin/tts/transfer để chuyển file sang folder 2',
    };
  }

  /** Bước 2: chuyển file từ folder 1 sang folder 2 rồi cập nhật audioUrl. */
  async transfer(dto: TransferAudioDto) {
    const narration = await this.repository.findNarration(dto.poiId, dto.language);
    if (!narration) {
      throw new NotFoundException(`Không có bản thuyết minh [${dto.language}] cho POI [${dto.poiId}].`);
    }

    const filename = buildAudioFilename(dto.poiId, dto.language);
    if (!this.store.existsInFolder1(filename)) {
      throw new NotFoundException(`Chưa có file [${filename}] ở folder 1. Hãy gọi POST /api/admin/tts/generate trước.`);
    }

    const mode = dto.mode ?? 'move';
    await this.store.transfer(filename, mode);

    const audioUrl = this.store.publicUrl(filename);
    if (audioUrl) {
      await this.repository.setAudioUrl(dto.poiId, dto.language, audioUrl);
    }

    await this.repository.recordAudit('TTS_TRANSFER', `${dto.poiId}-${dto.language}`, {
      filename,
      mode,
      from: this.store.label(this.store.folder1),
      to: this.store.label(this.store.folder2),
      audioUrl,
    });

    return {
      poiId: dto.poiId,
      language: dto.language,
      filename,
      mode,
      from: `${this.store.label(this.store.folder1)}/${filename}`,
      to: `${this.store.label(this.store.folder2)}/${filename}`,
      audioUrl,
    };
  }

  /** Xem nhanh file đang có ở cả 2 thư mục (dùng để minh chứng khi demo). */
  async list() {
    const [files1, files2] = await Promise.all([
      this.store.list(this.store.folder1),
      this.store.list(this.store.folder2),
    ]);
    return {
      folder1: { path: this.store.label(this.store.folder1), count: files1.length, files: files1 },
      folder2: { path: this.store.label(this.store.folder2), count: files2.length, files: files2 },
    };
  }
}
