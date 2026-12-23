# Lịch sử phiên bản Knowledge Base

Các phiên bản được liệt kê từ mới đến cũ. Xem [START-HERE.md](START-HERE.md) để chạy local và [ROADMAP.md](ROADMAP.md) để phân biệt phần đã triển khai với phần dự kiến.

## v0.5.0 · Đọc tài liệu và tra cứu bộ nhớ AI

### Trang đọc và Knowledge Graph

- Thêm **Local graph** dưới mục lục bên phải. Ở màn hình nhỏ, mở bằng nút cùng tên phía trên bài viết. Di chuột hoặc dùng phím Tab để xem tên trang, chọn một nút để đọc bài liên quan.
- Hiển thị tối đa 14 trang liên quan trực tiếp, ưu tiên trang được nhiều bài dẫn tới. Hai bộ lọc Incoming và Outgoing tính cả liên kết hai chiều. Tổng số trang đã loại trùng. Chọn Explore để mở graph đầy đủ tại bài đang đọc.
- Mục lục đánh dấu phần đang đọc. Nút **Mark as read** cập nhật tiến độ từng module và dấu kiểm trong sidebar. Có thể bấm lần nữa để bỏ đánh dấu.
- Graph 2D và 3D làm nổi liên kết khi rê chuột. Mở **Display** để chỉnh kích thước nút, độ mờ đường nối và khoảng cách. Tùy chỉnh và tiến độ đọc được lưu trên trình duyệt.

### Knowledge và Timeline

- Chuyển giữa các project đã đăng ký ngay trong Knowledge và Timeline. Lựa chọn chỉ áp dụng cho tab hiện tại. MCP tiếp tục làm việc theo thư mục của project.
- **Knowledge** cho phép tìm trong ghi chú, bằng chứng và nguồn, lọc theo trạng thái, lĩnh vực và thẻ, sắp xếp hoặc nhóm theo lĩnh vực. Mở Details để xem bước kiểm chứng tiếp theo và lịch sử của chủ đề.
- **Timeline** nhóm theo ngày địa phương và hiển thị giờ, trạng thái, nguồn và lý do theo loại sự kiện. Có thể lọc theo ngày hoặc project. Lần duyệt thay thế có ID bản trước. Nội dung và bằng chứng của ghi chú bị từ chối được ẩn.
- Dev server rà soát từng project đã đăng ký. Lệnh disconnect chỉ gỡ project được chỉ định. Bản build tĩnh không chứa SQLite hoặc ghi chú cá nhân.

### Nâng từ v0.4.0

1. Dừng dev server và client AI. Sao lưu thư mục đang dùng, các chỉnh sửa riêng và thư mục bộ nhớ tại `~/.local/share/duynhlab-kb/`.
2. Dùng mã nguồn mới tại đúng đường dẫn cũ của KB và giữ nguyên đường dẫn project để dùng lại kho SQLite. Đối chiếu thay đổi riêng trong docs trước khi chuyển sang bản mới.
3. Chạy `npm ci`, sau đó `npm run dev` bằng Node.js 24. Kiểm tra project hiện có bằng `npm run doctor`.
4. Cấu hình một project của v0.4.0 vẫn đọc được. Nếu trước đây từng thiết lập nhiều project, chạy lại setup với cùng client và tùy chọn cho các project chưa xuất hiện trong danh sách. Khởi động lại client và kiểm tra quyền hook, MCP.

## v0.4.0 · Knowledge Graph và tự động hóa local

- Thêm Knowledge Graph 2D và 3D, tìm trang, lọc theo nhóm, xem liên kết trong phạm vi một hoặc hai bước và mở ghi chú riêng từ node.
- Thêm Knowledge và Timeline trên dev server để xem bộ nhớ của project và các lần thay đổi trạng thái.
- Bổ sung lệnh setup, doctor và disconnect cho Codex và Claude Code. Xuất ghi chú ra Markdown riêng và rà soát định kỳ khi chạy dev server.
- Hỗ trợ tùy chọn Ollama để xử lý một số lượt bị bỏ sót và tổng hợp các ghi chú. Sửa cách hiển thị tiêu đề dài trong sidebar và thêm phóng to sơ đồ Mermaid.

## v0.3.0 · Modules và kiểm chứng nguồn

- Tổ chức sidebar thành 11 module và phần Reference. Thêm breadcrumb, điều hướng chương trước và sau, danh sách liên kết đến và đi.
- Bổ sung checkpoint, worker rà soát và cơ chế tự duyệt trích đoạn khớp nguyên văn nguồn hợp lệ. Theo dõi thay đổi của các nguồn đã cấu hình.
- Đóng gói roadmap Phase 02 và 03 với 14 hạng mục, sơ đồ luồng và checklist triển khai.

## v0.2.0 · Bộ nhớ AI theo project

- Bổ sung SQLite cho bộ nhớ riêng, hook theo lượt làm việc, cấu hình client mẫu và công cụ rà soát ghi chú.
- Thêm hai MCP tool `finish_task` và `recall_lessons` để lưu kết quả và tìm lại bài học qua các phiên.
- Bổ sung AI-learning.md và DREAM.md hướng dẫn thu thập, đối chiếu và duyệt kiến thức.

## v0.1.0 · Website tài liệu đầu tiên

- Tách bản sao docs của homelab thành website độc lập dùng TanStack Start, Router và Markdown. Giữ cấu trúc Markdown gốc.
- Thêm tìm kiếm, giao diện sáng và tối, Mermaid, liên kết đến Markdown gốc và llms.txt.
- Cung cấp MCP chỉ đọc với ba công cụ `search_docs`, `read_doc` và `related_docs`. Gói đầu tiên có tên knowledge-base.zip.
