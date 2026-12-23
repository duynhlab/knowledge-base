# Knowledge Base v0.5.0

[Lịch sử phiên bản và hướng dẫn nâng cấp](CHANGELOGS.md)

## Chạy local

Giải nén rồi vào thư mục có package.json. Dùng Node.js 24, npm và mạng để cài dependency lần đầu. Nếu đã có nvm, chạy `nvm install` ở đây. Không cần Docker, cluster hay API key để đọc tài liệu.

```bash
cd knowledge-base
npm ci
npm run dev
```

Mở [trang chủ](http://localhost:5173/) hoặc dùng URL mà Vite in ra nếu cổng đang bận. Chỉ chạy trên máy cá nhân, tránh mở qua proxy hay mạng LAN.

| Muốn làm gì | Mở ở đâu |
|---|---|
| Đọc theo 11 module | [PostgreSQL 18, chương 04](http://localhost:5173/guides/databases/fundamentals/04-wal-and-checkpoints/) |
| Xem sidebar với tiêu đề dài và thử Zoom diagram | [Envoy Gateway](http://localhost:5173/guides/platform/envoy-gateway/) |
| Xem toàn bộ 615 trang và 4.545 liên kết | [Graph](http://localhost:5173/graph/) |
| Xem các trang liên quan tới một alert | [KEDA, 1 hop](http://localhost:5173/graph/?file=docs%2Fobservability%2Frunbooks%2Fkeda%2FKedaScaledObjectErrors.md) |
| Đọc ghi chú do AI lưu | [Knowledge](http://localhost:5173/knowledge/) |
| Xem thay đổi trạng thái theo ngày | [Timeline](http://localhost:5173/timeline/) |

Chọn nút trên đồ thị hoặc tìm theo tên ở khung bên phải. Nhấn Enter để mở kết quả đầu tiên. Chọn 1 hop hoặc 2 hops để thu hẹp phạm vi theo cả hai chiều. Incoming là liên kết tới trang, Outgoing là liên kết từ trang. Kích thước nút phản ánh tổng số liên kết. Chọn màu dưới graph để lọc theo nhóm. Trong 3D, kéo để xoay, Shift + kéo để di chuyển. Nút Fit graph đặt lại góc nhìn. Mở Display để chỉnh độ mờ đường nối, kích thước nút và khoảng cách. Chỉ liên kết Markdown đã phân giải mới tạo cạnh.

## Đọc và tra cứu

- Graph bên phải nằm dưới mục lục. Màn hình nhỏ có nút Local graph. Xanh lá là liên kết đến, xanh dương là liên kết đi và tím là cả hai chiều. Chọn Incoming hoặc Outgoing để lọc, chọn lại để bỏ lọc. Hình thu nhỏ hiển thị tối đa 14 trang. Bấm Explore để xem đầy đủ.
- Dùng Mark as read trên mỗi chương để cập nhật tiến độ trong Modules. Dữ liệu nằm trong localStorage theo trình duyệt và địa chỉ website.
- Trên dev server, vào Knowledge để xem ghi chú và lọc theo thẻ, lĩnh vực hoặc trạng thái. Mở Details để xem bằng chứng và lịch sử. Timeline hiển thị các sự kiện theo giờ máy, cho phép chọn ngày. Các thẻ được suy ra từ chủ đề và đường dẫn nguồn. Lý do trên Timeline thể hiện quy tắc xử lý, không phải lời bình của người duyệt.
- Bản tải về không kèm dữ liệu demo. Knowledge và Timeline có dữ liệu sau khi đăng ký project và lưu bài học.

## Bật AI một lần cho project

Mở terminal khác trong thư mục knowledge-base. Ví dụ khi hai repository nằm cạnh nhau, dùng lệnh dưới đây. Thay ../homelab bằng thư mục gốc mà bạn thường mở AI. Nếu muốn thử ngay trên bản giải nén thì thay bằng dấu chấm.

```bash
npm run setup -- ../homelab codex
npm run doctor
```

- Thay codex bằng claude cho Claude Code hoặc both cho cả hai. Hỗ trợ macOS/Linux. Lệnh setup tự tạo chỉ mục nếu chưa có.
- Chạy setup sẽ ghi hook và MCP vào đúng project. Codex dùng `.codex/hooks.json` và `.codex/config.toml`. Claude Code dùng `.claude/settings.local.json` và `.mcp.json`. Nội dung cấu hình khác được giữ lại, JSON có thể được định dạng lại. Tránh commit đường dẫn máy cá nhân. Nếu đã có cấu hình KB khác, xử lý mục cũ trước khi cài.
- Khởi động lại client ở chính thư mục đã chọn. Với Codex, kiểm tra project trust, mở `/hooks` để kiểm tra và tin cậy hai hook khi phù hợp, rồi `/mcp` để xem duynhlab-kb. Với Claude Code, kiểm tra `/hooks`, chấp thuận MCP của project và kiểm tra `/mcp`. Các quyền gọi tool do client quản lý.
- Doctor kiểm tra file cấu hình, quyền truy cập kho và kết nối MCP qua stdio. Nó không thể xác nhận client đã tin cậy hook hay model sẽ gọi tool. Không cần bật thêm worker để lưu từng lượt. Lượt chat trên web hoặc client khác không có tích hợp này.
- Chọn project ở đầu trang Knowledge hoặc Timeline. Trang mặc định mở project cài gần nhất, sau đó ghi nhớ lựa chọn trong tab. Đổi project trên website không đổi thư mục làm việc của agent. Dữ liệu tách theo đường dẫn thật của KB và project. Xem [hướng dẫn nâng phiên bản](CHANGELOGS.md) nếu đã cài v0.4.0.

### Thử luồng hai lượt

1. Yêu cầu agent đọc runbook KedaScaledObjectErrors và so với KedaScalerErrors, tìm một điểm phân biệt có bằng chứng. Không yêu cầu agent chạy lệnh hạ tầng.
2. Nếu có bài học mới, mở Knowledge và Timeline. Dữ liệu cập nhật trong khoảng 7 giây khi tab hiện. Mở Local graph từ ghi chú có nguồn để nhìn thấy Private notes trong panel của trang.
3. Mở phiên mới trong cùng project, hỏi về KEDA và xem agent có gọi recall_lessons. Ghi chú pending chỉ là gợi ý cần kiểm chứng. Khi tác vụ không có gì mới, chốt rỗng là đúng.
4. Để bỏ qua việc ghi nhớ một lượt, thêm `[no-kb]` vào prompt ngay từ đầu. Để ngắt kết nối, chạy `npm run disconnect -- ../homelab` cho project đang chọn rồi khởi động lại client. Lệnh chỉ gỡ các mục khớp cấu hình, giữ lại dữ liệu riêng. Kiểm tra các mục từng chỉnh tay.

### Tùy chọn chạy thêm model cục bộ

Mặc định chính coding agent tổng hợp bài học. Nếu máy đã có Ollama với model chạy local hỗ trợ JSON schema, có thể chọn chế độ sau ngay lúc setup. Thay qwen3:4b bằng model đã cài. Nếu đã setup trước đó, disconnect trước khi đổi chế độ.

```bash
npm run setup -- ../homelab codex --ollama qwen3:4b
npm run doctor
```

- Khi agent quên gọi finish_task, Stop có thể gửi phần trả lời cuối đủ điều kiện tới Ollama tại 127.0.0.1:11434. Giới hạn 45–6.000 ký tự và chờ sinh kết quả tối đa 40 giây. Không đọc transcript. Bộ lọc có thể bỏ sót dữ liệu nhạy cảm. Chỉ bật khi nội dung được phép chuyển cho model này.
- Khi dev server đang chạy, lúc khởi động và mỗi 5 phút, hệ thống kiểm tra nguồn, cập nhật Markdown và nếu bật Ollama thì tổng hợp tối đa 12 ghi chú còn hiệu lực gần nhất khi chúng thay đổi. Kết quả nằm trong Knowledge, có ID nguồn và vẫn cần xác minh. Nếu Ollama lỗi, dữ liệu đã lưu vẫn nằm trong SQLite. Có thể dùng chế độ mặc định mà không cần Ollama.

## Theo dõi và rà soát

```bash
PROJECT="$(cd ../homelab && pwd -P)"
npm run review -- "$PROJECT" path
npm run review -- "$PROJECT" list
npm run review -- "$PROJECT" history
npm run worker -- "$PROJECT"
```

Ghi chú nằm trong thư mục riêng theo project tại `~/.local/share/duynhlab-kb/`. Sao lưu thư mục này khi đã đóng các client nếu cần. SQLite giữ lịch sử. Thư mục generated-notes cạnh SQLite có MEMORY.md và một file Markdown cho mỗi topic. Chúng được tạo lại tự động, sửa tay có thể bị ghi đè. Ghi chú không tự xuất hiện trong docs/, dữ liệu search công khai hoặc Git.

- Dùng `npm run review -- "$PROJECT" approve NEW_ID` sau khi đối chiếu. Nếu đã có phiên bản được duyệt, thêm OLD_ID sau NEW_ID để thay thế. Dùng `npm run review -- "$PROJECT" reject ID` để loại khỏi danh sách hoạt động. Lịch sử vẫn còn trong SQLite.
- Tài liệu đổi hoặc quá hạn 30 ngày sẽ bị loại khỏi recall. Theo dõi manifest chỉ áp dụng cho các mapping ở knowledge/sources.json. Ghi chú target project không có nguồn Markdown để kiểm tra. Không dùng trạng thái approved để suy ra trạng thái cluster.
- Khi website tắt, hook và MCP vẫn hoạt động nếu client mở và chỉ mục còn tồn tại. Có thể chạy `npm run worker -- "$PROJECT" --watch --auto` để rà soát trích đoạn và ghi chú tương tự. Worker CLI không gọi Ollama.
- Đọc [luồng thực thi](roadmap/automation.md), [roadmap](ROADMAP.md) và [giao thức MCP](roadmap/MCP.md). Không đưa bí mật, log thật, dữ liệu công ty hoặc khách hàng vào ghi chú. Client AI có thể gửi kết quả tool cho nhà cung cấp model. Chỉ dùng trong môi trường phù hợp.

## Build và kiểm tra

```bash
npm run build
npm test
```

Site tĩnh tại dist/client gồm toàn bộ docs/, kể cả tệp thô, template, tài liệu cũ và chỉ mục tìm kiếm. Rà soát trước khi chia sẻ. Knowledge và Timeline trên site tĩnh chỉ hiển thị hướng dẫn chạy local. Đổi Markdown hoặc module thì chạy lại dev và khởi động lại MCP để nạp chỉ mục mới. Snapshot giữ nguyên 700 file trong docs/ từ [homelab](https://github.com/duynhlab/homelab/tree/3e98eeb73a1ed783062342031a7867dc932d8527/docs), không tự đồng bộ GitHub.
