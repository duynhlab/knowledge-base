# Luồng thực thi mục tiêu

Các sơ đồ mô tả kiến trúc dự kiến. Cột hiện trạng trong [roadmap](../ROADMAP.md) nêu phần thực sự chạy được ở v0.5.

## 1. Ranh giới giữa bộ nhớ riêng và nội dung chia sẻ

```mermaid
flowchart TD
    A["Claude Code hoặc Codex"] --> B["Hook theo project"]
    A --> C["Knowledge MCP"]
    B --> D["Ticket cho lượt làm việc"]
    D --> C
    C --> E["Kho SQLite riêng"]
    E --> F["Worker kiểm chứng"]
    F --> G["Bài học đã xác minh"]
    G --> C
    F --> H["Đề xuất đã lọc"]
    H --> I{"Chủ tài liệu duyệt?"}
    I -->|Có| J["Markdown trong docs"]
    I -->|Chưa| K["Giữ bản nháp riêng"]
    J --> L["Website và chỉ mục"]
    J --> C
```

## 2. Mở lượt và chọn context

```mermaid
sequenceDiagram
    participant D as Duy
    participant A as AI
    participant H as Hook
    participant M as MCP
    participant S as Bộ nhớ riêng
    D->>A: Giao việc
    H->>H: Kiểm tra project và phạm vi
    H-->>A: Ticket và hướng dẫn ngắn
    A->>M: recall_lessons theo chủ đề
    M->>S: Lọc trạng thái và phiên bản
    S-->>M: Bài học còn hiệu lực
    M-->>A: Kết luận, nguồn và điều kiện
    A->>M: search_docs rồi read_doc
    M-->>A: Các đoạn liên quan
    A->>A: Đối chiếu implementation
```

## 3. Giữ bằng chứng trong lúc làm

```mermaid
flowchart TD
    A["Test, phản hồi hoặc compact"] --> B{"Có phát hiện mới?"}
    B -->|Không| C["Tiếp tục công việc"]
    B -->|Có| D["Rút gọn thành bằng chứng"]
    D --> E{"Đúng phạm vi và an toàn?"}
    E -->|Không| F["Bỏ dữ liệu, giữ mã lý do"]
    E -->|Có| G["Gắn ticket và ID sự kiện"]
    G --> H{"Mốc đã tồn tại?"}
    H -->|Rồi| C
    H -->|Chưa| I["Ghi checkpoint cục bộ"]
    I --> C
```

## 4. Kết thúc công việc

```mermaid
sequenceDiagram
    participant A as AI
    participant H as Hook Stop
    participant M as MCP
    participant S as SQLite
    opt AI quên chốt lượt
        H->>S: Kiểm tra ticket còn mở
        H-->>A: Nhắc một lần
    end
    A->>M: finish_task với 0 đến 3 bài
    M->>M: Kiểm tra schema, quyền và nội dung
    alt Dữ liệu không hợp lệ
        M-->>A: Từ chối và không lưu payload
    else Không có phát hiện
        M->>S: Chốt rỗng
    else Có bằng chứng mới
        M->>S: Ghi ứng viên và việc kiểm chứng
        S-->>M: Biên nhận có ID
        M-->>A: Xác nhận đã ghi
    end
```

## 5. Worker hợp nhất

```mermaid
flowchart TD
    A["Có dữ liệu mới hoặc đến hạn"] --> B{"Có việc chưa xử lý?"}
    B -->|Không| C["Ngủ, không gọi model"]
    B -->|Có| D["Giữ quyền xử lý theo lô"]
    D --> E["Tìm bản trùng và nguồn"]
    E --> F{"Bằng chứng kiểm tra được?"}
    F -->|Đủ và ít rủi ro| G["Cập nhật memory riêng"]
    F -->|Cần thêm dữ kiện| H["Chờ xác minh"]
    F -->|Nguồn mâu thuẫn| I["Giữ riêng để đối chiếu"]
    G --> J["Ghi revision và cập nhật chỉ mục"]
    H --> K["Lưu kết quả và mốc xử lý"]
    I --> K
    J --> K
```

## 6. Trùng nội dung hay khác điều kiện

```mermaid
flowchart TD
    A["Ứng viên mới"] --> B{"Trùng khóa nội dung?"}
    B -->|Có| C["Trả biên nhận hoặc bổ sung nguồn"]
    B -->|Không| D["Lọc project, component và version"]
    D --> E["Tìm các note gần nghĩa"]
    E --> F{"Mối quan hệ"}
    F -->|Cùng kết luận| G["Gộp khi cùng điều kiện"]
    F -->|Khác môi trường| H["Giữ hai note có liên kết"]
    F -->|Trái ngược| I["Đánh dấu tranh chấp"]
    F -->|Chưa liên quan| J["Giữ ứng viên mới"]
```

## 7. Thay đổi source và rà soát tài liệu

```mermaid
flowchart TD
    A["Git diff hoặc thay đổi Markdown"] --> B["Đối chiếu đường dẫn theo component"]
    B --> C["Xác định tài liệu và note bị ảnh hưởng"]
    C --> D["Tạm ngừng dùng kết luận cũ"]
    D --> E{"Đã xác minh nguồn mới?"}
    E -->|Còn đúng| F["Cập nhật lần kiểm tra"]
    E -->|Cần sửa| G["Tạo diff trên tài liệu gốc"]
    E -->|Thiếu bằng chứng| H["Chờ kiểm tra lại"]
    G --> I["Kiểm tra riêng tư, link, test và build"]
    I --> J{"Đủ điều kiện chia sẻ?"}
    J -->|Có| K["Trình duyệt đề xuất"]
    J -->|Không| L["Giữ cục bộ"]
```

## 8. Vòng đời một bài học

```mermaid
stateDiagram-v2
    [*] --> Captured
    Captured --> Rejected: Không an toàn
    Captured --> Pending: Chờ bằng chứng
    Pending --> Verified: Kiểm chứng đạt
    Pending --> Rejected: Sai
    Verified --> Stale: Nguồn đổi hoặc đến hạn
    Verified --> Disputed: Có mâu thuẫn
    Stale --> Verified: Đã xác minh lại
    Disputed --> Verified: Đã giải quyết
    Disputed --> Superseded: Có revision thay thế
    Stale --> Superseded: Có revision thay thế
    Superseded --> Archived
```

Trong v0.2, approved tương ứng một ghi chú được người dùng duyệt. source-changed và review-due do chương trình tính khi đọc. Những tên khác trong sơ đồ mô tả mô hình đích.

## 9. Từ tài liệu sang sidebar

```mermaid
flowchart TD
    A["Markdown gốc"] --> C["Lập catalog"]
    B["Cấu hình module và thứ tự"] --> C
    C --> D["Modules"]
    C --> E["Reference"]
    C --> F["Liên kết giữa tài liệu"]
    D --> G["Overview và Chapters"]
    E --> H["Runbook, API, ADR và RFC"]
    G --> I["Một URL cho mỗi tài liệu"]
    H --> I
    F --> I
    I --> J["Mục lục trong trang"]
```
