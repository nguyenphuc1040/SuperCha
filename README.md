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

## Pipeline dịch vụ và MCP dùng chung

Mở **Cài đặt → Pipeline & MCP**. Điền thư mục dự án, chọn mẫu, sửa các trường trực tiếp trên giao diện và lưu. Có thể thêm bước build hoặc dùng pipeline tùy chỉnh. Mục JSON nâng cao cho phép cấu hình timeout (tối đa 2 giờ/bước), biến môi trường và ánh xạ secret.

- **Google Play**: secret `google-service-account` chứa toàn bộ JSON service account có quyền ứng dụng. Điền package và AAB đã ký; có thể thêm lệnh build trước bước upload. Chuẩn bị tải AAB lên bản nháp internal, lưu versionCode; phát hành dùng đúng versionCode đó, mặc định production 10%. App và các khai báo bắt buộc phải có sẵn trên Play Console. Bản nháp không phân phối cho tester; muốn test qua Play cần cấu hình thêm bước phát hành internal phù hợp.
- **AdMob**: secret `admob-client-id`, `admob-client-secret`, `admob-refresh-token` là thông tin OAuth đã cấp scope `https://www.googleapis.com/auth/admob.report`. Điền publisher ID và ngày (YYYY-MM-DD hoặc `yesterday`, tính UTC). Mẫu chỉ đọc báo cáo doanh thu, impressions và eCPM; không thay đổi mediation. Việc tạo OAuth client/cấp consent lần đầu thực hiện trên Google, rồi nhập thông tin vào app.
- **Firebase**: cài Firebase CLI; secret `firebase-credentials-path` là đường dẫn JSON service account ngoài repository. Điền project ID, cấu hình firebase.json và thư mục Hosting vào artifacts. Mẫu deploy Hosting; có thể đổi args để deploy Functions/Rules khi cần và thêm các file nguồn tương ứng vào artifacts.
- **App Store Connect**: cài Fastlane trên môi trường Apple phù hợp. Secret `appstore-api-key-path` là đường dẫn JSON API key theo định dạng Fastlane. Điền IPA, bundle ID, version và build number khớp IPA. Chuẩn bị upload TestFlight; phát hành gửi bản đã chọn để Apple xét duyệt. Máy Windows này không thay thế môi trường build/ký iOS; có thể cấu hình lệnh gọi CI/macOS của bạn.

Secret được lưu bằng Electron safeStorage trong userData, không gửi qua MCP và không lưu trong repository. CLI nhận secret qua môi trường. `@env:TEN_BIEN` trong một tham số được thay bằng giá trị biến môi trường khi chạy, không dùng shell. Lệnh pipeline do người cấu hình chịu trách nhiệm; prepare chạy khi agent yêu cầu nên chỉ đặt các thao tác được phép chạy trước khi duyệt ở đó. Không đặt token trực tiếp trong args/env thông thường. Các file credentials bên ngoài vẫn cần bảo vệ ở cấp hệ điều hành.

Sau khi prepare thành công, xem nhật ký và các hash file rồi bấm **Đã kiểm tra — duyệt bản này**. AI có thể gọi `pipeline_publish` với `dry_run:false` sau khi bạn yêu cầu publish. Mặc định là preview. Sửa cấu hình/artifact sẽ chặn phát hành; sửa secret hủy các phê duyệt. Khai báo đầy đủ mọi file/thư mục sẽ phát hành trong artifacts. Pipeline không tự thử lại thao tác có thể đã tác động đến dịch vụ nếu bị lỗi/ngắt. `submitted` chỉ xác nhận lệnh kết thúc thành công, không xác nhận đã qua xét duyệt hay lên store.

**AI bên ngoài:** lấy cấu hình JSON cho Claude Desktop/client MCP stdio hoặc TOML cho Codex trong cùng màn hình. Service chỉ nghe localhost, yêu cầu token; proxy stdio đọc thông tin kết nối trong userData khi mỗi lần gọi nên tiếp tục dùng được sau khi mở lại SuperCha. Chỉ kết nối client tin cậy trên cùng tài khoản máy; client có quyền đọc file kết nối có thể dùng pipeline. Đổi token không thu hồi quyền đọc file của một client. AI trong app tự nhận MCP `supercha_pipelines`, có thể cần chat mới với CLI đang giữ phiên cũ. MCP không cung cấp công cụ sửa cấu hình, đọc secret hoặc tự duyệt.

Kiểm tra: `npm test`, `npm run desktop:pipelines`. Kiểm tra tích hợp thật cần credentials và công cụ tương ứng; các bài test không upload hay phát hành thật.

### Cấu hình theo từng project

Trong project đang mở, bấm **Dịch vụ & phát hành** để vào thẳng cấu hình của project đó. Màn hình **Pipeline & MCP** cũng có bộ chọn dự án. Mẫu pipeline tự có ID riêng cho từng project; cùng tên secret ở hai project có thể lưu hai giá trị khác nhau. Danh sách pipeline, lịch sử và phê duyệt được tách theo project. Thay secret của một project chỉ hủy phê duyệt của project đó.

MCP trong app được chọn theo project của chat. Cấu hình JSON/TOML xuất trong màn hình có tham số `--project`, nên client bên ngoài chỉ liệt kê và thực thi pipeline của project được chọn. Đây là phạm vi thao tác của client tin cậy, không phải cách ly quyền hệ điều hành giữa các AI chạy cùng tài khoản máy. Cấu hình cũ giữ trong mục **Cấu hình cũ chưa gán dự án**, không tự chia sẻ secret cũ sang project khác.

### Popup cấu hình và AI đề xuất

Nút bánh răng trên từng dòng project mở popup **Dịch vụ & phát hành** riêng, không nằm trong Cài đặt chung. Popup tách bốn mục: Cấu hình dịch vụ, Thông tin bảo mật, Lịch sử & duyệt, Kết nối AI bên ngoài.

Chọn CLI rồi bấm **Phân tích dự án bằng AI**. SuperCha dùng CLI đã cài/bật, yêu cầu kiểm tra manifest và cấu hình không nhạy cảm, trả đề xuất kèm căn cứ và thông tin còn thiếu. Lượt này không cấp MCP pipeline tích hợp, không tự lưu hoặc chạy đề xuất. Các công cụ đọc file/shell vẫn tuân theo cơ chế quyền của CLI; đây không phải môi trường cách ly hệ điều hành. Không đưa giá trị secret vào prompt. Tác vụ phân tích dùng quota của tài khoản CLI đã đăng nhập. Có thể dừng trong popup; kết quả chỉ giữ trong phiên ứng dụng hiện tại.

Chọn **Xem và chỉnh đề xuất**, kiểm tra các bước, bổ sung thông tin còn thiếu rồi **Lưu pipeline**. Phát hành vẫn cần chuẩn bị và duyệt riêng. Kiểm tra tự động dùng phản hồi AI giả lập để xác minh xử lý JSON, gắn đúng project và hủy tác vụ; không đánh giá độ chính xác của đề xuất từ model thật.

### Form đăng nhập riêng cho từng nền tảng

Trong popup project → **Thông tin bảo mật**:

- **Google Play:** nhập package name, import JSON service account hoặc OAuth client loại Desktop. Với OAuth, bấm **Đăng nhập Google** và cấp quyền trong trình duyệt hệ thống. Kiểm tra kết nối tạo edit tạm, đọc tracks và xóa edit, không commit.
- **AdMob:** nhập publisher ID, import OAuth Desktop client JSON rồi đăng nhập Google. Chỉ xin scope `admob.report`. Kiểm tra đọc danh sách tài khoản AdMob.
- **Firebase:** nhập Firebase project ID, import service account hoặc OAuth Desktop client JSON. OAuth xin `cloud-platform`; IAM vẫn quyết định quyền truy cập. Kiểm tra đọc Firebase project, không deploy và chưa xác minh toàn bộ quyền ghi.
- **App Store Connect:** nhập bundle ID, Key ID, Issuer ID của team API key rồi import `.p8`. Kiểm tra ký JWT ES256 và đọc ứng dụng trên App Store Connect, không gửi xét duyệt.

Cần tạo OAuth Desktop client/bật API/cấp quyền service account ở phía nhà cung cấp trước; SuperCha không có OAuth client chung được đăng ký sẵn. Không nhập mật khẩu Google/Apple vào app. OAuth dùng loopback localhost, state ngẫu nhiên, PKCE S256, hết hạn sau 5 phút; refresh token được lưu mã hóa. Browser login thật cần tài khoản của bạn; unit tests dùng token server giả lập.

Nội dung key được nhập ở tiến trình chính qua hộp chọn file, lưu mã hóa trong `projectSecrets` của userData/pipelines/pipelines.json. Giao diện chỉ nhận metadata/trạng thái; không nhận private key hoặc refresh token. Không cung cấp các thao tác quản lý auth qua MCP/remote. Không commit file key gốc; file gốc vẫn tồn tại sau import.

Pipeline tự lấy credentials theo project và service. Google dùng access token trong môi trường tiến trình; Firebase/Fastlane nhận file credentials tạm trong userData/pipelines/runtime-credentials, được xóa khi kết thúc tác vụ kể cả lỗi/hủy. File tạm có nội dung giải mã trong khi công cụ cần dùng; thư mục này được dọn khi khởi động lại sau sự cố. Mã hóa lưu trữ không cách ly khỏi chương trình chạy cùng tài khoản hệ điều hành. Đổi key/thông tin đích hủy phê duyệt của project. **Ngắt kết nối** xóa bản lưu tại app; thu hồi OAuth/API key phía nhà cung cấp phải thực hiện trên Google/Apple. Các secret tùy chỉnh cũ độc lập vẫn nằm trong phần nâng cao, cần xóa riêng nếu không dùng.

Trạng thái **Đã lưu** khác **Kết nối đã kiểm tra**. Kiểm tra chỉ xác nhận thao tác đọc nêu trên, không bảo đảm quyền publish/deploy. Các mẫu mới dùng target ở form auth; pipeline tùy chỉnh/đã lưu có thể còn tham số Firebase project hoặc Apple bundle ID riêng cần kiểm tra cho khớp.

### Google OAuth client chung cho SuperCha

Vào **Cài đặt → Đăng nhập Google**, hoặc mục **Google dùng chung** đầu màn hình kết nối project. Import OAuth Desktop client JSON một lần cho ứng dụng; không cần import lại ở từng project. Phải đăng ký client thật trong Google Cloud trước, SuperCha không có client được Google cấp sẵn. Hướng dẫn ngay trong app giúp tạo và bật API/scopes cho các dịch vụ cần dùng.

Client chung được mã hóa trong kho bí mật toàn ứng dụng; token được mã hóa riêng theo project và dịch vụ. Project chỉ lưu tham chiếu client chung cùng refresh token, không sao chép client secret. Khi bấm Đăng nhập Google, trình duyệt yêu cầu chọn tài khoản và cấp quyền đúng dịch vụ. Form vẫn cần mã app/project đích để kiểm tra và chạy pipeline.

Thay hoặc xóa client chung xóa các phiên dùng chung trong app và hủy phê duyệt liên quan; cần đăng nhập lại. Client OAuth riêng và Service Account đang cấu hình cho project vẫn được giữ. Ngắt kết nối một dịch vụ/project không xóa cấu hình chung hoặc token ở project khác. Các thao tác xóa tại app không thu hồi token phía Google.

### Báo cáo DAU, MAU và doanh thu qua MCP

Trong **⚙ project → Báo cáo & chỉ số**, lưu GA4 Property ID, GA4 app Stream ID, AdMob App ID (`ca-app-pub-…~…`), múi giờ IANA và tiền tệ. Đây là cấu hình riêng từng project. Property/Stream ID là số, không phải Measurement ID `G-…` hoặc Firebase App ID. GA4 app stream được đối chiếu với package/bundle của project nếu đã cấu hình.

GA4 dùng kết nối riêng scope `analytics.readonly`: bật Google Analytics Data API và Google Analytics Admin API trong Cloud project chứa OAuth client, rồi đăng nhập Google trong tab báo cáo. Tài khoản (hoặc email Service Account nếu import key) cần Viewer trên GA4 property và không bị hạn chế xem revenue. Google Play/Firebase đã đăng nhập không đồng nghĩa có quyền GA4. AdMob dùng kết nối AdMob ở **Thông tin bảo mật**, với Publisher ID và App ID thuộc cùng publisher.

Hai công cụ MCP chỉ đọc:

- `project_get_context`: trả project hiện hành, package/bundle, cấu hình báo cáo, nguồn đã kết nối và thông tin còn thiếu; không trả credentials. Client gắn với project không cần truyền projectId. Client không gắn project có thể lấy danh sách project rồi chỉ định projectId rõ ràng.
- `analytics_get_report`: mặc định 7 ngày đã hoàn tất kết thúc hôm qua theo múi giờ cấu hình. Có thể truyền startDate/endDate (YYYY-MM-DD), tối đa 31 ngày. Trả DAU từng ngày từ GA4 activeUsers; activeUsers duy nhất trong kỳ; MAU rolling 28 ngày kết thúc ở endDate; GA4 purchaseRevenue, totalAdRevenue và totalRevenue; AdMob estimated earnings, impressions, eCPM theo ngày. Đây không phải báo cáo thanh toán ròng từ Google Play.

Agent trong app được gắn projectId của chat, cả khi hai project dùng chung thư mục; MCP cho client bên ngoài giữ phạm vi qua `--project`. Agent được hướng dẫn gọi công cụ khám phá trước, không tự đọc key hoặc đoán nguồn dữ liệu. Có thể nhắn: “Đọc DAU, MAU và revenue 7 ngày vừa rồi của game này”. Sau khi cập nhật công cụ, CLI giữ phiên MCP cũ có thể cần chat mới hoặc reconnect.

Không cộng DAU thành MAU, không cộng GA4 totalRevenue/totalAdRevenue với AdMob vì có thể trùng. MAU ở đây là rolling 28 ngày, không phải tháng lịch. Mỗi nguồn ghi rõ timezone/currency; AdMob dùng timezone tài khoản và cảnh báo nếu khác. Nguồn lỗi hoặc chưa cấu hình được trả riêng, không biến thành số 0. GA4 không có dòng, dữ liệu bị giới hạn quyền, thresholding/sampling và báo cáo bị cắt được phân biệt/cảnh báo. GA4 revenue phụ thuộc tracking và có thể khác số liệu tài chính của store. Dữ liệu có độ trễ dù đã bỏ ngày hiện tại.

Có nút **Đọc báo cáo** để kiểm tra trực tiếp trong popup. Unit/MCP tests dùng dữ liệu dịch vụ giả lập; báo cáo thực cần Property/Stream/App IDs và cấp quyền của tài khoản bạn.

### Kiểm tra Codex nhận công cụ MCP

Các MCP tích hợp ưu tiên dùng Node trên PATH thay cho Electron-as-Node, vì trên Windows đã tái hiện được việc Codex bắt tay với Electron helper bị timeout dù chạy trực tiếp helper vẫn thành công. Cần Node được cài và có trong PATH để dùng đường chạy này. Cấu hình MCP xuất mới dùng cùng Node executable được phát hiện lúc mở SuperCha.

Codex được cấu hình `required=true` cho server tích hợp: nếu khởi động MCP lỗi, lượt chạy báo lỗi thay vì để model trả lời khi thiếu công cụ. Công cụ không bị ẩn khỏi các bề mặt trực tiếp/deferred/code-mode qua cấu hình của server tích hợp. Phiên CLI được làm mới khi cấu hình/toolset thay đổi, giữ lịch sử chat qua handoff.

Chạy `npm run test:codex-mcp` để kiểm tra bằng Codex app-server thật: khởi tạo thread tạm, nạp MCP và kiểm tra danh sách công cụ. Không gọi model, không đọc dữ liệu tài khoản dịch vụ hoặc báo cáo game. Test này tách khỏi unit tests vì cần Codex CLI đã cài. Kiểm tra thành công phải có `project_get_context`, `analytics_get_report`, `update_plan` trong danh sách do Codex trả về.

### API setup qua MCP và duyệt theo project

Trong popup **⚙ project → Duyệt thiết lập**, xem nội dung trước/sau, request chính xác, target và lịch sử. Agent gọi `setup_get_capabilities` trước để biết giới hạn, đọc hiện trạng rồi tạo preview. Bạn bấm **Tôi duyệt đúng thay đổi này**; sau đó agent có thể gọi `setup_apply_change` với `changeId` và `dry_run:false`, hoặc bạn bấm áp dụng trong popup. Không có API MCP cấp phê duyệt. `dry_run` mặc định true. Đổi target/credentials/nội dung hoặc dữ liệu nguồn sẽ chặn preview cũ. Remote Config dùng ETag/If-Match; các dịch vụ khác đọc lại snapshot trước khi ghi, không có bảo đảm chống thay đổi đồng thời ở phía provider như ETag.

Các công cụ hiện có:

- `store_get_listing`, `store_preview_update`: văn bản listing Google Play và localization của phiên bản App Store Connect. Chưa upload screenshot/ảnh hoặc tạo app mới trên store. Commit Google Play vẫn có thể cần xét duyệt/managed publishing.
- `iap_list_products`, `iap_convert_region_prices`, `iap_preview_upsert`: Google Play one-time products và subscriptions, regional pricing trong resource và updateMask/regionsVersion rõ ràng. Apple hiện hỗ trợ tạo/sửa metadata IAP không phải subscription; chưa có pricing, localization hoặc submission xét duyệt Apple. `iap_preview_activation` kích hoạt purchase option/base plan Google qua một preview/phê duyệt riêng.
- `remote_config_get`, `remote_config_preview`: đọc, validate_only rồi publish Firebase client Remote Config template. Bật Remote Config API và cấp quyền IAM tương ứng cho kết nối Firebase; đăng nhập thành công không bảo đảm có quyền ghi. Không đặt secret trong Remote Config.
- `abtest_preview`: kế hoạch native Firebase A/B Testing để xem/duyệt. Chưa tích hợp API tạo experiment; trạng thái cuối là `manual_required`, cần tạo trên Firebase Console, không báo đã chạy A/B test.
- `admob_list_ad_units`, `admob_preview_create_ad_unit`: danh sách/tạo ad unit cho đúng AdMob App ID của project. Cấp kết nối quản lý riêng trong tab duyệt với scope `admob.monetization`; API ghi v1beta còn yêu cầu Google cấp limited access. Quyền báo cáo AdMob không thay thế quyền quản lý. Chưa cấu hình mediation.
- `setup_list_changes`, `setup_get_change`, `setup_apply_change`: xem lịch sử, đọc preview và áp dụng bản đã được duyệt. Sau lỗi kết nối có khả năng đã ghi, trạng thái `uncertain` chặn thử lại tự động; phải kiểm tra provider trước khi tạo preview mới.

Preview và audit lưu riêng theo project trong userData/pipelines/pipelines.json, cùng kho cấu hình hiện có. Credentials vẫn mã hóa bằng safeStorage và không trả qua MCP. Nội dung metadata/template trong preview là dữ liệu cấu hình thông thường, không mã hóa như credentials. MCP không phải lớp cách ly với agent có toàn quyền đọc/ghi file cùng tài khoản hệ điều hành.

Ví dụ yêu cầu agent: “Đọc store listing tiếng Việt hiện tại và tạo preview sửa mô tả, chờ tôi duyệt”; “Đọc Remote Config rồi tạo preview thêm tham số welcome_bonus, giữ các tham số khác”; “Tạo preview rewarded ad unit cho game của project này”. Nếu client giữ toolset cũ, reconnect MCP hoặc bắt đầu chat mới.

Tài liệu provider: [Google Play catalog](https://developer.android.com/google/play/billing/manage-catalog), [Apple IAP](https://developer.apple.com/documentation/appstoreconnectapi/managing-in-app-purchases), [Remote Config REST](https://firebase.google.com/docs/remote-config/automate-rc), [AdMob create ad unit](https://developers.google.com/admob/api/reference/rest/v1beta/accounts.adUnits/create).

Kiểm tra gồm unit tests preview/phê duyệt/chống ghi trùng/stale snapshot, UI duyệt trong Electron và discovery bằng Codex app-server thật. Các bài test provider dùng phản hồi giả lập; chưa xác minh ghi thật bằng tài khoản production.
