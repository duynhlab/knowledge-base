> Tài liệu nghiên cứu ban đầu cho v0.2. Để chạy v0.3, xem [START-HERE.md](START-HERE.md) và [ROADMAP.md](ROADMAP.md).

# AI cập nhật kiến thức sau công việc

**Dành cho duynhlab/knowledge-base · Bản thử nghiệm 0.2 · 22/12/2026**

Mục tiêu là giảm số lần điều tra lại cùng một vấn đề. Một lượt làm việc có thể kết thúc với 0 bài học. Một bài học có ích khi nó giúp phiên sau chọn đúng bước chẩn đoán, tránh lặp lại cách đã thất bại hoặc biết lúc nào một kết luận cũ hết hiệu lực.

## 1. Duyệt tự động hóa đến đâu?

Mình kiểm tra [duyet/kb tại commit 7e4f30d](https://github.com/duyet/kb/tree/7e4f30d9067639191e369a72819e86e76a416973). Tất cả blob trong bản tải về khớp cây Git. Đây là quan sát về code công khai. Lịch chạy và cấu hình trên máy cá nhân của Duyệt có thể khác.

| Thành phần đã kiểm tra | Hành vi | Cách áp dụng |
|---|---|---|
| [wire.sh](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/scripts/wire.sh#L25-L33) | Chèn một đoạn hướng dẫn có dấu mốc vào cấu hình agent. Agent phải tự gọi lệnh khi cần. | Chỉ kích hoạt theo project. Cấu hình agent dùng chung có thể kéo bối cảnh công ty sang homelab. |
| [MEMORY.md](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/MEMORY.md) | Một dòng gợi nhớ cho mỗi note. | Giữ MEMORY.md của Duy ngắn theo câu hỏi, sau đó truy vấn MCP. Tránh nạp toàn bộ 615 trang. |
| [Ghi khi đang làm](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/memory/feedback/feedback-docs-write-on-exit.md#L14-L16) | Ghi ngay khi đã có bằng chứng. Kiểm tra note cũ trước. | Việc dài nên chia theo mốc tái hiện lỗi, xác nhận nguyên nhân và kiểm thử. Bản 0.2 gom kết quả vào một lần chốt mỗi lượt. |
| [bin/kb](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/bin/kb#L23-L58) | capture nối dòng theo ngày. dream in hướng dẫn. gen chạy bộ sinh chỉ mục. autosync tùy chọn chạy đồng bộ Git mỗi 15 phút. | Tách việc thu thập, đánh giá, kiểm duyệt và xuất bản. Cron Git chỉ đồng bộ dữ liệu đã có. |
| [DREAM.md](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/DREAM.md) | Agent hợp nhất, tách note, kiểm tra nguồn cũ, chỉnh liên kết, dọn inbox và ghi dấu lần xử lý. | Chỉ đưa nhóm thay đổi, xung đột và đến hạn vào lượt rà soát. Giữ lịch sử ADR và RFC. |
| [okf_gen.py](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/scripts/okf_gen.py#L242-L259) | Sinh chỉ mục từng thư mục và đồ thị từ note. | Dùng lại liên kết Markdown hiện có và backlinks. Chưa cần đổi toàn bộ tài liệu sang định dạng note. |
| [lint.sh](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/scripts/lint.sh) và [CI](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/.github/workflows/lint.yml) | Kiểm tra metadata, liên kết, độ phủ chỉ mục và chuỗi nhạy cảm. CI còn chạy Gitleaks. | Nên bổ sung kiểm tra secret độc lập trước khi publish. CI của bản 0.2 chỉ build và test. |
| [sync.sh](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/scripts/sync.sh#L12-L22) | Bỏ qua lỗi pull, stage toàn bộ thay đổi, commit và push nhánh đang checkout. | Tránh sao chép cách này vào repo có code web và tài liệu vận hành. Chỉ đưa diff đã chọn vào PR. |

### Những gì mình đã chạy thử

- Bản gốc có 204 note, gồm 87 note chủ đề, 58 về dự án, 27 về người dùng, 24 về phản hồi và 8 tham chiếu. Lint của repo trả về thành công. 53 file inbox còn trong snapshot. Một file có thể chứa nhiều việc. Không thể suy ra số phiên chưa xử lý chỉ từ số file.
- Trên bản sao cô lập, gọi capture hai lần với cùng câu tạo hai dòng. Chạy dream chỉ in hướng dẫn. Chạy gen sinh 17 index, đồ thị 204 nút và 652 cạnh. Nội dung MEMORY.md và memory/log.md giữ nguyên. Để đưa một quan sát thành bài học cần agent hoặc người xử lý phần ý nghĩa.
- Trong snapshot, README nói về hai skill dưới skills/ nhưng cây file không có thư mục đó. Có hướng dẫn dành cho Hermes tại agents/hermes/kb/SKILL.md. Không nên giả định cài repo là mọi client tự có skill.
- [Trạng thái công khai](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/.agent/state.json) đánh dấu nguồn bằng đường dẫn và ngày. Nếu tài liệu đổi tại cùng đường dẫn, cần so nội dung. Bản thử nghiệm lưu dấu phiên bản theo nội dung Markdown.
- [Mẫu note](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/memory/_TEMPLATE.md) tách mô tả, nguồn và quan hệ. [Quy ước](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/AGENTS.md) cho phép link tới ghi chú tương lai, nhưng lint thực tế sẽ chặn link đó. Nên kiểm thử cả người viết lẫn bộ đọc trên cùng một fixture.

## 2. Luồng đã triển khai trong bản 0.2

```mermaid
flowchart TD
  A[UserPromptSubmit] --> B[Tạo mã cho lượt làm việc]
  B --> C[Tra bài đã duyệt và tài liệu]
  C --> D[Thực hiện và kiểm chứng]
  D --> E{Có bài học mới?}
  E -->|Không| F[Chốt với danh sách rỗng]
  E -->|Có| G[finish_task]
  G --> H[Kiểm tra và lưu pending]
  H --> I[Review theo chủ đề]
  I -->|Duyệt| J[Phiên sau tra cứu]
  I -->|Sai| K[Loại khỏi tìm kiếm]
  I -->|Nguồn đổi| L[Xác minh lại]
  J --> C
```

| Khi nào | Cơ chế và giới hạn |
|---|---|
| Bắt đầu lượt | Hook UserPromptSubmit phát một ticket dùng trong project hiện tại, thêm hướng dẫn cho model. Hook nhận JSON từ client nhưng bỏ qua nội dung prompt và đường dẫn transcript. |
| Điều tra | Agent dùng search_docs, read_doc, related_docs và recall_lessons. Bài đã duyệt vẫn cần đối chiếu hiện trạng. Bản nháp chỉ được truy vấn khi chọn includePending. |
| Gần xong | Agent gọi finish_task một lần với 0–3 bài học. Mỗi bài có topic, target, finding, evidence và nextCheck. Chưa có tài liệu đích thì không ghi bừa, đề xuất tài liệu mới riêng. |
| Agent quên | Khi bật --remind, Stop chỉ xin thêm một lượt xử lý cho ticket còn mở. Có kiểm tra stop_hook_active. Có thể phát sinh thêm chi phí model. Nếu client bị tắt, quyền tool bị từ chối hoặc agent bỏ qua thì có thể không ghi được. |
| Ghi thành công | Ghi và đọc lại trong giao dịch SQLite. Gọi lại cùng ticket và nội dung trả biên nhận cũ. Ticket khác có cùng dữ liệu gốc được nhận diện trùng. Cùng chủ đề nhưng bằng chứng khác sẽ được giữ riêng. |
| Xem lại | dream nhóm theo chủ đề. Người duyệt có thể giữ, từ chối, thay thế tường minh bằng ID cũ hoặc yêu cầu kiểm tra lại. Bản này không có AI chạy nền tự xử lý hàng đợi. |
| Nguồn đổi | Loại khỏi recall khi trang Markdown đổi nội dung hoặc đã quá 30 ngày kể từ lúc duyệt. Bài bị thay đổi nguồn cần ghi nhận mới. Bài chỉ quá hạn có thể duyệt lại sau xác minh. |
| Lên website | Tạo diff riêng cho file thuộc docs/ nếu nội dung phù hợp để công khai. Việc duyệt local không sửa Markdown, không commit, không đẩy Git, không deploy. |

**Hai loại trạng thái riêng biệt.** Archived, Proposed và Not deployed là nhãn của tài liệu. Pending, approved, rejected và superseded là trạng thái của bài học. Một ghi chú được duyệt vẫn có thể trở nên cũ. Trạng thái của trang web dựa trên quy ước và nhận diện văn bản, không xác nhận tình trạng Kubernetes.

## 3. Cài thử với một project

Yêu cầu Node.js 24, macOS hoặc Linux. Chạy từ thư mục knowledge-base sau khi giải nén. Thay giá trị PROJECT bằng đường dẫn thực. Giữ nguyên vị trí hai thư mục khi dùng, vì bộ nhớ phân biệt theo vị trí của cả hai.

```bash
npm ci
npm run build
npm test
PROJECT="$HOME/src/homelab"
node scripts/config-example.mjs "$PROJECT" hooks --remind
```

Lệnh cuối chỉ in cấu hình dựa trên đường dẫn Node, KB và project hiện tại. Bỏ --remind nếu muốn chỉ thêm nhắc nhở ở đầu lượt. Không cần chạy web dev server để MCP hoạt động.

### Codex CLI

1. Chạy `node scripts/config-example.mjs "$PROJECT" codex`. Ghép kết quả vào file .codex/config.toml của project đã tin cậy. Nếu có entry cùng tên, thay entry đó.
2. Ghép phần hooks của kết quả lệnh hooks ở trên vào .codex/hooks.json trong project. Giữ lại các hook đang có. Không tạo hai bản đăng ký trùng.
3. Mở phiên ở chính thư mục PROJECT. Dùng /hooks để xem và xác nhận cấu hình, kiểm tra MCP đã kết nối. Cần cho phép ghi vào kho local nếu client giới hạn filesystem. Không cần mở quyền cho toàn bộ máy.

Tham khảo [Codex hooks](https://developers.openai.com/codex/hooks) và [MCP](https://developers.openai.com/codex/mcp/).

### Claude Code

1. Chạy `node scripts/config-example.mjs "$PROJECT" claude`. Ghép phần mcpServers vào .mcp.json của project. Giữ cấu hình có đường dẫn máy cá nhân ở local.
2. Ghép phần hooks vào .claude/settings.local.json. Khởi động lại tại PROJECT, kiểm tra /hooks và /mcp. Dùng một cấu hình cho mỗi event.
3. Nếu dùng cả hai client, cho cả hai trỏ tới đúng cùng một thư mục KB và project, trên cùng tài khoản hệ điều hành.

Tham khảo [Claude Code hooks](https://code.claude.com/docs/en/hooks) và [MCP](https://code.claude.com/docs/en/mcp).

Không đặt project công ty vào cấu hình dùng cho homelab. Hook kiểm tra cwd chính xác nên khi mở từ thư mục con sẽ không cấp ticket. MCP vẫn trỏ tới project được cấu hình cố định. Không đăng ký MCP có quyền ghi ở cấp global. Các file cấu hình có đường dẫn cục bộ cần loại khỏi commit.

## 4. Ví dụ hai lượt làm việc

**Tình huống minh họa, không phải kết quả chạy trên cluster của bạn.** Hai runbook có sẵn đã phân biệt lỗi reconcile ScaledObject và lỗi trigger. Nếu chỉ đọc lại thông tin này, agent nên gửi danh sách rỗng. Chỉ nhập giả lập bên dưới trong project thử riêng khi cần kiểm tra.

Lượt 1 — “Đây là một bài tập giả lập. Hai worker cùng tên logic nhưng khác version. Bản cũ thiếu Deployment đích và trigger bản mới vẫn khỏe. So sánh hai runbook KEDA, đề xuất thứ tự kiểm tra và lưu đúng một ghi chú thử, đánh dấu simulated.”

```json
{
  "ticket": "<ticket do hook cung cấp>",
  "lessons": [{
    "topic": "keda-worker-version-triage",
    "target": "docs/observability/runbooks/keda/KedaScaledObjectErrors.md",
    "finding": "An old worker version can have a missing target even when the new version has a healthy trigger.",
    "evidence": "Simulated exercise only. Old target missing and new trigger healthy in the provided scenario.",
    "nextCheck": "Match the alert object and target to the same worker version before checking trigger health."
  }]
}
```

Chạy các lệnh sau từ thư mục KB. Chỉ duyệt dữ kiện đã kiểm chứng. Với ví dụ giả lập, dùng reject sau khi thử.

```bash
node scripts/review.mjs "$PROJECT" path
node scripts/review.mjs "$PROJECT" dream
node scripts/review.mjs "$PROJECT" list
```

| Hành động | Lệnh |
|---|---|
| Duyệt local | `node scripts/review.mjs "$PROJECT" approve NEW_ID` |
| Thay bản cũ | `node scripts/review.mjs "$PROJECT" approve NEW_ID OLD_ID` |
| Từ chối hoặc thu hồi | `node scripts/review.mjs "$PROJECT" reject ID` |

Lượt 2 — “Dùng recall_lessons với query keda và includePending=true. Cho biết trạng thái, đối chiếu KedaScaledObjectErrors với KedaScalerErrors rồi nêu bước kiểm tra đầu tiên. Không chạy lệnh trên cluster.”

Kỳ vọng trước khi duyệt là bản thử chỉ hiện khi truy vấn cả pending. Sau khi reject, nó biến mất khỏi kết quả tìm. Duyệt local không cần build lại web. Khi docs/ thay đổi, chạy npm run index rồi khởi động lại MCP. Nếu xuất bản web hãy build và test lại.

## 5. Dữ liệu, chi phí và giới hạn

- SQLite có sẵn trong Node 24 được dùng để quản lý giao dịch, ticket và thay thế bản cũ. Website vẫn lấy Markdown làm nguồn. Không cần dịch vụ cơ sở dữ liệu, embedding hoặc một API LLM thứ hai.
- File local ở ~/.local/share/duynhlab-kb/ theo từng cặp đường dẫn. Trên POSIX thư mục dùng quyền 0700, file 0600. File chưa mã hóa riêng. Agent có quyền shell cùng tài khoản có thể đọc hoặc sửa file. Duyệt qua CLI là quy trình làm việc, không phải biên phân quyền độc lập.
- Không lưu toàn bộ chat, log hay prompt vào SQLite. Bộ lọc mẫu chuỗi chỉ giảm sai sót. MCP client và model có thể nhìn thấy dữ liệu tool. Không đưa dữ liệu nội bộ, thông tin cá nhân hay bí mật vào đầu vào. Bản thử không tự quét hay phân loại mọi dữ liệu mật.
- Ticket hết hạn sau 24 giờ và dọn khi mở lượt mới. Lượt mới cùng session thay ticket trước. Ghi chú bị reject/superseded vẫn còn trong SQLite để đối chiếu. Muốn xóa dữ liệu, tìm đúng file bằng lệnh path, dừng MCP và quản lý file theo chính sách lưu trữ cá nhân. Tắt chức năng bằng cách gỡ đúng hai hook đã thêm và bỏ --project cùng đường dẫn khỏi MCP.
- Phiên bản 0.2 phát hiện trùng chính xác sau chuẩn hóa giới hạn, nhóm theo topic do agent chọn. Hai topic khác nhau vẫn có thể cùng ý. Thay đổi ở manifest, branch hay cluster mà chưa cập nhật Markdown sẽ không được tự phát hiện. Mỗi checkout/worktree có vùng riêng.
- Thử nghiệm bằng hook JSON giả lập và MCP stdio thật. Chưa chạy phiên model thật trên máy người dùng. Không có lịch nền, đồng bộ nhiều máy, tự duyệt, tạo PR hay đưa bài học lên website.

## 6. Nâng cấp đề xuất sau khi dùng thử

1. **Đo trước khi mở rộng.** Theo dõi lượt có bằng chứng hữu ích, số bản trùng, thời gian chờ duyệt và số lần dùng lại có ích. Không lấy số note tạo được làm mục tiêu.
2. **Thu hẹp vòng rà soát.** Mỗi tuần hoặc khi có 5 ghi chú mới, đưa kết quả dream và [DREAM.md](DREAM.md) cho agent được phép đọc dữ liệu local. Yêu cầu đề xuất gộp, giữ, kiểm chứng hoặc loại bỏ cùng diff. Đây là gợi ý tần suất. Không có job chạy ngầm.
3. **Gắn với thay đổi triển khai.** Lưu tham chiếu được phép gồm commit, phiên bản và đường dẫn manifest. Khi diff chạm tệp liên quan, chỉ đánh dấu nhóm đó cần xem lại. Phân biệt desired state và quan sát thực tế.
4. **Khi cần chia sẻ.** Dùng bản đề xuất đã ẩn thông tin riêng để tạo PR có giới hạn đường dẫn. Chạy kiểm tra secret, liên kết, build và review người phụ trách. Tách quyền ghi đề xuất khỏi quyền publish. Giữ GitOps và quyền cluster ngoài MCP tra cứu.
