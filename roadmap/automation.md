# Luồng thực thi v0.5.0

## 1. Mỗi lượt làm việc

```mermaid
flowchart TD
  A["UserPromptSubmit"] --> B{"Đúng project và cho phép lưu?"}
  B -->|Không| C["Bỏ qua"]
  B -->|Có| D["Cấp ticket cho lượt"]
  D --> E["Khớp từ khóa với topic còn hiệu lực"]
  E --> F["Agent gọi recall_lessons và kiểm tra nguồn"]
  F --> G["Agent thực hiện công việc"]
  G --> H{"Có kiến thức mới?"}
  H -->|Không| I["Chốt rỗng"]
  H -->|Có| J["Tổng hợp tối đa ba bài học"]
  J --> K["MCP finish_task"]
  K --> L{"Đúng ticket, schema và nguồn?"}
  L -->|Không| M["Từ chối toàn bộ lô"]
  L -->|Có| N["Ghi SQLite và loại trùng"]
  N --> O["Cập nhật Markdown riêng"]
  O --> P["Knowledge và Timeline"]
```

UserPromptSubmit chỉ lấy tối đa ba topic có điểm phù hợp từ prompt trong bộ nhớ. Chỉ nhãn ngắn và trạng thái được đưa vào hướng dẫn. Tool recall_lessons đọc tối đa sáu bản. Mặc định chỉ trả bản approved, agent có thể chọn includePending để đối chiếu ý tưởng. Ghi chú mới có thể dùng làm manh mối ngay khi chưa duyệt.

Một ticket tồn tại tối đa 24 giờ. Cùng session, lời nhắn mới thay thế lượt trước. Checkpoint cho phép lưu giữa chừng. Gửi lại cùng kết quả sau khi chốt trả đúng biên nhận cũ. Các thao tác ghi SQLite có transaction. Khi xuất Markdown bị gián đoạn, chạy worker để tạo lại từ kho. Ghi chú mới không tự sửa các runbook được chia sẻ.

## 2. Khi agent quên chốt

```mermaid
flowchart TD
  A["Stop"] --> B{"Còn ticket mở?"}
  B -->|Không| C["Kết thúc"]
  B -->|Có| D{"Đã bật Ollama và dữ liệu hợp lệ?"}
  D -->|Có| E["Trích xuất JSON từ trả lời cuối"]
  E --> F{"Qua kiểm tra và có bài học?"}
  F -->|Có| G["Ghi pending rồi chốt"]
  F -->|Không| H{"Đã nhắc hoặc đang tiếp tục?"}
  D -->|Không| H
  H -->|Có| C
  H -->|Chưa| I["Nhắc agent một lần"]
  I --> J["Agent gọi finish_task nếu được phép"]
  J --> A
```

Khi client bị đóng đột ngột, hook bị vô hiệu, tool bị từ chối hoặc agent không làm theo, lượt đó có thể thiếu ghi chú. Không tự thu thập hội thoại để phục hồi. Checkpoint đã lưu vẫn còn. Ollama chỉ dùng khi chọn rõ lúc setup. Mẫu nhạy cảm được kiểm tra ở đầu vào và đầu ra, không bảo đảm nhận biết mọi loại dữ liệu.

## 3. Kiến thức qua nhiều phiên

```mermaid
flowchart TD
  A["Dữ liệu riêng trong SQLite"] --> B["Kiểm tra tuổi và dấu nội dung nguồn"]
  B --> C{"Hết hạn hoặc nguồn thay đổi?"}
  C -->|Có| D["Đánh dấu cần xác minh, loại khỏi recall"]
  C -->|Không| E{"Trích đoạn gốc đủ điều kiện?"}
  E -->|Có| F["Duyệt tham chiếu local"]
  E -->|Không| G["Giữ trạng thái hiện tại"]
  F --> H["Gom theo topic"]
  G --> H
  H --> I["Tạo MEMORY.md và note theo topic"]
  H --> J{"Đã bật Ollama và có thay đổi?"}
  J -->|Có| K["Tổng hợp nhóm ghi chú gần nhất"]
  J -->|Không| L["Giữ ghi chú riêng"]
  K --> M["Hiển thị bản tổng hợp chưa xác minh"]
  I --> N["Gợi ý ở lần làm việc tiếp theo"]
```

Chỉ trích nguyên đoạn văn bản thường 45–450 ký tự khớp guide hiện hành, topic bắt đầu bằng reference-, evidence bằng source-paragraph và không có bản cạnh tranh mới đủ điều kiện tự duyệt khi bật auto. Mọi nhận định mới cần bằng chứng riêng. Phần tổng hợp không cấp quyền duyệt và không được đưa vào prompt tiếp theo như một sự thật.

## 4. Ranh giới dữ liệu

| Thành phần | Cách hoạt động |
|---|---|
| Graph | Dữ liệu ở thời điểm index. Cạnh là link Markdown. Tọa độ được tính trước bằng d3-force-3d. |
| Bảng Private notes | Hiển thị trong dev server khi chọn đúng node có ghi chú. Không nhúng ghi chú vào dữ liệu graph tĩnh. |
| Knowledge và Timeline | Chỉ đọc qua endpoint dev nội bộ, kiểm tra địa chỉ loopback, Origin, phương thức và header. Không cung cấp xác thực đa người dùng. |
| SQLite | Tách kho theo đường dẫn thật của project và KB. Quyền filesystem của tài khoản cá nhân, không mã hóa riêng. |
| Auto digest | Chỉ khi bật Ollama. Hiển thị kết quả nếu dấu của danh sách nguồn vẫn khớp. |
| Git | Không có tiến trình tự commit, push hay deploy. |

## Tài liệu tích hợp

- [Codex hooks](https://developers.openai.com/codex/hooks/)
- [Claude Code hooks](https://code.claude.com/docs/en/hooks)
- [Claude Code MCP](https://code.claude.com/docs/en/mcp)
- [Ollama generate](https://docs.ollama.com/api/generate)
- [Duyệt KB](https://kb.duyet.net/) và [duyet/kb](https://github.com/duyet/kb)
