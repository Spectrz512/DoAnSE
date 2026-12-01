# Text-to-Speech → Audio → Folder 1 & Folder 2

Chức năng: lấy văn bản thuyết minh của một POI, đọc thành file MP3 bằng TTS, lưu vào **folder 1**, sau đó chuyển file sang **folder 2** và cập nhật đường dẫn audio của bản thuyết minh.

## Hai thư mục
| Thư mục | Mặc định | Biến môi trường đổi đường dẫn | Vai trò |
|---|---|---|---|
| Folder 1 | `backend/uploads/tts-output` | `TTS_OUTPUT_DIR` | Nơi lưu file vừa sinh từ TTS |
| Folder 2 | `backend/uploads/audio` | `TTS_PUBLISH_DIR` | Thư mục web phát audio (`/uploads/audio/...`) |

Muốn đổi tên hoặc vị trí hai thư mục thì đặt biến môi trường, không cần sửa code. Cả hai thư mục nằm trong `backend/uploads`, đã được Docker mount ra máy thật (`./backend/uploads:/app/uploads`).

## Luồng xử lý
```mermaid
flowchart LR
  A[Narration.content<br/>văn bản thuyết minh] --> B[TTS<br/>PoiService.generateTtsAudio]
  B --> C[(Folder 1<br/>uploads/tts-output)]
  C -->|transfer: move hoặc copy| D[(Folder 2<br/>uploads/audio)]
  D --> E[Narration.audioUrl<br/>/uploads/audio/ten-file.mp3]
```

## API (cần header `x-admin-key`)
| Endpoint | Việc làm |
|---|---|
| `POST /api/admin/tts/generate` | Đọc `Narration`, gọi TTS, lưu `poiId-language.mp3` vào folder 1 |
| `POST /api/admin/tts/transfer` | Chuyển file từ folder 1 sang folder 2 (`mode`: `move` mặc định, hoặc `copy`), cập nhật `audioUrl` |
| `GET /api/admin/tts/files` | Xem file đang có ở folder 1 và folder 2 |

Body của `generate` và `transfer`: `{"poiId": "dinh-doc-lap", "language": "vi"}`.

## Demo bằng curl
```bash
KEY="local-admin-key-change-me"
curl -X POST http://localhost:3000/api/admin/tts/generate -H "x-admin-key: $KEY" -H "Content-Type: application/json" -d '{"poiId":"dinh-doc-lap","language":"vi"}'
curl http://localhost:3000/api/admin/tts/files -H "x-admin-key: $KEY"
curl -X POST http://localhost:3000/api/admin/tts/transfer -H "x-admin-key: $KEY" -H "Content-Type: application/json" -d '{"poiId":"dinh-doc-lap","language":"vi"}'
curl http://localhost:3000/api/admin/tts/files -H "x-admin-key: $KEY"
```
Sau `generate`, file nằm ở folder 1. Sau `transfer`, file ở folder 2 và mở được tại `http://localhost:8080/uploads/audio/dinh-doc-lap-vi.mp3`.

## Vị trí trong kiến trúc 3 lớp (`backend/src/tts/`)
| Tầng | File | Việc |
|---|---|---|
| Presentation | `tts.controller.ts`, `dto.ts` | Định tuyến, kiểm tra đầu vào, bảo vệ bằng `AdminKeyGuard` |
| Business Logic | `tts.service.ts` | Luồng generate, transfer, list; dùng lại `PoiService.generateTtsAudio` |
| Data Access | `tts.repository.ts`, `audio-folder.store.ts` | Prisma (đọc Narration, cập nhật `audioUrl`, ghi `AuditEvent`) và thao tác file ở hai thư mục |

Test: `backend/test/tts.service.spec.ts` (8 test), `backend/test/tts.controller.spec.ts` (4 test, gọi HTTP thật).

## Lưu ý
- TTS dùng endpoint Google Translate TTS đang có trong repo, không cần khóa nhưng cần mạng. Mất mạng thì `generate` trả 502, không tạo file rỗng.
- Mỗi lần gọi TTS tách văn bản thành các đoạn tối đa 175 ký tự và nối lại; `PoiService` giới hạn 15 đoạn cho mỗi lần, nên bản thuyết minh quá dài sẽ bị cắt phần cuối.
