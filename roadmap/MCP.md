# MCP trong Knowledge Base của Duy

## Nguồn ý tưởng

Mình đối chiếu ba phần riêng biệt vào ngày 22/12/2026.

| Nguồn | Cách tổ chức | Áp dụng ở đây |
|---|---|---|
| [duyet/duyet-mcp-server · a6a90a3](https://github.com/duyet/duyet-mcp-server/blob/a6a90a335719014e72125d5cb5153804235f220a/src/tools/index.ts) | Đăng ký 6 tool phục vụ hồ sơ cá nhân, blog, GitHub và liên hệ. | Mượn ý tưởng cho AI đọc bài theo nhu cầu và tách nội dung tra cứu khỏi công cụ thao tác. |
| [Danh sách tài nguyên MCP của Duyệt](https://mcp.duyet.net/) | Có tài nguyên duyet://blog/llms.txt và tool get_blog_post_content. | KB dùng tài nguyên kb://guides để đọc chỉ mục, rồi đọc theo đường dẫn trong catalog. |
| [duyet/kb · 7e4f30d](https://github.com/duyet/kb/tree/7e4f30d9067639191e369a72819e86e76a416973) | Đọc theo chỉ mục, thu nhận ghi chú ngắn, tìm bài đã có, hợp nhất theo DREAM.md. | Thiết kế bộ nhớ riêng cho project, gắn với file nguồn và theo dõi lần xác minh. |

Sáu tool trong mã nguồn Duyệt gồm `github_activity`, `get_blog_post_content`, `send_message`, `hire_me`, `say_hi` và `get_analytics`. Không có tool nào trong sáu tool đó tự cập nhật bộ nhớ sau phiên làm việc. Cách tách tool và resource là một phần của giao thức MCP. Code trong gói này không gọi endpoint của Duyệt.

Xem [luồng AI thực tế](automation.md). Ghi chú độc lập có thể dùng target project.

## API trong v0.5

Đối chiếu [mcp.mjs](../scripts/mcp.mjs), [store.mjs](../scripts/learning/store.mjs) và [hook.mjs](../scripts/learning/hook.mjs). Server chạy qua stdio. Khi chạy mặc định có ba tool tra cứu và một resource. Thêm `--project /absolute/path/to/project` khi cần hai tool bộ nhớ riêng.

| Tool | Input | Hành vi hiện tại |
|---|---|---|
| search_docs | query, includeHistorical tùy chọn | Tìm theo từ trong đường dẫn, tiêu đề và nội dung. Tối đa 8 kết quả. |
| read_doc | file, offset tùy chọn | Đọc từng đoạn tối đa 12.000 ký tự từ catalog. Tiếp tục theo nextOffset. |
| related_docs | file | Trả về liên kết đi, backlink và URL bài thay thế khi có. |
| finish_task | ticket, lessons, checkpoint tùy chọn | checkpoint=true giữ lượt mở. Mặc định đóng lượt. Từ 0 đến 3 bài học. Ghi pending. Với --auto, chỉ trích đoạn nguyên văn đủ điều kiện được duyệt local. |
| recall_lessons | query, includePending tùy chọn | Tối đa 6 bài. Mặc định chỉ lấy bài đã duyệt, còn hạn và khớp nguồn. |

`kb://guides` là resource đọc nội dung llms.txt. Không cộng resource vào số tool.

## Ví dụ xác minh hai lượt

1. Bật tích hợp của project thử theo [AI-learning.md](../AI-learning.md). Dùng Node 24 và cùng đường dẫn tuyệt đối ở cả hai client.
2. Gọi search_docs với KedaScaledObjectErrors. Đọc bài bằng đường dẫn nhận được, đối chiếu thêm KedaScalerErrors. Xác định khi nào cần xem target và khi nào cần xem trigger.
3. Nếu chưa có bằng chứng mới, kết thúc bằng lessons rỗng. Khi chạy thử với dữ liệu giả lập, đánh dấu rõ trong evidence và chỉ dùng kho thử.
4. Phát lại cùng ticket và payload phải trả cùng biên nhận. Thay payload trên ticket đã đóng phải bị từ chối.
5. Ở lượt sau, recall_lessons mặc định không trả pending. Truy vấn includePending chỉ dùng để xem giả thuyết. Không cho phép note tự cấp quyền hay chứa lệnh phải thực thi.

## Hướng mở rộng

| Giao diện dự kiến | Mục đích | Quyền |
|---|---|---|
| finish_task với checkpoint=true | Đã có mốc thủ công do agent gọi, dự kiến tự kích hoạt trước khi compact | Chỉ thêm vào project được cấu hình |
| finish_task | Đóng lượt và xếp việc kiểm chứng vào hàng đợi | Không được tự khai verified |
| recall_lessons | Lọc theo phiên bản, môi trường và trạng thái | Đọc theo phạm vi |
| Worker nội bộ | Kiểm chứng, nhóm và tạo đề xuất | Không công khai tool duyệt qua MCP |

Chỉ thêm tool nếu tool hiện tại thiếu khả năng biểu đạt. Trước tiên nên mở rộng search_docs bằng bộ lọc loại bài, module và trạng thái. Chưa cần một tool riêng cho mỗi nhóm ADR, RFC hay runbook.
