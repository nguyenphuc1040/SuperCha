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

### Pipeline và Công việc
1. Planner tạo kế hoạch JSON trong `.supercha/runs/<id>/`: mỗi task có ID, phạm vi file, điều kiện đạt và các task phụ thuộc.
2. App chạy tối đa 2 task đồng thời theo mặc định (giới hạn 4), chờ phụ thuộc và chạy tuần tự các task trùng phạm vi file hoặc chưa xác định file.
3. Lệnh kiểm tra của dự án (nếu cấu hình) chạy trước review. Kết quả lệnh, mã thoát và nhật ký do ứng dụng ghi lại, tách khỏi lời báo cáo của agent.
4. Reviewer ghi báo cáo riêng cho từng lần thử. Planner/reviewer lỗi hoặc verdict không hợp lệ không được công nhận thành công. Trạng thái phân biệt hoàn thành, cần sửa, lỗi và bị ngắt.
5. **Công việc → Xem thay đổi**: chọn file, xem diff một/hai cột, bấm dòng để góp ý, gửi góp ý cho agent sửa, hoặc lưu mốc để xem phần thay đổi từ lần review trước.
6. **Tiếp tục / chạy lại phần lỗi** giữ các task đã xong, chỉ thử lại phần chưa xong. Nếu reviewer yêu cầu sửa hoặc lệnh kiểm tra thất bại, agent nhận các phát hiện/nhật ký để sửa trước khi kiểm tra và review lại. Mỗi lượt có checkpoint riêng; lịch sử và hàng đợi được lưu khi đóng app. Hàng đợi đã khôi phục chờ người dùng bấm tiếp tục.

### Bản làm việc riêng
Trong **Công việc → Thiết lập**, chọn **Bản riêng bằng Git** để mỗi lượt có nhánh và Git worktree riêng cho từng repository. Bản riêng bắt đầu từ commit hiện tại, không mang theo thay đổi chưa commit. Các thư mục con thuộc cùng repository dùng chung một worktree. Mặc định vẫn là làm trực tiếp để tương thích với dự án không dùng Git và môi trường đang mở.

- **Nhận thay đổi vào dự án** kiểm tra patch của tất cả repository trước khi ghi. Giữ nguyên Git index của thư mục gốc và chặn xung đột với thay đổi hiện có. Nếu lỗi phát sinh giữa lúc ghi nhiều repository, các repository đã nhận được ghi lại để lần thử tiếp theo không áp dụng lặp.
- **Cất bản riêng** giữ nguyên thư mục gốc và giữ bản làm việc để có thể kiểm tra lại. App không tự xóa worktree hoặc stash toàn bộ dự án.
- Lượt làm trực tiếp được so với snapshot lúc bắt đầu; app không tự hoàn tác vì không thể xác định an toàn quyền sở hữu các thay đổi tiếp theo. Hai agent không được chạy đồng thời trong cùng thư mục làm trực tiếp qua SuperCha.
- Mục **Chạy & Git** có trạng thái repository, commit, push, PR nháp (cần `gh` đã đăng nhập), cập nhật từ nhánh đang mở ở thư mục gốc, và tiếp tục/hủy thao tác khi gặp conflict. Các thao tác chạy khi người dùng bấm nút; app không tự push hoặc tạo PR.

### Lệnh dự án và cấu hình giao việc
**Công việc → Thiết lập** lưu lệnh chuẩn bị, chạy ứng dụng, kiểm tra và dọn tiến trình. Lệnh chuẩn bị chạy khi tạo công việc mới; lệnh kiểm tra chạy trước review nhóm agent. Có thể chạy/dừng từng lệnh và xem nhật ký trong **Chạy & Git**. Lệnh chạy app tự nhận URL localhost để mở preview. Các tiến trình do app tạo được dừng khi đóng app; lệnh khác ngoài dev có giới hạn 10 phút. Lệnh dùng shell của hệ điều hành (`cmd.exe` trên Windows); dùng `&&` để nối bước cần thành công trước bước sau.

Cấu hình giao việc dùng lại lưu agent, model, mức suy nghĩ, quyền và chế độ một agent/nhóm. Có sẵn **Sửa nhanh** và **Triển khai có review**. Bảng công việc hỗ trợ thêm việc, tìm kiếm, giao việc và mở chat liên quan. Khi không chọn agent cụ thể, router xét ý định, CLI đã bật/đã cài, hạn mức đã biết và số lượt đang chạy; không gọi thêm model để phân công.

Browser đã có nút chọn phần tử: bấm phần tử trong trang, mô tả điều cần sửa và gửi selector, văn bản cùng vị trí cho agent. Không yêu cầu trang cung cấp React source mapping; nếu trang có `data-source` thì thông tin đó được gửi kèm.

## Giới hạn hiện tại
- Router dùng luật và tình trạng CLI, chưa đo chất lượng lựa chọn bằng benchmark.
- Các executor trong cùng một công việc dùng chung bản làm việc và được xếp lịch theo phạm vi file khai báo. Phạm vi là kế hoạch, không phải giới hạn ghi file do hệ điều hành cưỡng chế.
- Worktree tách file và nhánh, không tự tách cơ sở dữ liệu, cổng mạng hoặc cache công cụ. Cần cấu hình lệnh chuẩn bị/chạy phù hợp, nhất là với dự án Unity lớn.
- PR, push và tình huống xung đột phụ thuộc Git/`gh`, quyền tài khoản và trạng thái repository. Diff văn bản lớn bị giới hạn hiển thị; file nhị phân hiển thị thông tin thay đổi.
- Chưa có đồng bộ bảng công việc nhiều người hoặc dịch vụ cloud. Điều khiển từ điện thoại dùng kết nối remote đã có của SuperCha.

Kiểm tra workflow: `npm test`, `npm run desktop:workflow`. Kiểm tra với CLI thật (tốn quota, dùng repository tạm riêng): `node test/e2e-workflow.cjs codex` hoặc `claude`, có thể thêm model ở tham số cuối.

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
