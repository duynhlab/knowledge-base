# Roadmap triển khai Phase 02 và 03

**Bản local 0.5.0 · 22/12/2026** · [Chạy thử](START-HERE.md) · [Luồng v0.5](roadmap/automation.md) · [9 sơ đồ Mermaid](roadmap/flows.md) · [MCP](roadmap/MCP.md) · [Sidebar](roadmap/modules.md) · [Checklist CSV](roadmap/backlog.csv)

Mục tiêu là tự động ghi lại những điều hữu ích sau mỗi lượt, chỉ dùng kết luận còn căn cứ và giữ thông tin riêng ngoài bản build tĩnh. Bản local dùng Node 24, TanStack Start, TanStack Markdown, React và SQLite. Tất cả hạng mục bên dưới là kế hoạch sản phẩm, cột “Trong bản local” phân biệt tính năng chạy được với phần dự kiến.

## Thứ tự triển khai

1. Chạy website và thử điều hướng với dữ liệu thật. Giữ URL và đường dẫn trong docs/.
2. Bật hook cho đúng một project thử. Quan sát hai phiên, gồm một phiên không phát sinh bài học.
3. Quan sát kết quả worker ở chế độ chỉ báo cáo. Sau đó thử --auto với trích đoạn tài liệu đã có.
4. Kiểm tra nguồn thay đổi và xử lý xung đột trước khi mở rộng sang nhiều repo. Chỉ cân nhắc tự động đề xuất PR sau khi đo được lỗi và tỷ lệ trùng.

## Phase 02 · Agent Memory

| ID | Ưu tiên | Hạng mục | Trong bản local | Bước tiếp theo và tiêu chí nghiệm thu |
|---|---|---|---|---|
| 02.1 | P0 | Module sidebar | Có 11 module, Reference, breadcrumb, Previous/Next, tiến độ đọc theo chương và drawer mobile. | Thêm nội dung cho module 12–14 khi đã sẵn sàng. Mỗi link trỏ đến URL chuẩn, thứ tự 04 → 05 đúng trên desktop và mobile. |
| 02.2 | P0 | Project context và phân loại | SQLite tách theo đường dẫn project và KB. Chọn project và lọc theo trạng thái, lĩnh vực và thẻ. | Thêm loại lesson, version và environment. Cùng câu hỏi trên hai project không trả nhầm dữ liệu. |
| 02.3 | P0 | Lifecycle hooks | Setup, doctor và disconnect cho Codex và Claude Code. Stop có tùy chọn Ollama khi agent bỏ sót. Kiểm thử bằng sự kiện mô phỏng. | Thử trên cả hai client thật trước khi triển khai rộng. Một mã chỉ nhắc tối đa một lần và bỏ qua ngoài cwd đã chọn. |
| 02.4 | P0 | Capture và checkpoint | finish_task nhận 0–3 bài. checkpoint=true lưu mốc và giữ lượt mở. | Bổ sung PreCompact, SessionEnd và hàng đợi phục hồi sau gián đoạn. Phát lại không sinh bản trùng, marker sống qua khởi động lại. |
| 02.5 | P0 | Xác minh tự động | --auto chỉ chấp nhận tham chiếu khớp nguyên đoạn của guide còn hiệu lực. Nhận định mới cần duyệt. | Thêm bộ kiểm tra độc lập cho test artifact, version và phạm vi. Không dựa vào điểm tự chấm của AI. Không tự duyệt lệnh production. |
| 02.6 | P0 | Recall qua phiên | Hook gợi ý 3 topic. recall_lessons trả tối đa 6 kết quả và loại nguồn cũ. | Bổ sung giới hạn context và phân hạng theo loại tác vụ. Đo top 3 bằng bộ câu hỏi cố định trên ít nhất 2 project. |

## Phase 03 · Knowledge Consolidation

| ID | Ưu tiên | Hạng mục | Trong bản local | Bước tiếp theo và tiêu chí nghiệm thu |
|---|---|---|---|---|
| 03.1 | P0 | Background worker | Xuất Markdown sau khi lưu. Dev server rà soát mỗi 5 phút, có thể tổng hợp qua Ollama. CLI worker chạy riêng. | Thêm cơ chế queue, retry có giới hạn và scheduler do người dùng bật. Lô không thay đổi không tạo revision. |
| 03.2 | P0 | Trùng lặp và hợp nhất | Khóa nội dung loại bản trùng. So từ khóa trên cùng target để gợi ý cặp gần nhau. | So ngữ nghĩa và điều kiện. Hai ghi chú khác version vẫn tách biệt, gộp phải bảo toàn nguồn và có thể hoàn tác. |
| 03.3 | P0 | Kiến thức lỗi thời | Theo dõi dấu nội dung Markdown, nguồn bổ sung đã cấu hình và hạn 30 ngày. | Cấu hình TTL riêng theo loại thông tin. Khi nguồn đổi, ngừng recall tới khi tái xác minh. |
| 03.4 | P1 | Xung đột và lịch sử | Từ Knowledge có thể mở Timeline theo chủ đề, lọc theo ngày và xem ID bản bị thay thế. | Thêm màn hình so sánh bằng chứng, lý do và rollback có audit. Kiểm tra hai reviewer thay cùng một bản. |
| 03.5 | P1 | Thay đổi Git | Có ví dụ theo dõi nội dung 2 manifest KEDA trong working tree qua knowledge/sources.json. | Thêm Git diff từ commit gốc đến HEAD, xử lý rename/delete và PR merge. Chỉ đánh dấu tài liệu bị tác động. |
| 03.6 | P1 | Đề xuất sửa docs | Có quy trình rà soát trong DREAM.md. Chưa tự tạo diff hoặc PR. | Tạo patch local chỉ trong vùng docs được phép, quét dữ liệu nhạy cảm, test link, build. Chỉ gửi khi được phép. |
| 03.7 | P1 | Đánh giá chất lượng | 17 test tự động cho site, hook, bộ nhớ, chuyển project và MCP. | Bổ sung eval nhiều tình huống, kiểm tra lỗi bỏ sót, chấp nhận nhầm, chi phí và thời gian xử lý. |
| 03.8 | P2 | Đồ thị kiến thức | Có mini graph trong bài viết, Graph 2D và 3D, tùy chỉnh hiển thị, bộ lọc một hoặc hai bước và ghi chú local. | Đo hiệu năng với 10.000 trang và bổ sung bộ lọc theo trạng thái tài liệu. |

## Điều kiện cho phép tự động hóa

| Trường hợp | Hành vi |
|---|---|
| Không có thông tin mới | Chốt rỗng. Không tạo ghi chú để đủ chỉ tiêu. |
| Một đoạn trích đúng với tài liệu | Khi bật --auto chỉ đánh dấu trích đoạn có căn cứ. Không khẳng định trạng thái runtime. |
| Báo cáo do model tự viết | Để pending cho tới khi có người kiểm tra hoặc bộ kiểm chứng độc lập phù hợp. |
| Nguồn thay đổi hoặc xuất hiện kết luận trái ngược | Dừng dùng kết luận đã lỗi thời, yêu cầu đối chiếu trước khi thay thế. |
| Khác project hoặc có nội dung bị cấm | Không đưa vào kho chung. Không lưu log, transcript và dữ liệu khách hàng. |
| Muốn công khai | Duyệt thay đổi Markdown theo repo. Duyệt bộ nhớ riêng không xuất bản. |

## Kế hoạch kiểm tra trước khi chạy dài hạn

- [ ] Mở trang PostgreSQL, chọn chương 04 và kiểm tra chương kế tiếp.
- [ ] Tìm KedaScaledObjectErrors trong Reference. So với KedaScalerErrors.
- [ ] Chốt lượt với lessons rỗng và kiểm tra không có hàng chờ mới.
- [ ] Thử checkpoint rồi đóng phiên. Kiểm tra lại ở phiên mới.
- [ ] Dùng cùng ticket hai lần, xem biên nhận và kiểm tra không nhân đôi.
- [ ] Đổi một đoạn nguồn trong fixture, đảm bảo note cũ biến mất khỏi kết quả.
- [ ] Xem lịch sử sau khi thay thế. Xác nhận project thứ hai không tra ra dữ liệu project đầu.
- [ ] Soát nội dung dist/client, đặc biệt raw, catalog và chỉ mục tìm kiếm, trước khi deploy.

## Quay lại và tắt tính năng

Dừng worker bằng Ctrl+C. Gỡ đúng nhóm hook đã thêm. Bỏ --project và --auto trong cấu hình MCP để trở lại 3 tool đọc. Dùng lệnh review với action path để xác định kho riêng trước khi sao lưu hoặc dọn dữ liệu. Giữ bản cũ ở thư mục riêng nếu cần quay lại v0.2. Không sao chép file SQLite vào Git.
