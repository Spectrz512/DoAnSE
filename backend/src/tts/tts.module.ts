import { Module } from '@nestjs/common';
import { AdminKeyGuard } from '../admin/admin-key.guard.js';
import { PoiModule } from '../poi/poi.module.js';
import { AudioFolderStore } from './audio-folder.store.js';
import { TtsController } from './tts.controller.js';
import { TtsRepository } from './tts.repository.js';
import { TtsService } from './tts.service.js';

@Module({
  imports: [PoiModule],
  controllers: [TtsController],
  providers: [TtsService, TtsRepository, AudioFolderStore, AdminKeyGuard],
})
export class TtsModule {}
