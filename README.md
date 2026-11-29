# SuperCha — bộ điều phối nhiều AI CLI

Ứng dụng desktop (Electron + React) điều khiển **Claude Code**, **Codex CLI**, **Antigravity CLI** (và CLI tùy chỉnh) như các "công nhân" chạy ngầm.

## Chạy

```powershell
npm install
npm run dev      # Vite + Electron, hot reload
npm start        # build rồi chạy bản production
npm test         # unit test (parser, router, hook quyền)
npm run e2e -- claude            # smoke test với CLI thật (tốn một ít quota)
npm run e2e:flow -- antigravity  # resume + từ chối quyền
```

## Build bản Windows `.exe`

```powershell
npm install
npm run dist:win
npm run smoke:portable  # kiểm tra chính file .exe: giao diện, backend, cài đặt
```

File chạy trực tiếp (không cần cài đặt): `release/SuperCha-<version>-Windows-x64.exe`.
Các AI CLI vẫn cần được cài đặt và đăng nhập trên máy sử dụng.
Gói giữ các script bên ngoài ASAR để các CLI có thể chạy hook và MCP server đi kèm.

## Kiến trúc

| File | Vai trò |
|---|---|
| `electron/agents.cjs` | Adapter cho từng CLI: cách gọi headless + parser chuyển stdout về định dạng chung `{kind: text/thought/tool_call/tool_result/result/…}` |
| `electron/acpClient.cjs` | Client Agent Client Protocol (JSON-RPC qua stdio) cho Antigravity (`agy acp`): stream suy nghĩ/tool, nhận `session/request_permission`, resume phiên |
| `electron/cliRunner.cjs` | `spawn` tiến trình con, tách dòng, phát sự kiện, hủy cả cây tiến trình |
| `electron/permissionServer.cjs` + `hooks/permission-hook.cjs` | Cầu nối cấp quyền: hook `PreToolUse` của Claude Code gửi lệnh gọi tool về app, chờ bạn bấm Allow/Deny |
| `electron/orchestrator.cjs` | Router tự chọn agent, phiên hội thoại liên tục (`--resume`), pipeline **Plan → Execute song song → Review chéo** |
| `electron/workspace.cjs` | Ngữ cảnh dùng chung: `.supercha/MEMORY.md`, `.supercha/mcp.json`, `PLAN.md`, `REVIEW.md` |
| `src/` | Giao diện 3 cột: cây thư mục · chat điều phối · Preview/Diff/Terminal log |

### Cấp quyền
- **Claude Code**: dùng hook thật (không phải gõ `y\n` vào stdin): mọi Edit/Write/Bash/MCP đều hiện popup; lệnh nguy hiểm (`rm -rf`, `git push`, `--force`…) được tô đỏ. Tool chỉ đọc được cho qua.
- **Codex** (`codex exec --json`): chạy chế độ `--full-auto` (sandbox ghi trong workspace), vì chế độ headless không hỏi được.
- **Antigravity** (`agy acp`): mỗi yêu cầu cấp quyền qua ACP hiện thành popup giống Claude. Full auto thêm `--dangerously-skip-permissions`.
  Lưu ý: thư mục nằm trong `trustedWorkspaces` của `~/.gemini/antigravity-cli/settings.json` (máy này: `C:\Users\nguye`) thì Antigravity tự sửa file không hỏi; chỉ lệnh shell mới hiện popup.

### MCP dùng chung
Khai báo server trong `.supercha/mcp.json` (`{"mcpServers": {...}}`). SuperCha truyền nó vào Claude qua `--mcp-config`, vào Codex qua `-c mcp_servers.*`, và vào Antigravity qua tham số `mcpServers` của `session/new`.

### CLI tùy chỉnh
Tạo `.supercha/agents.json`:
```json
{ "mycli": { "label": "My CLI", "command": "mycli", "args": ["run", "{prompt}"] } }
```
Không có `{prompt}` thì prompt được gửi qua stdin.

### Pipeline
1. Planner (mặc định Claude) viết `.supercha/PLAN.md` dạng checklist `- [ ] task`.
2. App tách từng task, chia vòng tròn cho các executor, chạy song song (tối đa 2 cùng lúc).
3. Reviewer kiểm tra `git diff`, ghi `REVIEW.md` với `VERDICT: APPROVE` / `CHANGES NEEDED`.
4. Bạn bấm **Accept**, hoặc **Reject** (`git stash -u`, khôi phục được bằng `git stash pop`).

## Giới hạn hiện tại
- Router là bộ lọc từ khóa, chưa dùng model nhỏ.
- Các executor chạy song song trên cùng một thư mục; planner được yêu cầu chia task không đụng chung file, nhưng không có worktree riêng.

## Cài đặt bổ sung

- **Ngôn ngữ / Language**: chọn Tiếng Việt hoặc English trong Cài đặt. Lựa chọn được lưu khi mở lại app.
- **Plugins & Skills**: cài file `SKILL.md` hoặc file JSON theo cấu trúc `{"mcpServers":{"name":{"command":"node","args":["server.cjs"],"env":{}}}}`. Plugin ở đây là MCP stdio, chưa phải marketplace hoặc gói plugin riêng của từng CLI. Có thể bật/tắt và gỡ từng tiện ích. Skill được đưa vào tin nhắn tiếp theo; MCP có thể cần chat mới nếu CLI giữ kết nối phiên cũ.
- **Computer use**: bật trong Cài đặt để cung cấp MCP chụp màn hình chính, click, nhập chữ và bấm phím trên Windows. Mặc định tắt. Quyền chạy công cụ do CLI và chế độ quyền đang chọn quyết định.
- **Ảnh trong chat**: hỗ trợ Markdown ảnh (đường dẫn tuyệt đối trên máy, URL, data URL), ảnh trong kết quả công cụ Claude/Codex/ACP. Bấm ảnh để phóng to; Esc để đóng. Ảnh trên máy giới hạn 20 MB; file bị xóa hoặc di chuyển sẽ không tải lại được.

Kiểm tra giao diện không dùng quota: chạy Electron với `test/desktop-smoke.cjs` (bỏ biến môi trường `ELECTRON_RUN_AS_NODE` nếu có). Bài kiểm tra dùng dữ liệu tạm riêng.

## Cấu trúc code

```
electron/
  main.cjs        khởi động: tạo service, nối với nhau, mở cửa sổ
  agents/         mỗi CLI một file: claude, codex, antigravity, custom (+ index.cjs: danh sách)
  core/           store (dự án, chat), messages, context (ngữ cảnh), extensions, exec, workspace
  runtime/        cliRunner, acpClient, permissionServer, orchestrator (chạy agent & nhóm agent)
  services/       chatService, agentService (model, hạn mức, cài đặt/đăng nhập CLI), contextService, bus
  ipc/            toàn bộ kênh IPC, gom theo nhóm
src/              giao diện React (components/, lib/)
test/             unit test (npm test), e2e với CLI thật (npm run e2e:*), kiểm tra giao diện (npm run smoke, desktop:projects)
```

Thêm một CLI mới: tạo `electron/agents/<tên>.cjs` theo mẫu `claude.cjs` rồi thêm vào `agents/index.cjs`.

## Dự án nhiều thư mục

Một dự án gồm tên + nhiều thư mục nguồn. Thư mục đầu tiên là **thư mục chính**: agent chạy ở đó và `.supercha/` nằm ở đó. Các thư mục khác được truyền cho CLI bằng `--add-dir` và được quét vào ngữ cảnh dự án (không ghi gì vào các thư mục phụ).

### Bật/tắt CLI
Trong **Cài đặt → Kết nối CLI**, mỗi CLI có công tắc riêng. Lựa chọn được lưu khi mở lại app. CLI bị tắt không nhận tác vụ mới (kể cả trong nhóm agent), không tự tải model/hạn mức và không kiểm tra đăng nhập. Công tắc không đăng xuất hay gỡ CLI khỏi máy. Tác vụ đã chạy vẫn tiếp tục; dùng **Dừng** trong chat để hủy.

### Ngữ cảnh và hiệu quả agent

- Codex nhận snapshot ngữ cảnh khi bắt đầu hoặc khi nội dung đổi (quy tắc, bộ nhớ, danh mục/phiên bản skill). Snapshot không đổi không được gửi lặp lại trong cùng phiên. Khi mở lại app, snapshot được xác nhận lại ở lượt đầu.
- Khi chuyển agent rồi quay lại, app gửi phần trao đổi chưa được agent đó xử lý, gồm kết quả nhóm agent. Chỉ cập nhật mốc đã đọc sau lượt thành công; phiên cũ được chuyển đổi tự động.
- Skill được giới thiệu bằng danh mục mô tả ngắn. Agent đọc file hướng dẫn trong `.supercha/cache/skills/` khi phù hợp với tác vụ; không nhét toàn bộ skill vào prompt. Danh mục dài có file chỉ mục riêng, và đổi/tắt skill làm thay đổi phiên bản ngữ cảnh.
- Bộ nhớ gửi cho agent ưu tiên các mục gần cuối file, loại bản trùng và giới hạn 3.000 ký tự. File gốc được giữ nguyên. Hướng dẫn yêu cầu cập nhật kiến thức lỗi thời thay vì thêm lặp lại.
- Checklist dành cho tác vụ đáng kể có nhiều giai đoạn. Câu hỏi, sửa đổi nhỏ và lỗi đơn giản không bắt buộc lập kế hoạch. Chỉ kiểm tra ở mức phù hợp, báo rõ những gì chưa xác minh.

Các kiểm tra này xác nhận luồng truyền ngữ cảnh; chưa phải phép đo cho thấy model giải bài tốt hơn ứng dụng chính chủ.
