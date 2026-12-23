# Sidebar cho kho tài liệu

![Bản chạy thật ở chương WAL](assets/modules-local.png)

Mockup hiển thị một phần menu. Thiết kế lấy cảm hứng từ [Networking Fundamentals của Edwin Philip](https://edwinphilip.github.io/guides/networking/). Bản 0.5 có 11 module, 3 module còn lại là kế hoạch. Xem [mockup ban đầu](assets/knowledge-base-modules-preview.png).

## Cách tổ chức

- Modules dành cho học theo lộ trình. Mở module của URL hiện tại, giữ chương đang xem trong vùng nhìn thấy. Mục lục bên phải chỉ liệt kê đề mục của bài.
- Reference dành cho tra cứu vận hành. Có 251 đường dẫn trong observability/runbooks trên tổng số 326 trang Observability của snapshot. Nhóm theo service hoặc hệ thống. Tìm theo mã alert, phần mềm hoặc đường dẫn.
- Một file có thể xuất hiện ở nhiều lộ trình nhưng chỉ có một URL. Thanh tìm kiếm toàn cục dùng toàn bộ catalog. Không sinh URL mới theo số chương.
- Mobile có nút mở menu, đóng sau khi chọn và trả focus về nút mở. Dùng phím Tab, Enter và Escape. Không ẩn đường vào menu khi thu nhỏ.
- Chỉ hiển thị Labs, FAQ, Operations hoặc Related decisions khi tìm được ít nhất một bài tương ứng. Giữ template, archive và draft ngoài lộ trình mặc định.

## Danh mục 14 module đề xuất

| ID | Module | Nguồn trong docs/ hoặc việc cần bổ sung |
|---|---|---|
| 01 | Platform & GitOps | platform/ |
| 02 | Microservices & API | api/ và frontend/ |
| 03 | PostgreSQL 18 | databases/fundamentals/ và databases/ |
| 04 | Observability | observability/metrics, tracing, logging, profiling |
| 05 | Security & Secrets | security/ và secrets/ |
| 06 | Testing & Reliability | testing/ và observability/slo/ |
| 07 | Caching & Valkey | caching/ và api/caching.md |
| 08 | OpenTelemetry | observability/opentelemetry/ |
| 09 | ClickHouse Internals | observability/clickhouse/internals/ |
| 10 | Temporal & Workflows | api/temporal.md, api/workflows.md, platform/worker-autoscaling.md |
| 11 | CI/CD Engineering | platform/ci-cd/ |
| 12 | AI-Assisted Engineering | Cần biên soạn hướng dẫn công khai riêng |
| 13 | Zero Trust & PKI | Bổ sung lab đã rà soát |
| 14 | Infrastructure as Code | Bổ sung tài liệu Terraform |

## Ví dụ cấu hình mục tiêu cho PostgreSQL

```yaml
modules:
  - id: postgresql
    order: 3
    title: PostgreSQL 18
    overview: docs/databases/fundamentals/README.md
    chapters:
      directory: docs/databases/fundamentals
      include: "[0-9][0-9]-*.md"
      sort: filename
    operations:
      - docs/databases/architecture.md
      - docs/databases/cloudnativepg.md
      - docs/databases/poolers.md
      - docs/databases/backup-policy.md
      - docs/databases/disaster-recovery.md
    runbooks:
      directory: docs/observability/runbooks/postgresql
```

Mẫu YAML là phương án ban đầu. Bản chạy thật dùng [modules.json](../knowledge/modules.json) với các trường overview, numbered, chapters, labels và operations. Khi thêm module, kiểm tra trùng ID, thiếu đích và thứ tự chương. Tại trang WAL cần hiện chương 04 trên 14, Previous tới 03, Next tới 05. Nhãn sidebar có thể rút gọn tiêu đề. Giữ nguyên nội dung gốc và link trực tiếp.
