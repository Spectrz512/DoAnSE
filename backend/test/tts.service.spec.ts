import { mkdtempSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Language } from '@prisma/client';
import { AudioFolderStore } from '../src/tts/audio-folder.store.js';
import { buildAudioFilename, TtsService } from '../src/tts/tts.service.js';
import type { TtsRepository } from '../src/tts/tts.repository.js';
import type { PoiService } from '../src/poi/poi.service.js';

describe('TtsService (Text -> TTS -> Audio -> Folder 1 & Folder 2)', () => {
  let root: string;
  let store: AudioFolderStore;

  const narration = {
    id: 'nar-1',
    poiId: 'dinh-doc-lap',
    language: Language.vi,
    title: 'Dinh Độc Lập',
    content: 'Dinh Độc Lập là nơi ghi dấu ngày thống nhất đất nước.',
    audioUrl: null,
  };
  const fakeAudio = Buffer.from('ID3-fake-mp3-bytes');

  function build(overrides: { narration?: typeof narration | null; audio?: Buffer } = {}) {
    const repository = {
      findNarration: vi.fn().mockResolvedValue(overrides.narration === undefined ? narration : overrides.narration),
      setAudioUrl: vi.fn().mockResolvedValue({}),
      recordAudit: vi.fn().mockResolvedValue({}),
    };
    const poi = { generateTtsAudio: vi.fn().mockResolvedValue(overrides.audio ?? fakeAudio) };
    const service = new TtsService(poi as unknown as PoiService, repository as unknown as TtsRepository, store);
    return { service, repository, poi };
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tts-test-'));
    process.env.UPLOADS_DIR = join(root, 'uploads');
    delete process.env.TTS_OUTPUT_DIR;
    delete process.env.TTS_PUBLISH_DIR;
    store = new AudioFolderStore();
  });

  afterEach(() => {
    delete process.env.UPLOADS_DIR;
    rmSync(root, { recursive: true, force: true });
  });

  it('generate: đọc văn bản Narration, gọi TTS và lưu file MP3 vào folder 1', async () => {
    const { service, repository, poi } = build();
    const result = await service.generate({ poiId: 'dinh-doc-lap', language: Language.vi });

    expect(poi.generateTtsAudio).toHaveBeenCalledWith(narration.content, Language.vi);
    expect(result.filename).toBe('dinh-doc-lap-vi.mp3');
    expect(result.folder1).toBe('uploads/tts-output');
    expect(existsSync(join(store.folder1, 'dinh-doc-lap-vi.mp3'))).toBe(true);
    expect(readFileSync(join(store.folder1, 'dinh-doc-lap-vi.mp3'))).toEqual(fakeAudio);
    expect(existsSync(join(store.folder2, 'dinh-doc-lap-vi.mp3'))).toBe(false);
    expect(repository.recordAudit).toHaveBeenCalledWith('TTS_GENERATE', 'dinh-doc-lap-vi', expect.any(Object));
  });

  it('generate: báo 404 khi POI chưa có bản thuyết minh ngôn ngữ đó', async () => {
    const { service, poi } = build({ narration: null });
    await expect(service.generate({ poiId: 'khong-co', language: Language.ko })).rejects.toThrowError('Không có bản thuyết minh');
    expect(poi.generateTtsAudio).not.toHaveBeenCalled();
  });

  it('generate: báo 502 khi máy chủ TTS không trả về âm thanh và không tạo file rỗng', async () => {
    const { service } = build({ audio: Buffer.alloc(0) });
    await expect(service.generate({ poiId: 'dinh-doc-lap', language: Language.vi })).rejects.toThrowError('Không thể tạo âm thanh');
    expect(existsSync(join(store.folder1, 'dinh-doc-lap-vi.mp3'))).toBe(false);
  });

  it('transfer (move): chuyển file từ folder 1 sang folder 2 và cập nhật audioUrl', async () => {
    const { service, repository } = build();
    await service.generate({ poiId: 'dinh-doc-lap', language: Language.vi });
    const result = await service.transfer({ poiId: 'dinh-doc-lap', language: Language.vi });

    expect(result.mode).toBe('move');
    expect(result.audioUrl).toBe('/uploads/audio/dinh-doc-lap-vi.mp3');
    expect(existsSync(join(store.folder1, 'dinh-doc-lap-vi.mp3'))).toBe(false);
    expect(readFileSync(join(store.folder2, 'dinh-doc-lap-vi.mp3'))).toEqual(fakeAudio);
    expect(repository.setAudioUrl).toHaveBeenCalledWith('dinh-doc-lap', Language.vi, '/uploads/audio/dinh-doc-lap-vi.mp3');
    expect(repository.recordAudit).toHaveBeenCalledWith('TTS_TRANSFER', 'dinh-doc-lap-vi', expect.any(Object));
  });

  it('transfer (copy): giữ lại file ở folder 1 và có thêm file ở folder 2', async () => {
    const { service } = build();
    await service.generate({ poiId: 'dinh-doc-lap', language: Language.vi });
    await service.transfer({ poiId: 'dinh-doc-lap', language: Language.vi, mode: 'copy' });

    expect(existsSync(join(store.folder1, 'dinh-doc-lap-vi.mp3'))).toBe(true);
    expect(existsSync(join(store.folder2, 'dinh-doc-lap-vi.mp3'))).toBe(true);
  });

  it('transfer: báo 404 khi chưa sinh audio ở folder 1 và không đổi audioUrl', async () => {
    const { service, repository } = build();
    await expect(service.transfer({ poiId: 'dinh-doc-lap', language: Language.vi })).rejects.toThrowError('Chưa có file');
    expect(repository.setAudioUrl).not.toHaveBeenCalled();
  });

  it('list: liệt kê file đang có ở cả folder 1 và folder 2', async () => {
    const { service } = build();
    await mkdir(store.folder2, { recursive: true });
    await writeFile(join(store.folder2, 'sample.mp3'), 'x');
    await service.generate({ poiId: 'dinh-doc-lap', language: Language.vi });

    const result = await service.list();
    expect(result.folder1.path).toBe('uploads/tts-output');
    expect(result.folder1.files.map((f) => f.filename)).toEqual(['dinh-doc-lap-vi.mp3']);
    expect(result.folder2.path).toBe('uploads/audio');
    expect(result.folder2.files.map((f) => f.filename)).toEqual(['sample.mp3']);
  });

  it('buildAudioFilename: loại ký tự nguy hiểm khỏi tên file', () => {
    expect(buildAudioFilename('../etc/passwd', Language.en)).toBe('___etc_passwd-en.mp3');
    expect(buildAudioFilename('dinh-doc-lap', Language.zh_TW)).toBe('dinh-doc-lap-zh_TW.mp3');
  });
});
