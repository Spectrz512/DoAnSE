import { mkdtempSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PoiService } from '../src/poi/poi.service.js';
import { AdminKeyGuard } from '../src/admin/admin-key.guard.js';
import { AudioFolderStore } from '../src/tts/audio-folder.store.js';
import { TtsController } from '../src/tts/tts.controller.js';
import { TtsRepository } from '../src/tts/tts.repository.js';
import { TtsService } from '../src/tts/tts.service.js';

describe('TtsController (HTTP: guard, validation, Folder 1 -> Folder 2)', () => {
  let app: INestApplication;
  let root: string;
  const key = { 'x-admin-key': 'local-admin-key-change-me' };

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'tts-http-'));
    process.env.UPLOADS_DIR = join(root, 'uploads');

    const moduleRef = await Test.createTestingModule({
      controllers: [TtsController],
      providers: [
        TtsService,
        AudioFolderStore,
        AdminKeyGuard,
        {
          provide: TtsRepository,
          useValue: {
            findNarration: vi.fn().mockImplementation((poiId: string, language: string) =>
              poiId === 'dinh-doc-lap'
                ? Promise.resolve({ id: 'n1', poiId, language, title: 'Dinh', content: 'Xin chào du khách.', audioUrl: null })
                : Promise.resolve(null),
            ),
            setAudioUrl: vi.fn().mockResolvedValue({}),
            recordAudit: vi.fn().mockResolvedValue({}),
          },
        },
        { provide: PoiService, useValue: { generateTtsAudio: vi.fn().mockResolvedValue(Buffer.from('mp3-bytes')) } },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    delete process.env.UPLOADS_DIR;
    rmSync(root, { recursive: true, force: true });
  });

  it('từ chối 401 khi thiếu x-admin-key', async () => {
    await request(app.getHttpServer()).post('/api/admin/tts/generate').send({ poiId: 'dinh-doc-lap', language: 'vi' }).expect(401);
  });

  it('từ chối 400 khi ngôn ngữ không hợp lệ', async () => {
    await request(app.getHttpServer()).post('/api/admin/tts/generate').set(key).send({ poiId: 'dinh-doc-lap', language: 'xx' }).expect(400);
  });

  it('trả 404 khi POI không có bản thuyết minh', async () => {
    await request(app.getHttpServer()).post('/api/admin/tts/generate').set(key).send({ poiId: 'khong-co', language: 'vi' }).expect(404);
  });

  it('chạy trọn luồng: generate -> folder 1, transfer -> folder 2, files để kiểm tra', async () => {
    const server = app.getHttpServer();

    const gen = await request(server).post('/api/admin/tts/generate').set(key).send({ poiId: 'dinh-doc-lap', language: 'vi' }).expect(201);
    expect(gen.body.filename).toBe('dinh-doc-lap-vi.mp3');
    expect(gen.body.folder1).toBe('uploads/tts-output');
    expect(existsSync(join(root, 'uploads', 'tts-output', 'dinh-doc-lap-vi.mp3'))).toBe(true);

    const before = await request(server).get('/api/admin/tts/files').set(key).expect(200);
    expect(before.body.folder1.count).toBe(1);
    expect(before.body.folder2.count).toBe(0);

    const tr = await request(server).post('/api/admin/tts/transfer').set(key).send({ poiId: 'dinh-doc-lap', language: 'vi' }).expect(201);
    expect(tr.body.audioUrl).toBe('/uploads/audio/dinh-doc-lap-vi.mp3');
    expect(tr.body.from).toBe('uploads/tts-output/dinh-doc-lap-vi.mp3');
    expect(tr.body.to).toBe('uploads/audio/dinh-doc-lap-vi.mp3');

    const after = await request(server).get('/api/admin/tts/files').set(key).expect(200);
    expect(after.body.folder1.count).toBe(0);
    expect(after.body.folder2.files.map((f: { filename: string }) => f.filename)).toEqual(['dinh-doc-lap-vi.mp3']);
  });
});
