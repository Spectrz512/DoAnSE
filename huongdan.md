# HƯỚNG DẪN DỰ ÁN — GeoAudio Guide · Sài Gòn Di Sản

> Tài liệu này dành cho thành viên nhóm, giảng viên và lập trình viên mới. Đọc xong có thể nắm được kiến trúc, cấu trúc thư mục, luồng hoạt động tổng thể, vị trí tệp xử lý cho từng bước nghiệp vụ và cách chạy/demo hệ thống. Tài liệu chỉ chỉ định tới từng tệp mã nguồn phụ trách thay vì trích chi tiết hàm nội bộ.

**Mục lục:** [1. Tổng quan & kiến trúc](#1-tổng-quan-dự-án--kiến-trúc-hệ-thống) · [2. Cấu trúc thư mục](#2-cấu-trúc-thư-mục--vai-trò-từng-file) · [3. Sơ đồ Activity & ánh xạ vào file](#3-sơ-đồ-activity-tổng-quát--bản-đồ-ánh-xạ-từng-bước-vào-file) · [4. Cơ chế chức năng cốt lõi](#4-giải-thích-chi-tiết-cơ-chế-hoạt-động-các-chức-năng-cốt-lõi) · [5. Cài đặt & kiểm thử](#5-hướng-dẫn-cài-đặt-chạy-thử--kiểm-thử) · [6. Demo trên điện thoại](#6-hướng-dẫn-demo-thực-tế-trên-điện-thoại-cloudflare-tunnel-https)

---

## 1. TỔNG QUAN DỰ ÁN & KIẾN TRÚC HỆ THỐNG

### 1.1. Giới thiệu chung

**GeoAudio Guide — Sài Gòn Di Sản** là ứng dụng web di động (chạy trực tiếp trên trình duyệt, không cần cài ứng dụng) tự động phát thuyết minh cho du khách tại các điểm di tích lịch sử – văn hóa ở trung tâm TP.HCM.

| Hạng mục | Thông số thực tế |
| :--- | :--- |
| Điểm tham quan (POI) | 13 di tích tại Quận 1, Quận 3, Quận 4; bán kính kích hoạt mỗi điểm 40–55 m |
| Lộ trình Tour gợi ý | 3 lộ trình chuyên đề (gồm tuyến 8 điểm và 2 tuyến 5 điểm) |
| Ngôn ngữ | 20 ngôn ngữ chuẩn hóa; tổng cộng 260 bản thuyết minh (13 POI × 20 ngôn ngữ) |
| Phương thức kích hoạt | Định vị GPS (Geofencing) hoặc quét mã QR Standee có hiệu lực theo ngày (24 giờ) |
| Trợ lý AI | Chatbot Google Gemini theo mô hình Hybrid RAG, có dự phòng tri thức nội bộ |
| Giám sát | Trang quản trị theo dõi du khách trực tuyến (ngưỡng TTL 45 giây), KPI và nhật ký kiểm toán |

Hệ thống cung cấp ba giao diện web đặt trong thư mục `demo/`:

| Giao diện | Tệp | Đối tượng sử dụng | Chức năng chính |
| :--- | :--- | :--- | :--- |
| Du khách | `demo/index.html` | Du khách | Bản đồ di tích, định vị Geofence, nghe thuyết minh, Tour, Chatbot AI |
| Standee QR | `demo/qr.html` | Nhân viên dựng Standee | Tạo/in mã QR theo IP LAN hoặc HTTPS, đếm ngược tự đổi mã qua ngày mới |
| Quản trị | `demo/admin.html` | Quản trị viên | Quản lý POI & 20 ngôn ngữ, in QR, Live Radar, thống kê KPI, nhật ký kiểm toán |

### 1.2. Sơ đồ kiến trúc 3 tầng

```mermaid
flowchart TB
    subgraph CLIENT ["Client - Trình duyệt di động / máy tính"]
        V["demo/index.html<br/>Giao diện Du khách"]
        Q["demo/qr.html<br/>Giao diện Standee QR"]
        A["demo/admin.html<br/>Giao diện Quản trị"]
        AC["demo/api-client.js<br/>Lớp giao tiếp API dùng chung"]
    end

    NG["Nginx Reverse Proxy<br/>Cổng 8080<br/>demo/nginx.conf"]

    subgraph BE ["Backend NestJS - Cổng 3000"]
        PRES["Tầng Presentation<br/>*.controller.ts, Guard, ValidationPipe"]
        BIZ["Tầng Business Logic<br/>*.service.ts, logic nghiệp vụ"]
        DATA["Tầng Data Access<br/>*.repository.ts, PrismaService"]
        PRES --> BIZ --> DATA
    end

    DB[("PostgreSQL 16<br/>PostGIS 3.4")]
    UP[("backend/uploads/audio<br/>Tệp MP3 tải lên")]
    EXT["Google Gemini API<br/>và Google Translate TTS"]

    V --> AC
    Q --> AC
    A --> AC
    AC -- "HTTP / HTTPS" --> NG
    NG -- "proxy /api và /uploads" --> PRES
    DATA --> DB
    BIZ -- "lưu tệp âm thanh" --> UP
    BIZ -- "Chatbot RAG, TTS Proxy" --> EXT
```

Phân bổ cổng dịch vụ khi chạy hệ thống:

| Cổng | Thành phần | Vai trò |
| :-: | :--- | :--- |
| 8080 | Nginx (container `web`) | Phục vụ giao diện tĩnh trong `demo/` và chuyển tiếp `/api/`, `/uploads/` sang Backend |
| 3000 | NestJS (container `api`) | API chính; đồng thời phục vụ tĩnh `demo/` tại `/` và tài liệu Swagger tại `/docs` |
| 5432 | PostgreSQL + PostGIS (container `db`) | Lưu trữ cơ sở dữ liệu quan hệ và truy vấn không gian |

### 1.3. Vai trò từng tầng và quy ước đặt tên file

| Tầng | Quy ước đặt tên file | Trách nhiệm chính | Nguyên tắc tách tầng |
| :--- | :--- | :--- | :--- |
| Presentation | `*.controller.ts`, `admin-key.guard.ts`, `rate-limit.guard.ts` | Tiếp nhận HTTP request, kiểm tra khóa/giới hạn tần suất, xác thực DTO, điều phối sang Service | Không viết logic nghiệp vụ hay truy vấn cơ sở dữ liệu |
| Business Logic | `*.service.ts`, `poi-overlap.ts`, `live-metrics.ts` | Xử lý quy tắc nghiệp vụ: kiểm tra chồng lấn, ký/xác thực QR, tính số liệu trực tuyến, gọi Gemini/TTS | Không viết câu truy vấn SQL/Prisma trực tiếp |
| Data Access | `*.repository.ts`, `database/prisma.service.ts` | Thực thi truy vấn Prisma và truy vấn không gian PostGIS | Không chứa quy tắc nghiệp vụ |
| Định nghĩa đầu vào | `dto.ts` trong từng module | Khai báo cấu trúc và quy tắc kiểm tra dữ liệu đầu vào | — |
| Khai báo module | `*.module.ts`, `app.module.ts` | Kết nối Controller, Service và Repository theo từng nghiệp vụ | — |

Backend gồm 9 module nghiệp vụ (`poi`, `geo`, `listening`, `tour`, `translation`, `chatbot`, `admin`, `access-event`, `access-pass`) cùng 3 module nền tảng (`auth`, `database`, `config`).

---

## 2. CẤU TRÚC THƯ MỤC & VAI TRÒ TỪNG FILE

```text
DA_CNPM/
├── docker-compose.yml            # Định nghĩa 3 service Docker (db, api, web) và biến môi trường chạy
├── .env                          # Biến môi trường ở thư mục gốc (API Key, IP LAN)
├── README.md                     # Giới thiệu nhanh dự án
├── huongdan.md                   # Tài liệu hướng dẫn kiến trúc và vận hành (tệp này)
├── BAO_CAO_DO_AN_CNPM.md         # Báo cáo đồ án môn học đầy đủ 6 chương
├── .github/workflows/ci-cd.yml   # Quy trình tự động kiểm thử (CI) và đóng gói triển khai (CD)
│
├── backend/                      # ===== Mã nguồn API NestJS (TypeScript) =====
│   ├── package.json              # Khai báo thư viện và các lệnh chạy, build, lint, test, prisma
│   ├── Dockerfile                # Đóng gói Backend; tự chạy migrate và seed khi khởi động container
│   ├── .env / .env.example       # Cấu hình kết nối DB, Admin Key, cổng, Gemini Key, IP LAN
│   ├── prisma7.config.ts         # Cấu hình Prisma 7
│   ├── prisma/
│   │   ├── schema.prisma         # Khai báo 12 bảng dữ liệu và 6 kiểu enum (gồm 20 ngôn ngữ)
│   │   ├── seed.ts               # Dữ liệu mẫu: 13 POI, 260 bản dịch, 3 Tour, 20 ngôn ngữ, lịch sử mẫu
│   │   └── migrations/           # Lịch sử các bản nâng cấp cấu trúc bảng PostgreSQL
│   ├── uploads/audio/            # Nơi lưu trữ tệp âm thanh MP3/WAV do Quản trị viên tải lên
│   ├── src/
│   │   ├── main.ts               # Điểm khởi chạy ứng dụng NestJS, nạp .env và mở cổng 3000
│   │   ├── app.setup.ts          # Cấu hình bảo mật Helmet, CORS, tiền tố /api, Swagger /docs và tệp tĩnh
│   │   ├── app.module.ts         # Module gốc tổng hợp toàn bộ module của hệ thống
│   │   ├── app.controller.ts     # Endpoint kiểm tra sức khỏe (/api/health) và lấy IP LAN (/api/system/network-info)
│   │   ├── config/env.validation.ts      # Kiểm tra biến môi trường hợp lệ lúc khởi động
│   │   ├── database/
│   │   │   ├── prisma.module.ts          # Module dùng chung kết nối cơ sở dữ liệu
│   │   │   └── prisma.service.ts         # Quản lý vòng đời kết nối PrismaClient
│   │   ├── auth/
│   │   │   ├── auth.module.ts            # Module giới hạn tần suất truy cập
│   │   │   ├── rate-limit.decorator.ts   # Decorator gắn ngưỡng giới hạn số lượt gọi API
│   │   │   └── rate-limit.guard.ts       # Bộ chặn spam theo IP (áp dụng cho Chatbot)
│   │   ├── poi/                  # Module Điểm tham quan & TTS Proxy
│   │   │   ├── poi.controller.ts         # API lấy danh sách POI, bootstrap, điểm lân cận và phát TTS
│   │   │   ├── poi.service.ts            # Logic Geofence (trigger/reset), ghép luồng TTS 20 ngôn ngữ
│   │   │   ├── poi.repository.ts         # Truy vấn không gian PostGIS, dự phòng Haversine, lấy tọa độ kiểm tra trùng
│   │   │   ├── poi-overlap.ts            # Logic tính khoảng cách và cảnh báo chồng lấn bán kính POI mới
│   │   │   └── dto.ts                    # Cấu trúc dữ liệu tạo/sửa POI (kèm cờ force) và truy vấn lân cận
│   │   ├── geo/                  # Module lọc ứng viên kích hoạt theo tọa độ GPS
│   │   ├── listening/            # Module phiên nghe thuyết minh và hiện diện thời gian thực
│   │   │   ├── listening.controller.ts   # API ghi lượt nghe, vòng đời phiên nghe, heartbeat, leave, active
│   │   │   ├── listening.service.ts      # Điều phối đóng phiên cũ khi mở mới, xử lý rời trang và chống trùng
│   │   │   └── listening.repository.ts   # Thao tác CSDL cho phiên nghe (ListeningSession) và hiện diện (VisitorSession)
│   │   ├── tour/                 # Module gợi ý tour, lập lộ trình đi bộ và tải gói dữ liệu ngoại tuyến
│   │   ├── translation/          # Module danh mục 20 ngôn ngữ và truy xuất bản dịch theo POI
│   │   ├── chatbot/              # Module trợ lý ảo AI Hybrid RAG (Gemini + dự phòng nội bộ)
│   │   ├── admin/                # Module quản trị hệ thống (bảo vệ bằng khóa Admin)
│   │   │   ├── admin.controller.ts       # API thống kê KPI, dữ liệu Live, nhật ký kiểm toán, CRUD POI, tải lên audio
│   │   │   ├── admin.service.ts          # Nghiệp vụ tạo/sửa/xóa POI (kiểm tra chồng lấn), tải tệp âm thanh
│   │   │   ├── admin.repository.ts       # Truy vấn tổng hợp Dashboard, lấy snapshot Live và ghi AuditEvent
│   │   │   ├── live-metrics.ts           # Nguồn tính chuẩn duy nhất các chỉ số trực tuyến (TTL 45 giây)
│   │   │   └── admin-key.guard.ts        # Guard kiểm tra header x-admin-key
│   │   ├── access-event/         # Module thống kê lượt truy cập và quét mã QR theo nguồn
│   │   └── access-pass/          # Module quản lý vé tham quan và mã QR hiệu lực theo ngày (24 giờ)
│   │       ├── access-pass.controller.ts # API cấp mã QR trong ngày, xác thực QR 24h và kích hoạt vé
│   │       └── access-pass.service.ts    # Logic ký/xác thực HMAC-SHA256 theo múi giờ Việt Nam
│   └── test/                     # Bộ 11 tệp Unit Test (Vitest) và 1 tệp E2E Test
│
├── demo/                         # ===== Giao diện Web Frontend (HTML/CSS/JS thuần + Leaflet) =====
│   ├── index.html                # Ứng dụng Du khách: bản đồ, Geofence, player + Karaoke, Chatbot, khóa phiên 24h
│   ├── qr.html                   # Trang Standee QR: tự nhận IP LAN, đếm ngược đổi mã mỗi ngày
│   ├── admin.html                # Trang Quản trị: Dashboard KPI, Live Radar, POI Editor, QR Studio, Audit Log
│   ├── api-client.js             # Thư viện gọi API dùng chung, tự động định tuyến IP LAN / Tunnel HTTPS
│   ├── nginx.conf                # Cấu hình Nginx phục vụ trang tĩnh và proxy API/uploads
│   ├── server.py                 # Máy chủ tĩnh Python dùng dự phòng khi không chạy Docker Nginx
│   ├── test-api-client.js        # Bộ kiểm thử đơn vị cho lớp giao tiếp ApiClient phía Frontend
│   └── README.md                 # Tóm tắt cấu trúc thư mục demo
│
└── docs/                         # Tài liệu phân tích thiết kế (PRD, ERD, DFD, Activity, ảnh minh họa)
```

**Bảng tra cứu nhanh theo chức năng cần chỉnh sửa:**

| Chức năng cần sửa | Tệp cần mở |
| :--- | :--- |
| Điều chỉnh bán kính, ngưỡng kích hoạt Geofence | `backend/src/poi/poi.service.ts`, `backend/src/poi/poi.repository.ts`, `demo/index.html` |
| Thay đổi quy tắc cảnh báo chồng lấn POI | `backend/src/poi/poi-overlap.ts`, `backend/src/admin/admin.service.ts`, `demo/admin.html` |
| Thay đổi thời hạn, chữ ký mã QR hoặc tự đăng xuất | `backend/src/access-pass/access-pass.service.ts`, `demo/qr.html`, `demo/index.html`, `demo/admin.html` |
| Chỉnh cách đếm người online, đang nghe, đang đi bộ | `backend/src/admin/live-metrics.ts`, `backend/src/admin/admin.repository.ts`, `demo/admin.html` |
| Đóng phiên nghe cũ khi chuyển điểm / rời trang | `backend/src/listening/listening.service.ts`, `backend/src/listening/listening.repository.ts` |
| Sửa prompt, model Gemini hoặc cơ chế dự phòng Chatbot | `backend/src/chatbot/chatbot.service.ts`, `demo/index.html` |
| Sửa bộ phát âm thanh, TTS Proxy hoặc chạy chữ Karaoke | `backend/src/poi/poi.service.ts`, `demo/index.html` |
| Thay đổi cấu trúc bảng hoặc dữ liệu mẫu ban đầu | `backend/prisma/schema.prisma`, `backend/prisma/seed.ts` |
| Sửa định tuyến IP LAN / HTTPS Tunnel phía trình duyệt | `demo/api-client.js`, `backend/src/app.controller.ts`, `demo/nginx.conf` |

---

## 3. SƠ ĐỒ ACTIVITY TỔNG QUÁT & BẢN ĐỒ ÁNH XẠ TỪNG BƯỚC VÀO FILE

### 3.1. Sơ đồ Activity tổng quát

Sơ đồ mô tả luồng hoạt động song song của **Du khách** (các bước `V1–V15`) và **Quản trị viên** (các bước `A1–A10`). Mã bước được dùng để đối chiếu sang file xử lý tương ứng ở mục 3.2.

```mermaid
flowchart TB
    subgraph VIS ["LÀN DU KHÁCH"]
        direction TB
        V1(["V1 Quét mã QR hoặc mở link / bật GPS"]) --> V2{"V2 Truy cập từ mã QR?"}
        V2 -- "Có" --> V3["V3 Xác thực mã QR 24h<br/>kiểm tra ngày và chữ ký"]
        V2 -- "Không" --> V5
        V3 --> V4{"V4 Mã QR còn hiệu lực?"}
        V4 -- "Không" --> V4X["V4x Khóa màn hình<br/>yêu cầu quét mã mới"]
        V4 -- "Có" --> V4A["V4a Lưu hạn phiên 24 giờ<br/>trên trình duyệt"]
        V4A --> V5["V5 Ghi nhận lượt truy cập"]
        V5 --> V6["V6 Tải danh sách POI, Tour, 20 ngôn ngữ"]
        V6 --> V7["V7 Gửi nhịp tim Heartbeat mỗi 12 giây"]
        V7 --> V8{"V8 Chọn cách khám phá"}
        V8 -- "GPS vào vùng Geofence" --> V9["V9 Kiểm tra POI lân cận<br/>và điều kiện chống phát lặp"]
        V8 -- "Chọn Tour" --> V10["V10 Xem gợi ý / lập lộ trình Tour"]
        V8 -- "Hỏi AI" --> V11["V11 Hỏi đáp Chatbot Hybrid RAG"]
        V9 --> V12["V12 Phát âm thanh MP3 / TTS / Web Speech<br/>kèm chạy chữ Karaoke"]
        V10 --> V12
        V12 --> V13["V13 Cập nhật phiên nghe<br/>và lưu lịch sử nghe"]
        V13 --> V14{"V14 Rời trang hoặc quá 24 giờ?"}
        V11 --> V14
        V14 -- "Không" --> V7
        V14 -- "Có" --> V15(["V15 Dừng âm thanh, báo rời trang,<br/>xóa phiên và khóa màn hình"])
    end

    subgraph ADM ["LÀN QUẢN TRỊ VIÊN"]
        direction TB
        A1(["A1 Nhập khóa quản trị"]) --> A2{"A2 Khóa hợp lệ?"}
        A2 -- "Không" --> A2X["A2x Từ chối truy cập 401"]
        A2 -- "Có" --> A3["A3 Thêm hoặc sửa thông tin POI"]
        A3 --> A4{"A4 Chồng lấn bán kính<br/>và chưa xác nhận ghi đè?"}
        A4 -- "Có" --> A5["A5 Trả cảnh báo 409<br/>hiện hộp thoại xác nhận"]
        A5 -- "Đồng ý" --> A6["A6 Gửi lại kèm xác nhận ghi đè"]
        A5 -- "Hủy" --> A3
        A4 -- "Không" --> A7["A7 Lưu POI và ghi nhật ký kiểm toán"]
        A6 --> A7
        A7 --> A8["A8 Biên tập thuyết minh 20 ngôn ngữ<br/>và tải lên MP3"]
        A8 --> A9["A9 Giám sát KPI Live TTL 45 giây<br/>và bản đồ Live Radar"]
        A9 --> A10["A10 Xem và xuất nhật ký kiểm toán CSV"]
    end

    V7 -. "Dữ liệu hiện diện" .-> A9
    A8 -. "Nội dung mới" .-> V6
```

### 3.2. Bảng ánh xạ từng bước Activity vào file xử lý thực tế

**Làn Du khách (`V1–V15`)**

| Bước | Mô tả luồng xử lý | API Endpoint | File xử lý thực tế (Frontend & Backend) |
| :-: | :--- | :--- | :--- |
| V1 | Tạo và hiển thị mã QR kèm IP LAN/HTTPS và token theo ngày; du khách quét mở ứng dụng | `GET /api/access-pass/daily-qr`, `GET /api/system/network-info` | **FE:** `demo/qr.html`, `demo/admin.html`, `demo/api-client.js`<br/>**BE:** `backend/src/access-pass/access-pass.controller.ts`, `backend/src/access-pass/access-pass.service.ts`, `backend/src/app.controller.ts` |
| V2 | Đọc tham số trên URL để nhận biết lượt truy cập đến từ mã QR hay truy cập trực tiếp | — | **FE:** `demo/index.html` |
| V3 | Gửi thông tin ngày và chữ ký của mã QR lên máy chủ để xác thực hiệu lực 24 giờ | `POST /api/access-pass/verify-qr` | **FE:** `demo/index.html`, `demo/api-client.js`<br/>**BE:** `backend/src/access-pass/access-pass.controller.ts`, `backend/src/access-pass/access-pass.service.ts` |
| V4 / V4x | Nếu mã QR sai hoặc hết hạn: báo rời trang, xóa thông tin phiên cũ và khóa giao diện | — | **FE:** `demo/index.html` |
| V4a | Nếu mã QR hợp lệ: lưu mốc thời gian hết hạn 24 giờ vào bộ nhớ cục bộ của trình duyệt | — | **FE:** `demo/index.html` |
| V5 | Ghi nhận một sự kiện truy cập hệ thống kèm nguồn (`QR`, `TOUR`, `DIRECT`) và thiết bị | `POST /api/access-events` | **FE:** `demo/index.html`, `demo/api-client.js`<br/>**BE:** `backend/src/access-event/access-event.controller.ts`, `backend/src/access-event/access-event.service.ts`, `backend/src/access-event/access-event.repository.ts` |
| V6 | Tải trọn gói 13 POI, 3 lộ trình Tour và danh mục 20 ngôn ngữ; tự động chọn điểm & ngôn ngữ theo QR | `GET /api/pois/bootstrap`, `GET /api/languages` | **FE:** `demo/index.html`, `demo/api-client.js`<br/>**BE:** `backend/src/poi/poi.controller.ts`, `backend/src/poi/poi.service.ts`, `backend/src/poi/poi.repository.ts`, `backend/src/translation/translation.controller.ts`, `backend/src/translation/translation.service.ts`, `backend/src/translation/translation.repository.ts` |
| V7 | Cứ 12 giây gửi định kỳ tọa độ, POI đang đứng và trạng thái đang phát âm thanh về máy chủ | `POST /api/listening-events/heartbeat` | **FE:** `demo/index.html`, `demo/api-client.js`<br/>**BE:** `backend/src/listening/listening.controller.ts`, `backend/src/listening/listening.service.ts`, `backend/src/listening/listening.repository.ts` |
| V8 | Đọc GPS thật (trên HTTPS), dùng GPS giả lập hoặc bật chế độ đi bộ mô phỏng (Auto-Walk) | — | **FE:** `demo/index.html` |
| V9 | Kiểm tra các điểm trong vùng Geofence, áp dụng ngưỡng reset 1,5× bán kính để chống phát lặp và đếm ngược 3 giây khi đổi điểm | `GET /api/pois/nearby`, `GET /api/geo/trigger-candidates` | **FE:** `demo/index.html`, `demo/api-client.js`<br/>**BE:** `backend/src/poi/poi.controller.ts`, `backend/src/poi/poi.service.ts`, `backend/src/poi/poi.repository.ts`, `backend/src/geo/geo.controller.ts`, `backend/src/geo/geo.service.ts`, `backend/src/geo/geo.repository.ts` |
| V10 | Tải Tour gợi ý hoặc tính lộ trình đi bộ tùy chỉnh theo danh sách điểm dừng | `GET /api/tours/suggested`, `POST /api/tours/plan` | **FE:** `demo/index.html`, `demo/api-client.js`<br/>**BE:** `backend/src/tour/tour.controller.ts`, `backend/src/tour/tour.service.ts`, `backend/src/tour/tour.repository.ts` |
| V11 | Gửi câu hỏi du lịch, kiểm soát giới hạn tần suất (20 câu/phút/IP) và trả lời bằng Gemini RAG hoặc dự phòng | `POST /api/chatbot/messages` | **FE:** `demo/index.html`, `demo/api-client.js`<br/>**BE:** `backend/src/auth/rate-limit.guard.ts`, `backend/src/chatbot/chatbot.controller.ts`, `backend/src/chatbot/chatbot.service.ts`, `backend/src/poi/poi.repository.ts` |
| V12 | Chọn nguồn phát (MP3 tĩnh → giọng thiết bị / Proxy TTS → Web Speech) và chạy chữ Karaoke theo tiến độ | `GET /api/pois/tts` | **FE:** `demo/index.html`<br/>**BE:** `backend/src/poi/poi.controller.ts`, `backend/src/poi/poi.service.ts` |
| V13 | Đóng mọi phiên nghe đang mở trước đó của du khách, mở phiên mới và lưu sự kiện hoàn tất khi nghe xong | `POST /api/listening-events/session/start`, `/session/end`, `POST /api/listening-events` | **FE:** `demo/index.html`, `demo/api-client.js`<br/>**BE:** `backend/src/listening/listening.controller.ts`, `backend/src/listening/listening.service.ts`, `backend/src/listening/listening.repository.ts` |
| V14 | Kiểm tra định kỳ mỗi 30 giây và lúc quay lại tab xem phiên 24 giờ đã hết hạn chưa | — | **FE:** `demo/index.html` |
| V15 | Dừng âm thanh, đóng phiên nghe đang mở, tắt trạng thái online và hiện màn hình yêu cầu quét lại QR (hoặc khi đóng tab) | `POST /api/listening-events/leave` | **FE:** `demo/index.html`, `demo/api-client.js`<br/>**BE:** `backend/src/listening/listening.controller.ts`, `backend/src/listening/listening.service.ts`, `backend/src/listening/listening.repository.ts` |

**Làn Quản trị viên (`A1–A10`)**

| Bước | Mô tả luồng xử lý | API Endpoint | File xử lý thực tế (Frontend & Backend) |
| :-: | :--- | :--- | :--- |
| A1 | Quản trị viên nhập khóa và lưu tạm ở trình duyệt để đính kèm header xác thực ở mọi yêu cầu | — | **FE:** `demo/admin.html`, `demo/api-client.js` |
| A2 / A2x | Đối chiếu header `x-admin-key` với cấu hình máy chủ; từ chối HTTP 401 nếu sai khóa | — | **BE:** `backend/src/admin/admin-key.guard.ts` |
| A3 | Nhập thông tin POI mới (hoặc kéo thả tọa độ trên bản đồ) và gửi yêu cầu tạo | `POST /api/admin/pois` | **FE:** `demo/admin.html`, `demo/api-client.js`<br/>**BE:** `backend/src/admin/admin.controller.ts`, `backend/src/admin/admin.service.ts`, `backend/src/poi/dto.ts` |
| A4 | Tính khoảng cách Haversine đến toàn bộ POI hiện có và kiểm tra điều kiện giao/nằm trong bán kính | — | **BE:** `backend/src/poi/poi-overlap.ts`, `backend/src/poi/poi.repository.ts` |
| A5 | Nếu có chồng lấn và chưa xác nhận ghi đè: trả HTTP 409 kèm thông tin POI cũ để trình duyệt hỏi xác nhận | — | **BE:** `backend/src/poi/poi-overlap.ts`<br/>**FE:** `demo/admin.html` |
| A6 | Nếu Quản trị viên chọn Đồng ý: gửi lại yêu cầu kèm cờ xác nhận ghi đè để bỏ qua bước chặn | `POST /api/admin/pois` | **FE:** `demo/admin.html`<br/>**BE:** `backend/src/poi/poi-overlap.ts`, `backend/src/admin/admin.service.ts` |
| A7 | Ghi bản ghi POI mới vào PostgreSQL và tự động lưu vết thao tác vào bảng kiểm toán | — | **BE:** `backend/src/admin/admin.repository.ts` |
| A8 | Cập nhật nội dung thuyết minh theo từng ngôn ngữ hoặc tải tệp âm thanh MP3 (tối đa 15 MB) | `PUT /api/admin/pois/:id/narrations`, `POST /api/admin/pois/:id/audio` | **FE:** `demo/admin.html`, `demo/api-client.js`<br/>**BE:** `backend/src/admin/admin.controller.ts`, `backend/src/admin/admin.service.ts`, `backend/src/admin/admin.repository.ts` |
| A9 | Tự động làm mới mỗi 3 giây, đồng bộ 4 thẻ KPI trực tuyến và bản đồ Live Radar từ một nguồn chuẩn | `GET /api/admin/stats` (và `/overview`, `/dashboard`, `/live`) | **FE:** `demo/admin.html`, `demo/api-client.js`<br/>**BE:** `backend/src/admin/admin.controller.ts`, `backend/src/admin/admin.service.ts`, `backend/src/admin/admin.repository.ts`, `backend/src/admin/live-metrics.ts` |
| A10 | Hiển thị lịch sử thao tác quản trị và xuất tệp CSV chuẩn UTF-8 BOM | `GET /api/admin/audit-events` | **FE:** `demo/admin.html`, `demo/api-client.js`<br/>**BE:** `backend/src/admin/admin.controller.ts`, `backend/src/admin/admin.service.ts`, `backend/src/admin/admin.repository.ts` |

---

## 4. GIẢI THÍCH CHI TIẾT CƠ CHẾ HOẠT ĐỘNG CÁC CHỨC NĂNG CỐT LÕI

### 4.1. Định vị GPS và Geofencing (PostGIS + Haversine dự phòng)

- **Luồng Input → Xử lý → Output:** Đầu vào là tọa độ `(lat, lng)` của du khách, mã ngôn ngữ và danh sách các POI đã phát trong phiên. Phía trình duyệt (`demo/index.html`) tính khoảng cách để cập nhật giao diện ngay lập tức, đồng thời gửi truy vấn lên máy chủ (`backend/src/poi/poi.service.ts` và `backend/src/poi/poi.repository.ts`). Đầu ra trả về điểm cần tự động phát và danh sách các điểm được phép phát lại.
- **Cách tính khoảng cách:** Tầng truy cập dữ liệu ưu tiên dùng truy vấn không gian PostGIS để lọc và tính khoảng cách trên bề mặt Trái Đất. Nếu môi trường chạy chưa cài extension PostGIS hoặc truy vấn gặp lỗi, hệ thống tự chuyển sang tính bằng công thức Haversine ngay trong mã Backend.
- **Bán kính kích hoạt và chống lặp (Hysteresis):** Mỗi POI có bán kính kích hoạt riêng từ 40 đến 55 m, và bán kính reset mặc định bằng 1,5 lần bán kính kích hoạt. Khi du khách bước vào vùng kích hoạt của một điểm chưa có trong danh sách đã phát, trình duyệt tự phát và ghi nhận điểm đó vào `sessionStorage`. Điểm này chỉ được gỡ khỏi danh sách để phát lại khi du khách di chuyển ra xa vượt quá ngưỡng 1,5 lần bán kính. Ngoài ra còn có thời gian chờ (cooldown) giữa hai lần phát tự động và hộp đếm ngược 3 giây nếu du khách bước vào điểm mới trong lúc đang nghe bài khác.
- **Lưu ý bảo mật trình duyệt:** GPS thật chỉ hoạt động khi trang mở qua HTTPS hoặc `localhost`. Khi truy cập qua HTTP trong mạng LAN, `demo/index.html` tự chuyển sang vị trí mô phỏng; người dùng có thể dùng danh sách chọn điểm giả lập hoặc chế độ đi bộ mô phỏng (Auto-Walk).

### 4.2. Cảnh báo chồng lấn bán kính khi thêm POI (`backend/src/poi/poi-overlap.ts`)

- **Luồng Input → Xử lý → Output:** Khi Quản trị viên tạo POI mới qua `POST /api/admin/pois`, `backend/src/admin/admin.service.ts` lấy tọa độ và bán kính của toàn bộ POI hiện có trong cơ sở dữ liệu rồi kiểm tra qua `backend/src/poi/poi-overlap.ts`.
- **Điều kiện phát hiện chồng lấn:** Tính khoảng cách Haversine `d` từ POI mới đến từng POI cũ; coi là chồng lấn nếu POI mới nằm lọt trong bán kính POI cũ (`d <= bán kính cũ`) hoặc hai vòng tròn giao nhau (`d < bán kính cũ + bán kính mới`, mặc định bán kính mới là 50 m nếu bỏ trống).
- **Xử lý xác nhận hai bước:**
  1. Ở lần gửi đầu tiên với cờ xác nhận bằng `false`, nếu phát hiện chồng lấn, máy chủ từ chối với mã HTTP `409` (`OVERLAPPING_POI_RADIUS`), trả kèm khoảng cách thực tế và thông tin POI cũ gần nhất bị chồng lên.
  2. Giao diện `demo/admin.html` (nhận phản hồi lỗi chi tiết từ `demo/api-client.js`) hiển thị hộp thoại xác nhận cho Quản trị viên. Nếu chọn **Hủy**, form được giữ nguyên để chỉnh lại tọa độ hoặc bán kính; nếu chọn **Đồng ý**, trình duyệt gửi lại yêu cầu kèm cờ xác nhận bằng `true` để lưu bình thường (POI mới được cấp định danh mới tự động nên không gây lỗi trùng khóa).

### 4.3. Hệ thống Mã QR hiệu lực 24 giờ và tự động đăng xuất (`backend/src/access-pass/`)

- **Cơ chế ký và xác thực theo ngày:** `backend/src/access-pass/access-pass.service.ts` dùng thuật toán `HMAC-SHA256` với khóa bí mật cấu hình qua biến `QR_TOKEN_SECRET` để ký chuỗi gắn với mã POI và ngày hiện tại theo múi giờ Việt Nam (`Asia/Ho_Chi_Minh`, định dạng `YYYY-MM-DD`). Khi xác thực, máy chủ kiểm tra định dạng ngày, đối chiếu ngày của mã QR với ngày hiện tại (không quá 24 giờ kể từ 00:00), rồi so sánh chữ ký bằng `crypto.timingSafeEqual` để chống tấn công dò thời gian.
- **Tạo và tự động đổi mã qua ngày mới:** Trang `demo/qr.html` và tab QR Studio trong `demo/admin.html` gọi `GET /api/access-pass/daily-qr` để lấy token kèm số giây còn lại tới 00:00 hôm sau (`ttlSeconds`), gắn vào URL mã QR cùng với địa chỉ IP LAN hoặc HTTPS lấy từ `backend/src/app.controller.ts`. Giao diện hiển thị ngày hiệu lực và chạy bộ đếm ngược mỗi 1 giây; ngay khi đồng hồ về `00:00:00`, trang tự động gọi lại API để làm mới hình ảnh mã QR mà không cần tải lại trình duyệt.
- **Kiểm tra phiên và tự động đăng xuất sau 24 giờ:** Khi du khách mở `demo/index.html` từ liên kết QR, trang gọi `POST /api/access-pass/verify-qr`. Nếu mã không hợp lệ hoặc đã sang ngày mới (`QR_EXPIRED`), giao diện hiện lớp phủ khóa toàn bộ thao tác. Nếu hợp lệ, mốc hết hạn sau 24 giờ được lưu vào `localStorage`. Một bộ kiểm tra định kỳ mỗi 30 giây (và khi người dùng mở lại tab) đối chiếu đồng hồ hiện tại với mốc hết hạn; khi vượt quá 24 giờ, trình duyệt lập tức dừng âm thanh đang phát, gửi tín hiệu rời trang về máy chủ, xóa dữ liệu phiên cục bộ và hiển thị màn hình yêu cầu quét lại mã QR mới.

### 4.4. Thuyết minh 20 ngôn ngữ, TTS Proxy và chạy chữ Karaoke

- **Dữ liệu và lọc giọng đọc:** 20 ngôn ngữ được chuẩn hóa trong `backend/prisma/schema.prisma` (bảng `LanguageCatalog`) và lưu bản dịch riêng từng ngôn ngữ cho mỗi di tích trong bảng `Narration`. Trên `demo/index.html`, danh sách giọng đọc chỉ liệt kê các giọng thuộc đúng ngôn ngữ đang chọn.
- **Thứ tự ưu tiên nguồn phát âm thanh:**
  1. Tệp MP3 tĩnh do Quản trị viên tải lên (lưu tại `backend/uploads/audio` và phục vụ qua `/uploads/`).
  2. Nếu người dùng chọn đích danh một giọng đọc có sẵn trên thiết bị thì dùng Web Speech API cục bộ.
  3. Mặc định (hoặc với các ngôn ngữ thiết bị không có giọng sẵn) sẽ phát qua Proxy `GET /api/pois/tts` do `backend/src/poi/poi.service.ts` xử lý: chuẩn hóa mã ngôn ngữ, cắt văn bản theo dấu câu thành các đoạn tối đa 175 ký tự, lấy luồng MP3 từ dịch vụ Google Translate TTS rồi ghép lại thành một luồng duy nhất trả về trình duyệt.
  4. Khi Proxy TTS gặp lỗi hoặc mất mạng, trình duyệt tự chuyển về Web Speech API cục bộ.
- **Đồng bộ Karaoke:** Văn bản thuyết minh được tách thành từng câu hoàn chỉnh (hỗ trợ cả dấu câu Á Đông). Trong quá trình phát, bộ đếm tiến độ tính phần trăm thời gian đã trôi qua so với thời lượng ước tính của điểm để tô sáng và tự động cuộn tới câu tương ứng; du khách có thể bấm trực tiếp vào câu bất kỳ hoặc kéo thanh sóng âm để chuyển đoạn.

### 4.5. Trợ lý ảo Chatbot AI Hybrid RAG (`backend/src/chatbot/`)

- **Kiểm soát tần suất và truy xuất ngữ cảnh:** Yêu cầu tới `POST /api/chatbot/messages` đi qua `backend/src/auth/rate-limit.guard.ts` để giới hạn tối đa 20 câu hỏi mỗi phút cho mỗi địa chỉ IP. Sau đó `backend/src/chatbot/chatbot.service.ts` tách từ khóa từ câu hỏi, truy vấn danh sách POI đã xuất bản (`PUBLISHED`) kèm bản thuyết minh từ `backend/src/poi/poi.repository.ts`, chấm điểm theo tên, mô tả và địa chỉ để chọn ngữ cảnh phù hợp nhất đưa vào prompt (kèm thông tin các tuyến tour gợi ý).
- **Xoay vòng model và cơ chế dự phòng:** Hệ thống đọc `GEMINI_API_KEY` từ file `.env`, gửi prompt lần lượt qua danh sách model Gemini Flash (`gemini-2.5-flash` → `gemini-3.1-flash-lite` → `gemini-3.8-flash` → `gemini-flash-latest`) với thời gian chờ tối đa 9 giây mỗi lượt. Nếu không có khóa API hoặc cả 4 model đều lỗi/hết hạn mức/timeout, Chatbot tự chuyển sang trả lời từ dữ liệu thuyết minh có sẵn trong cơ sở dữ liệu (hoặc câu hướng dẫn mặc định nếu không khớp di tích nào), giúp khung chat trên `demo/index.html` không bị lỗi trống phản hồi.

### 4.6. Giám sát trực tuyến thời gian thực (`backend/src/admin/live-metrics.ts`)

- **Nhịp tim hiện diện và đóng phiên cũ:** Cứ mỗi 12 giây (và khi đổi vị trí), `demo/index.html` gửi nhịp tim vị trí kèm trạng thái đang phát âm thanh lên `backend/src/listening/listening.controller.ts`. Để tránh một du khách tạo ra nhiều phiên `PLAYING` chồng chất khi chuyển điểm hoặc bấm nghe lại, `backend/src/listening/listening.service.ts` và `backend/src/listening/listening.repository.ts` luôn đóng toàn bộ phiên đang mở trước đó của cùng du khách trước khi tạo phiên mới, đồng thời đóng cả phiên nghe lẫn tắt cờ trực tuyến khi nhận tín hiệu rời trang (`leave`).
- **Một nguồn tính chuẩn duy nhất (TTL 45 giây):** Toàn bộ chỉ số trực tuyến được tính tập trung trong `backend/src/admin/live-metrics.ts` dựa trên cùng tập du khách còn tín hiệu trong 45 giây gần nhất (`LIVE_TTL_SECONDS = 45`) và đếm duy nhất theo từng `visitorId`:
  - `onlineVisitors`: số du khách trực tuyến duy nhất còn hạn 45 giây.
  - `liveListeners`: số du khách thuộc tập đang online có phiên `PLAYING` còn hạn 45 giây — do chỉ đếm trên tập đã online nên luôn đảm bảo `liveListeners <= onlineVisitors`.
  - `preparingSessions`: số du khách đang ở trạng thái chuẩn bị phát (`PREPARING`).
  - `walkingVisitors`: phần chênh lệch `max(0, onlineVisitors - liveListeners)`, thể hiện số người đang xem bản đồ hoặc di chuyển giữa các điểm.
  - `hottestPoi`: điểm di tích tập trung nhiều du khách trực tuyến nhất.
- **Đồng bộ giao diện và dữ liệu mẫu:** Cả API thống kê tổng quan lẫn API giám sát trực tuyến của `backend/src/admin/admin.controller.ts` đều trả về cùng bộ số liệu này để `demo/admin.html` hiển thị khớp nhau tuyệt đối trên cả Dashboard lẫn Live Radar. Đồng thời `backend/prisma/seed.ts` không tạo phiên `PLAYING` hay người dùng online giả lập.

---

## 5. HƯỚNG DẪN CÀI ĐẶT, CHẠY THỬ & KIỂM THỬ

### 5.1. Chạy toàn bộ hệ thống bằng Docker (khuyến nghị)

Yêu cầu máy tính đã cài Docker Desktop. Có thể tạo file `.env` ở thư mục gốc để cấu hình `GEMINI_API_KEY` và `SERVER_LAN_IP` (IP Wi-Fi thật của máy chủ, mặc định `192.168.1.6`).

```powershell
cd D:\1_eda\DA_CNPM
docker compose up -d --build        # Khởi động 3 container: db, api, web (tự migrate và seed dữ liệu mẫu)
docker compose ps                   # Kiểm tra trạng thái 3 container
docker compose logs -f api          # Theo dõi log máy chủ Backend
docker compose down                 # Dừng hệ thống
```

Sau khi sửa mã nguồn trong `backend/src/`, chạy lại `docker compose up -d --build api` để container nạp bản mới.

| Đường dẫn truy cập | Mô tả |
| :--- | :--- |
| `http://localhost:8080/index.html` | Giao diện Du khách (qua Nginx Reverse Proxy) |
| `http://localhost:8080/qr.html` | Giao diện Standee tạo và hiển thị mã QR |
| `http://localhost:8080/admin.html` | Giao diện Quản trị viên (khóa mặc định môi trường dev: `local-admin-key-change-me`) |
| `http://localhost:3000/docs` | Tài liệu API tương tác Swagger |
| `http://localhost:3000/api/health` | Kiểm tra trạng thái sống của API và kết nối PostgreSQL |

### 5.2. Chạy cục bộ Backend không qua Docker

```powershell
cd backend
npm install
# Bảo đảm có PostgreSQL (kèm PostGIS) và cấu hình DATABASE_URL trong backend/.env theo .env.example
npm run db:setup        # Đẩy schema vào DB và nạp dữ liệu mẫu từ prisma/seed.ts
npm run start:dev       # Khởi chạy Backend tại cổng 3000 (phục vụ luôn giao diện demo/ tại "/")
```

### 5.3. Bộ lệnh kiểm thử và mốc chuẩn hiện tại

| Lệnh kiểm tra | Mốc chuẩn hiện tại |
| :--- | :--- |
| `npm run lint --prefix backend` | **0 errors, 0 warnings** (Oxlint kiểm tra mã nguồn và test) |
| `npm test --prefix backend` | **71/71 Unit Tests PASS** trên **11 test suites** (Vitest) |
| `npm run build --prefix backend` | Biên dịch TypeScript sang `dist/` thành công |
| `node demo/test-api-client.js` | **8/8 tests PASS** cho lớp `demo/api-client.js` |
| `npm run test:e2e --prefix backend` | Kiểm thử tích hợp End-to-End (`backend/test/app.e2e-spec.ts`), yêu cầu có PostgreSQL thật |

Các bài kiểm thử chuyên biệt cho tính năng mới nằm tại `backend/test/poi.service.spec.ts`, `backend/test/admin.service.spec.ts` (chống chồng lấn bán kính), `backend/test/access-pass.service.spec.ts` (token QR 24h) và `backend/test/live-metrics.spec.ts` (một du khách phát nhiều lần chỉ tính 1 người nghe, đồng bộ TTL 45s).

---

## 6. HƯỚNG DẪN DEMO THỰC TẾ TRÊN ĐIỆN THOẠI (CLOUDFLARE TUNNEL HTTPS)

Trình duyệt điện thoại chỉ cho phép truy cập định vị GPS thật trên giao thức **HTTPS** (hoặc `localhost`). Do đó khi mang đi demo thực tế ngoài mạng nội bộ hoặc cần test GPS thật trên điện thoại 4G/Wi-Fi, cần mở đường hầm HTTPS bằng Cloudflare Tunnel:

```powershell
# Cửa sổ 1: Đảm bảo hệ thống đang chạy
docker compose up -d --build

# Cửa sổ 2: Mở đường hầm HTTPS trỏ vào cổng 8080 của Nginx
npx cloudflared tunnel --url http://localhost:8080
# Sao chép đường dẫn https://xxxx.trycloudflare.com xuất hiện trên màn hình
```

**Trình tự thao tác demo:**
1. Trên máy tính, mở `https://xxxx.trycloudflare.com/qr.html` — hệ thống tự nhận tên miền HTTPS làm địa chỉ gốc của mã QR (kiểm tra dòng URL thực tế bên dưới mã QR).
2. Dùng camera điện thoại (4G hoặc Wi-Fi bất kỳ) quét mã QR để mở `demo/index.html`.
3. Cấp quyền định vị khi bấm "Dùng GPS thật".
4. Mở song song `https://xxxx.trycloudflare.com/admin.html` trên máy tính để quan sát số liệu trực tuyến và thao tác quản trị.

> Nếu chỉ thử nghiệm nội bộ qua Wi-Fi LAN (HTTP), cần cấu hình biến `SERVER_LAN_IP` trong `.env` đúng với IP của máy chủ để `demo/qr.html` tự thay thế `localhost`. Khi dùng HTTP LAN, điện thoại sẽ tự chuyển sang chế độ GPS giả lập hoặc đi bộ mô phỏng (Auto-Walk).

### Checklist 4 kịch bản demo nhanh cho giảng viên

| STT | Kịch bản | Thao tác thực hiện | Kết quả kỳ vọng |
| :-: | :--- | :--- | :--- |
| 1 | **GPS & Thuyết minh 20 ngôn ngữ** | Mở `demo/index.html`, chọn một ngoại ngữ bất kỳ, bật công tắc tự động phát rồi chọn điểm giả lập hoặc bật chế độ đi bộ mô phỏng (Auto-Walk) | Lọt vào bán kính POI thì tự động phát âm thanh đúng ngôn ngữ, chữ Karaoke chạy theo câu; danh sách giọng đọc chỉ hiện giọng thuộc ngôn ngữ đang chọn; đi ra xa hơn 1,5× bán kính rồi quay lại sẽ phát lại được |
| 2 | **Cảnh báo chồng lấn POI (HTTP 409)** | Mở `demo/admin.html` → POI Editor → "+ Thêm điểm mới", nhập tọa độ trùng hoặc sát một di tích có sẵn (ví dụ Dinh Độc Lập `10.7770, 106.6953`), bấm Lưu | Hiển thị hộp thoại cảnh báo nêu tên POI cũ, khoảng cách và bán kính cũ. Bấm **Hủy** giữ nguyên form; bấm **Đồng ý** gửi lại kèm xác nhận ghi đè, lưu thành công và có log mới trong Audit Logs |
| 3 | **Mã QR 24h & Tự đăng xuất** | (a) Mở URL QR có `qrDate` ngày cũ hoặc `qrToken` sai.<br/>(b) Mở từ mã QR hợp lệ hôm nay, sau đó trong DevTools chỉnh mốc hết hạn lưu ở `localStorage` lùi về quá khứ và chờ tối đa 30 giây | (a) Giao diện hiện lớp phủ thông báo mã QR đã hết hạn và khóa toàn bộ thao tác.<br/>(b) Âm thanh đang phát lập tức dừng, hệ thống gửi tín hiệu rời trang về Backend và hiện màn hình yêu cầu quét lại mã QR mới |
| 4 | **Số liệu Live KPI đồng bộ thời gian thực** | Mở song song `demo/admin.html` (tab Dashboard & Live Radar) và `demo/index.html` trên điện thoại; bấm phát một điểm rồi đổi liên tiếp sang điểm khác, sau đó đóng tab điện thoại | Số "Du Khách Đang Trực Tuyến" tăng 1; "Đang Nghe Trực Tiếp (Live)" và "Đang Nghe Thuyết Minh" luôn khớp nhau bằng 1 và không vượt số trực tuyến dù đổi điểm nhiều lần; "Đang Đi Bộ / Tham Quan" bằng hiệu số giữa trực tuyến và đang nghe; khi đóng tab, số lượng trở về 0 ngay sau tín hiệu rời trang hoặc tối đa 45 giây |

### Xử lý nhanh các sự cố thường gặp khi demo

| Hiện tượng | Nguyên nhân | Cách khắc phục |
| :--- | :--- | :--- |
| Mã QR vẫn chứa `localhost` | Chưa khai báo IP Wi-Fi máy chủ | Đặt `SERVER_LAN_IP` trong `.env` và chạy lại `docker compose up -d --build`, hoặc mở `demo/qr.html` qua link HTTPS Tunnel |
| Điện thoại không lấy được GPS thật | Đang mở bằng HTTP thường | Chuyển sang truy cập bằng link `https://...trycloudflare.com` |
| Chatbot chỉ trả lời theo dữ liệu nội bộ | Thiếu `GEMINI_API_KEY`, key hết hạn mức hoặc mạng bị chặn | Kiểm tra khóa trong `.env` và xem cảnh báo trong log container `api` |
| Trang Admin báo lỗi 401 | Sai khóa quản trị | Nhập lại đúng giá trị `ADMIN_API_KEY` (mặc định dev: `local-admin-key-change-me`) |
| Sửa `seed.ts` nhưng dữ liệu chưa đổi | Seed chưa chạy lại trên DB hiện có | Chạy `npm run db:seed --prefix backend` hoặc dựng lại container `api` |
