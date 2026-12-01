/**
 * ==============================================================================
 * MODULE: TTS
 * TẦNG: DATA ACCESS LAYER (TRUY CẬP THƯ MỤC FILE AUDIO)
 * ==============================================================================
 * Vai trò:
 * - Quản lý 2 thư mục lưu audio:
 *     + Folder 1 (TTS_OUTPUT_DIR, mặc định uploads/tts-output): nơi lưu file vừa sinh từ TTS.
 *     + Folder 2 (TTS_PUBLISH_DIR, mặc định uploads/audio): thư mục web phát audio (/uploads/audio/...).
 * - Chỉ thao tác file, không chứa luật nghiệp vụ.
 * ==============================================================================
 */

import { Injectable } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';

export interface AudioFileInfo {
  filename: string;
  size: number;
  modifiedAt: string;
}

/** Tìm thư mục uploads giống cách app.setup.ts phục vụ đường dẫn /uploads. */
function resolveUploadsRoot(): string {
  if (process.env.UPLOADS_DIR) return process.env.UPLOADS_DIR;
  const candidates = [
    join(process.cwd(), 'uploads'),
    join(process.cwd(), 'backend', 'uploads'),
    join(process.cwd(), '..', 'uploads'),
  ];
  return candidates.find((p) => existsSync(p)) || candidates[0];
}

@Injectable()
export class AudioFolderStore {
  readonly uploadsRoot: string;
  readonly folder1: string;
  readonly folder2: string;

  constructor() {
    this.uploadsRoot = resolveUploadsRoot();
    this.folder1 = process.env.TTS_OUTPUT_DIR || join(this.uploadsRoot, 'tts-output');
    this.folder2 = process.env.TTS_PUBLISH_DIR || join(this.uploadsRoot, 'audio');
  }

  /** Nhãn ngắn gọn của thư mục để hiển thị, ví dụ "uploads/tts-output". */
  label(dir: string): string {
    const rel = relative(this.uploadsRoot, dir);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) return dir;
    return `uploads/${rel.split(sep).join('/')}`;
  }

  /** Đường dẫn web của file ở folder 2, ví dụ "/uploads/audio/abc.mp3". Null nếu folder 2 nằm ngoài uploads. */
  publicUrl(filename: string): string | null {
    const rel = relative(this.uploadsRoot, this.folder2);
    if (rel.startsWith('..') || isAbsolute(rel)) return null;
    const folderPart = rel ? `${rel.split(sep).join('/')}/` : '';
    return `/uploads/${folderPart}${filename}`;
  }

  async saveToFolder1(filename: string, data: Buffer): Promise<string> {
    await mkdir(this.folder1, { recursive: true });
    const target = join(this.folder1, filename);
    await writeFile(target, data);
    return target;
  }

  existsInFolder1(filename: string): boolean {
    return existsSync(join(this.folder1, filename));
  }

  /** Chuyển (move) hoặc sao chép (copy) file từ folder 1 sang folder 2. */
  async transfer(filename: string, mode: 'move' | 'copy'): Promise<{ from: string; to: string }> {
    await mkdir(this.folder2, { recursive: true });
    const from = join(this.folder1, filename);
    const to = join(this.folder2, filename);

    if (mode === 'copy') {
      await copyFile(from, to);
      return { from, to };
    }

    try {
      await rename(from, to);
    } catch (error) {
      // Khác ổ đĩa hoặc volume Docker khác nhau: rename báo EXDEV, chuyển sang sao chép rồi xóa.
      if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
      await copyFile(from, to);
      await unlink(from);
    }
    return { from, to };
  }

  async list(dir: string): Promise<AudioFileInfo[]> {
    if (!existsSync(dir)) return [];
    const names = await readdir(dir);
    const files: AudioFileInfo[] = [];
    for (const name of names) {
      if (name.startsWith('.')) continue;
      const info = await stat(join(dir, name));
      if (!info.isFile()) continue;
      files.push({ filename: name, size: info.size, modifiedAt: info.mtime.toISOString() });
    }
    return files.sort((a, b) => a.filename.localeCompare(b.filename));
  }
}
