# 议见・给 Trae 的开发指令（游戏化服务大厅・分批）

配套设计文档：`docs/设计_游戏化服务大厅_全网页全流程无界_20261223.md`

## 使用说明



1. **一次只发一个批次**：先发【批次一】，验收通过再发【批次二】，最后发【批次三】。不要把三批一次性丢给 Trae。

2. 每次发送前，确认 Trae 打开的是仓库 `F:\Desktop\ai test\议见`，并先读设计文档与 `docs/统计口径.md`。

3. 当前基线：`31ceb7c225d8025fb334496adeeae1a031a131e4`，`npm run test:stage` 为 519 项通过、0 失败。工作区里的 `docs/设计_*.md` 是未提交文档，不要回滚或删除。

4. 本阶段统一禁止：`git push`、部署、新增数据库迁移、执行 SQL、删除旧测试、引入新依赖。

5. 每批完成后，让 Trae 停止，先报告改动文件、测试数字、浏览器验收结果；你确认后再让它提交本地 commit。



***

## 批次一：大厅与全局服务窗（先复制这一段给 Trae）



```
你正在开发“议见”（Next.js 15 + Supabase，仓库根目录 F:\Desktop\ai test\议见）。先阅读：
- docs/设计_游戏化服务大厅_全网页全流程无界_20261223.md（本次产品骨架，必须以此为准）
- docs/统计口径.md
- src/app/layout.tsx、src/app/page.tsx、src/components/global-guide.tsx、src/app/login/page.tsx、src/components/app-nav.tsx、src/lib/agent-router.ts、src/lib/agent-entry-client.ts、src/middleware.ts、src/lib/auth-routes.ts、src/lib/use-hold-to-talk.ts、src/lib/use-speech.ts

当前基线：commit 31ceb7c225d8025fb334496adeeae1a031a131e4；npm run test:stage 为 519 项通过、0 失败。工作区有未提交的设计文档，保留不动。

本次只做【批次一：游戏化服务大厅 + 全局服务窗骨架】。不要做批次二的登录交接/委托单持久化，不要改数据库，不要新增依赖，不要改 /api/agent/entry 的鉴权，不要 push、部署或提交 git。

必须完成：

1. 首页改为“议见社区服务大厅”
- 修改 src/app/page.tsx：不再 redirect("/messages")，改为渲染新的客户端组件 src/components/service/service-lobby.tsx。
- 视觉延续现有暖纸/橙色系（#fffbf5、orange 色阶），用现有 XiaoyiFace 或纯 CSS/emoji 头像，不引入外部图片和新依赖。
- 顶部用现有 AppNav（或简洁品牌头），首屏是议管家迎宾：“欢迎来到议见。你今天想办哪件事？不用想流程，我带你走。”一次只问一个问题，不堆功能菜单。
- 大厅主操作（按钮或大卡片）：
  · “我住在本小区” → 去 /login?redirectTo=%2Fmessages
  · “先看看小区在议什么” → 拉取 /api/public/issues，最多展示 6 条公开议题卡片，链接到 /issue/[id]/room；失败时给“去登录看看”入口
  · “先体验一下” → /demo
  · 大厅内可直接对议管家说/按住说话，先走本地规则接待（见第 3 点）
- 增加“今天值班的服务员”角色展示区：议管家、小议、议小伴、知识判例、合规证据、履约执行、管理主任。每张卡显示岗位名、一句服务范围，点击展开一句职责与“找他”提示；未登录点击非议管家角色时说明“登录后由小议接待”，不要假装已能对话。
- 已登录用户仍可看大厅，但首屏显示“进入我的社区”按钮去 /messages，不自动重定向。

2. 服务员岗位表（新文件 src/lib/agent-persona.ts）
- 不要修改 src/lib/agent-router.ts 里的 AgentId 六元联合类型，避免破坏现有 519 项测试和大量调用点。
- 前台定义 WaiterId = "concierge" | AgentId；导出 WAITER_PROFILES、WAITER_ORDER、getWaiterProfile、greetingForScene 等纯函数。
- concierge（议管家）单独定义：门迎/领位，服务第一次来访、不知道从哪开始、想找小区/看议题/体验演示的人，不替用户表态、不创建议题。
- 其余六个服务员复用 AGENT_PROFILES 的 name/title/mission/capabilities/forbidden，只补前台站位、口吻、开场白、场景标签，避免两套角色定义打架。

3. 访客接待规则（新文件 src/lib/guest-reception.ts，纯函数，可单测）
- 不调用任何受保护 API，不调用 /api/agent/entry（该接口未登录会 401）。
- 输入一句话（文字或语音转写）后，用规则返回：intent（反映问题/找小区/看公开议题/体验演示/登录/不知道怎么开始/其他）、reply、quickReplies、nextAction（internal 链接或事件，只能指向 /login、/demo、/issue/[id]/room、公开议题列表等公开路径）。
- 议管家每次只回 1—2 句，先接住情绪，再给一个下一步；不承诺“我替你发议题/替你投票”，需要登录的动作明确说“这一步需要先登记/登录，我带你过去”。
- 从大厅“按住说话”复用 src/lib/use-hold-to-talk.ts，识别结果走同一规则；不支持语音识别时显示既有降级提示并用文字输入，不阻塞按钮流程。
- 语音播报可复用 src/lib/use-speech.ts，但默认不自动播报；只在回复旁提供“听一下”或沿用现有偏好，不强制开声音。

4. 全局服务窗（新目录 src/components/service/）
- 新增 src/components/service/agent-service-layer.tsx（客户端 Provider + 服务窗容器）并挂到 src/app/layout.tsx（保留 PrivacyConsent、GlobalToast、MobileTabBar 现有顺序，不删除它们）。
- 同一视口只允许一个悬浮智能体入口（现有 global-guide.tsx 顶部注释的原则）。新服务窗上线后必须与 GlobalGuide 去重：最简单做法是让 GlobalGuide 在服务层启用时不渲染，或把它的规则问答收进服务窗；禁止两个悬浮头像/按钮同时出现。
- 服务窗收起态：当前服务员头像 + 一句上下文提示 + 展开按钮；展开态：服务员名、当前页面一句话、简短对话/快捷按钮、收起按钮。移动端放底部抽屉或避开底部输入区和 MobileTabBar，不遮主要操作。
- 未登录：服务员为议管家，内容与大厅接待规则一致，只走公开接口与公开链接。
- 已登录：服务员为小议；展开后输入文字可调用现有 callAgentEntry（surface: "resident", source: "companion"），显示 reply 和返回的快捷入口/卡片标题；接口失败、403 NEEDS_COMMUNITY、超时均回退为本地提示（如“先去选择小区”），不让页面报错。不要在本批次实现完整 14 类卡片执行逻辑。
- 页面场景识别：根据 pathname 显示对应句子与服务员（/ 大厅、/messages 议事厅、/issues 公开议题、/kb 资料室、/me 我的、/console 值班室、/demo 沙盘、/issue/* 议事桌）。/console 页的服务窗不得暴露给普通居民，也不改变现有治理台权限。
- 服务窗状态刷新/切换路由后保持；不要遮挡 /messages 底部输入框、议题页操作栏、/login 表单按钮。

5. 登录去向与导航小修
- src/app/login/page.tsx：尊重 redirectTo；无 redirectTo 时登录成功默认去 /messages（可在页面内 safeRedirectPath(target, "/messages")，不要改 src/lib/auth-routes.ts 的通用默认值，避免改动既有测试预期）。
- src/components/app-nav.tsx：未登录时导航至少保留“服务大厅（/）”和“登录 / 注册”，不要所有入口都强制跳登录页；已登录导航保持“消息 / 我的”与治理台入口不变。
- src/middleware.ts 的保护范围（/messages、/me、/console）保持不变；/ 和 /login 保持公开。

6. 测试与验收
- 新增 tests/guest-reception.test.ts（意图识别、回复不越权、nextAction 仅公开路径、空输入/超长输入）与 tests/agent-persona.test.ts（7 个岗位齐全、concierge 独立、六个现有角色与 AGENT_PROFILES 一致）。
- 把新测试加入 package.json 的 test:stage；不要删除或弱化原测试。
- 运行并报告：npx tsc --noEmit；npm run build；npm run test:stage（原 519 + 新增，必须 0 失败）。
- 本地浏览器自检：未登录访问 / 看到大厅不是登录页；/login 可正常登录并去 /messages；/、/login、/issues、/messages、/demo 同一视口只出现一个智能体悬浮入口；/messages 输入框不被遮挡；未登录不能访问 /messages、/me、/console。
- 完成后停止，不要 git push、不要部署、不要执行 SQL；报告改动文件、新增测试数、测试结果和未做的后续批次。
```



***

## 批次一返工（在批次二之前先发这一段）



```
继续在 F:\Desktop\ai test\议见 修正批次一，不进入批次二，不改数据库、不加依赖，不 push、不部署、不提交 git；保持现有 541 项测试通过。

请先读你刚改的 src/components/service/service-lobby.tsx、agent-service-layer.tsx、src/app/login/page.tsx、src/lib/agent-persona.ts、src/components/mobile-tab-bar.tsx。

必须修以下 5 项：

1. 角色名称统一
- src/app/login/page.tsx 里“小议 · 前台管家（未登录也能先聊）”改为“议管家 · 登记处（先接待，再登记）”；页内“小议：xxx”提示、“小议正在翻小区名录…”等可见文案统一改为“议管家…”。“小议不替你做决定”等页脚品牌句可保留，但不要把登记面板叫“小议 · 前台管家”。保留所有 data-testid 和现有登录、小区申请流程。
- src/components/service/service-lobby.tsx 提交按钮“说给小议”改为“说给议管家”。

2. 首页和登录页不要出现两个议管家
- 现在 `/` 的大厅主区和右下角全局服务窗同时存在，而且是两套互不共享的对话记录（大厅里说过的话，点开右下角就没了），违反“一次接待、连续服务”。
- 批次一采用最简单方案：`shouldShowServiceDock("/")` 与 `shouldShowServiceDock("/login")` 返回 false（这两页本身已有议管家接待/登记面板），其余页面保留服务窗；同步修改 tests/agent-persona.test.ts 对应断言。
- 如果不想隐藏，则必须让大厅与服务窗共享同一份对话状态，不能两套记录；但本批优先用隐藏方案，别再引入新 store。

3. 已登录后服务员要跟场景走
- agent-service-layer.tsx 现在写死 `const waiterId = !loggedIn ? "concierge" : scene === "console" ? "director" : "xiaoyi"`，导致 `/kb`、`/me` 登录后也显示小议，测试里的 waiterForScene 实际没被用上。
- 改为：未登录固定 concierge；已登录时 `scene === "other" || scene === "login" ? "xiaoyi" : waiterForScene(scene)`。这样 `/kb` 显示知识判例、`/me` 显示议小伴、`/messages`/`/issues`/`/issue/*`/`/demo` 显示小议；`/console` 继续不挂（已有主任台助手）。
- 如果 callAgentEntry 返回的 res.agent 与当前 waiter 不同，回复里可标注实际服务员名，但不要改 AgentId 六元联合类型。

4. 修大厅对话 key 重复
- service-lobby.tsx 用 `id: g-${prev.length}` + `slice(-8)`，发到第 5 轮后会出现重复 key。改用 useRef 自增或 crypto.randomUUID()，保证每条消息 key 唯一。

5. 移动端底部 Tab 加“大厅”
- src/components/mobile-tab-bar.tsx 未登录时第一项改为“大厅”指向 `/`（已登录仍为“消息”去 `/messages`），确保手机首页有大厅入口；不改变已登录后的“消息 / 我的”行为。

验收：
- 未登录 `/` 只有大厅主区一个议管家入口，没有右下角重复服务窗；对话记录连续；
- `/login` 不再出现“小议 · 前台管家”，只剩一个“议管家”登记面板；
- 已登录 `/kb` 服务窗显示“知识判例”、`/me` 显示“议小伴”、`/messages` 显示“小议”（用真实登录或可读取会话的方式验证）；
- 手机 390×844 首页无横向滚动，底部出现“大厅”Tab；
- 跑 npx tsc --noEmit、npm run build、npm run test:stage，报告真实数字与改动文件。

注意：`/issue/*` 的服务窗统一先不在本返工做，放到批次二第一件事处理（把议题页现有小议入口接入同一个服务窗或明确复用，不能一直没有服务入口）。
```



***

## 批次二：一张委托单 + 登录不断线（批次一验收后再发）



```
继续开发“议见”（仓库根目录 F:\Desktop\ai test\议见）。先读：
- docs/设计_游戏化服务大厅_全网页全流程无界_20261223.md 的“委托单”“全网页全流程无界”两节
- 上一批新增的 src/components/service/*、src/lib/agent-persona.ts、src/lib/guest-reception.ts
- src/components/messages/today-butler.tsx（或消息页对应引导组件）、src/lib/agent-handoff.ts、src/app/issue/[id]/room 相关组件

本次只做【批次二：一张委托单与登录不断线】。不改数据库，不新增迁移；不 push、不部署、不提交 git。

必须完成：

0. 先补 `/issue/*` 服务入口（解决“全网页”缺口）
- 目前 shouldShowServiceDock 对 /issue/* 返回 false，议题页只有旧的议小伴抽屉/小议入口，没有统一服务窗。
- 把议题页已有的“小议 / 议小伴”入口接入同一服务窗，或服务窗在 /issue/* 显示且同时隐藏旧悬浮入口，保证同屏只有一个智能体入口；服务窗应能读到当前 issue_id，显示“议事桌”上下文与当前委托。若现有抽屉改造过大，至少让服务窗打开后能直达现有议小伴抽屉并带上当前议题，不要另造第三套对话。
- 顺手修 AgentServiceLayer.sendMember 的依赖数组（补 waiterId），本地失败提示改用当前服务员名称，不固定写“小议”。

1. 委托单模型（纯函数，src/lib/service-case.ts）
- 定义 GuestCase：case_id（本地生成，如 guest-<uuid>）、title（用户一句话事项，做 40 字截断）、intent、step、summary、last_waiter、created_at、updated_at；不含敏感信息、不写入社区业务表。
- localStorage key 用 yijian.guest.case.v1，处理 JSON 解析失败、过期（如 24 小时）、写入异常。
- 导出 createGuestCase / readGuestCase / updateGuestCase / clearGuestCase / toResumePayload。
- 议管家在接待中把用户说的事写入委托单，并在大厅/服务窗显示“当前委托：…… · 下一步……”。

2. 登录交接小议
- 用户从访客流程点“登记/登录”前，将委托摘要保存到 session/local 的一次性交接 key（如 yijian.resume.case.v1）；登录页成功跳转 /messages 时保留该交接。
- /messages 页面加载后，若存在交接单，由小议在对话区顶部或 TodayButler 位置先显示接手卡：“议管家记下你在关注【……】，我接手了。” 提供“接着办”和“先不用”两个按钮；“先不用”清除交接；“接着办”触发现有下一步（打开议题/引导发起/去公开议题），不重复要求用户描述。
- 接手卡只用现有议题/消息链路，不创建新表、不伪造议题；访客阶段不允许创建议题/表态/委托。
- 交接完成后清理一次性 key，避免每次刷新重复弹。

3. 交接票与页面动作
- 新增 src/components/service/case-ticket.tsx、handoff-ticket.tsx：委托单卡片显示事项、当前服务员、下一步、服务员接力轨迹；交接票用于展示“议管家 → 小议”以及已有 GET /api/issues/[id]/handoffs 的交接记录（只读展示，不修改服务端数据）。
- 定义 src/lib/ui-actions.ts：支持 navigate、open_url、scroll_to（data-agent-target）、highlight（data-agent-target）、prefill（仅客户端输入框），全部是白名单动作，禁止任意脚本/eval。
- 服务窗/委托单的下一步按钮走这些动作；例如高亮“发起议题”按钮、滚动到公开议题列表、预填大厅输入框。

4. 测试与验收
- 新增 tests/service-case.test.ts（创建/读取/过期/损坏 JSON/清除/交接摘要）与 tests/ui-actions.test.ts（白名单校验、非法动作拒绝）。
- 加入 test:stage；不改旧测试。运行 npx tsc --noEmit、npm run build、npm run test:stage，0 失败。
- 浏览器验收并截图：未登录在 / 对议管家说“我想反映 3 号楼电梯费分摊”→ 出现委托单 → 去登录 → 回到 /messages 出现小议接手卡 → 点“接着办”进入对应步骤；刷新后面板不重复弹旧交接；未登录不能创建议题/表态。
- 完成后停止并报告，不要 push、部署或提交。
```



***

## 批次二返工（在批次三之前先发这一段）

```text
继续在 F:\Desktop\ai test\议见 修正批次二的两个断点，不进入批次三；不改数据库、不加依赖，不 push、不部署、不提交 git；保持 565 项测试通过。

必须修：

1. “去登记 / 登录”自然路径不能丢交接单
- 现在只有点 CaseTicket 的“去登记，继续这件事”按钮才走 goRegister() 落 yijian.resume.case.v1；但议管家回复里的“去登记 / 登录 →”是普通 <Link href="/login?redirectTo=%2Fmessages">，点它不会保存 resume；页面顶部“登录 / 注册”、“我住在本小区”大卡片、未登录导航同样不保存。用户走最自然的路径登录后看不到小议接手卡，等于交接断了。
- 修法：在 service-lobby.tsx 里统一封装点击登录出口的处理（例如 handleLoginNav()）：只要本地有 caseInfo（先读状态，读不到就 readGuestCase()），先 saveResumeCase(caseInfo) 再跳转。把所有会去 /login 的入口都接上：议管家回复 nextAction 的 Link、CaseTicket 的按钮、“我住在本小区”卡片、空态“去登录看看”。另外当接待产生的是“需要登记才能办”的意图（report_issue / find_community / login）时，在 send() 创建/更新委托单后立即 saveResumeCase，确保用户改走顶部登录或底部 Tab 登录也丢不了。
- 验证：访客说“我想反映 3 号楼电梯费分摊”后，不点 CaseTicket 按钮，改点回复里的“去登记 / 登录 →”去登录页，localStorage 必须有 yijian.resume.case.v1；再试点“我住在本小区”大卡片、未登录顶部“登录 / 注册”，同样必须保存。登录后 /messages 应出现接手卡。
- 用真实浏览器覆盖这三条入口，不只测 CaseTicket 按钮。

2. /issue/* 服务窗点开后要能对话，不是只打开工具右栏
- 现在 room-client.tsx 监听 yijian:open-room-drawer 只做 setRightOpen(true)，打开的是“我的工具”右栏；用户在议事桌点“小议 · 议事桌”后没法直接说话，还是缺一个服务员。
- 改为打开现有议小伴抽屉：监听里 setCompanionQuote(null)、setCompanionStartMode("advise")、setCompanionOpen(true)（必要时同时关闭 rightOpen，避免两栏叠着），确保带当前 issueId 上下文。不要另造第三套对话。
- 验证：/issue/<id>/room 同屏仍然只有一个悬浮入口（旧小议球计数 0）；点服务窗后出现 companion-drawer，能输入并看到议小伴在该议题上下文中回应；不是只弹出“我的工具”右栏。

3. 顺手修 ui-actions prefill 的 React 兼容
- browserUiActionEnv().prefill 现在直接 node.value = value，然后 dispatch input；受控 React 输入框可能不会更新 state。改成用原生 setter（HTMLInputElement.prototype / HTMLTextAreaElement.prototype 的 value setter）再 dispatch input，并在 tests/ui-actions.test.ts 补一条或留注释说明；本批不需要新增页面动作，只把执行器修可靠。

验收：
- 上述两个断点用真实浏览器走通并报告；
- 现有 565 项测试 + 新增测试全过；npx tsc --noEmit、npm run build、npm run test:stage 通过；
- 不改 /api/agent/entry 鉴权、不改数据库、不 push/部署/提交。
```

### 批次二返工补丁（2026-12-24 已在仓库直接修复，无需再发给 Trae）

```text
批次二返工主体通过，但发现一个小逻辑错误，先打补丁再进批次三：

- 现状：service-lobby.tsx 的 rememberCase() 对任何 caseInfo 都 saveResumeCase；而“先看看公开议题”会生成 intent=view_public_issues 的 caseInfo。用户先说“先看看公开议题”，再点“我住在本小区”或 CaseTicket 按钮时，会把“我想先看看小区在议什么”重新写回 yijian.resume.case.v1；登录后小议接手卡显示这件无关的事，点“接着办”还被带回大厅公开议题区（已登录态下的死循环）。
- 修法：
  1. rememberCase() 只在 current.intent 属于 LOGIN_REQUIRED_INTENTS（report_issue / find_community / login）时才 saveResumeCase；否则 clearResumeCase()，不要保存 view_public_issues / try_demo。
  2. 大厅里 caseInfo.intent 为非登录意图时，不要渲染带“去登记，继续这件事”的 CaseTicket（或改成该意图自己的下一步），避免给用户一个会保存过期委托的登录按钮。
- 验收：访客说“先看看公开议题”→确认 resume 为空→点“我住在本小区”登录→localStorage 中不应出现 view_public_issues 的 resume，/messages 不应弹出“先看看小区在议什么”的接手卡。再回归“我想反映 3 号楼电梯费分摊”路径，接手卡仍正常出现。
- 补一条 service-case 或 service-lobby 相关的纯函数/逻辑测试（如把“该不该落交接”抽成 canHandoff(intent) 并断言 7 类意图结果），保持全量测试通过。
```

---

## 批次三：服务员接力、语音与办结反馈（批次二验收后再发）



```
继续开发“议见”（仓库根目录 F:\Desktop\ai test\议见）。先读：
- docs/设计_游戏化服务大厅_全网页全流程无界_20261223.md 的“服务员不是皮，是岗位”“验收脚本”两节
- src/lib/agent-router.ts、src/lib/agent-entry-types.ts、src/lib/server/agent-entry.ts、src/lib/agent-handoff.ts、src/app/api/agent/entry/route.ts、src/lib/agent-entry-client.ts
- 上一批的 src/components/service/*、src/lib/service-case.ts、src/lib/ui-actions.ts

本次做【批次三：服务员接力与游戏化反馈】。不改数据库、不加迁移；不 push、不部署、不提交 git。

必须完成：

1. 事项到服务员的接力链
- 在不破坏 AgentId 六元类型的前提下，新增前台路由/映射：根据委托事项与意图，决定当前服务员及下一棒（议管家 → 小议；小议 → 知识判例查依据；小议 → 合规证据查红线；小议 → 议小伴私下起草；小议 → 履约执行登记承诺；管理主任在 /console 值班）。
- 扩展统一入口 source 支持 "service"（同步 ENTRY_SOURCES、EntrySource、validateEntryRequest 和测试）；服务窗调用 /api/agent/entry 时带 source: "service"，其余鉴权、社区隔离、管理端校验保持不变。
- 需要换服务员时，响应中返回 handoff 信息（from/to/reason/trigger/summary/next_action）；前台在服务窗显示交接票并让下一位服务员复述上下文。可复用 agent_handoffs（仅当已有 issue_id 且符合现有约束时写入），没有 issue_id 时只在客户端展示交接票，不伪造数据库记录。
- 用户永远只说事，不需要自己选择六个智能体；服务窗标题/头像随当前服务员变化，不再出现“小议/议小伴/总管家”混用。

2. 主动服务与页面动作
- 触发点：停留超过 15 秒未操作、表单报错、空列表、确认卡等待时，当前服务员在服务窗轻声出现一句（可关闭、不自动弹全屏、不自动语音）。
- 服务窗继续使用 ui-actions：高亮、滚动、打开确认卡、预填草稿；任何写入必须停在现有确认卡并由用户点击确认，权限校验保持服务端为准。

3. 语音与办结反馈
- 服务窗输入区接 useHoldToTalk（按住说话）与 useSpeech（听一下/播报开关）；不支持识别的内核显示提示并保留文字输入。
- 委托单完成关键步骤（议题发布、立场确认、履约登记等）后显示“办结章/已完成”的真实结果反馈；不编造未发生的结果，不做积分排行、不做投票奖励。
- 大堂/委托单显示“上次那件事有进展了”的回访提示，数据来自真实议题/履约记录。

4. 测试与验收
- 新增或扩展测试：事项→服务员路由；source="service" 校验；handoff 摘要不丢；主动触发节流；确认卡前置不绕过；语音降级纯函数（如可测）。
- 保持既有全部测试通过；npx tsc --noEmit、npm run build、npm run test:stage 全部 0 失败。
- 真实浏览器验收：按设计文档“验收脚本”走一遍：/ 议管家接待 → 登录后小议接手 → 问维修基金时知识判例交接 → 合规证据红线 → 履约执行 → /me、/console、/demo 服务窗仍能接上；/console 服务窗不暴露给普通居民；未登录不能创建议题/表态/委托。
- 完成后停止并报告，不要 push、部署或提交。
```



***

## 验收时怎么问 Trae

批次一完成后，可以发：



```
请停止开发，不要继续做下一批。先自查并逐项报告：
1. git diff --stat 和改动文件清单；
2. npx tsc --noEmit、npm run build、npm run test:stage 的真实输出与测试数字；
3. 用真实浏览器（不是只看代码）说明：未登录访问 / 看到什么、点了哪些按钮、/login 登录后去了哪里、/、/login、/issues、/messages、/demo 各出现几个悬浮服务入口、/messages 输入框是否被遮挡；
4. 现有 GlobalGuide 是否已去重，是否还有两个悬浮小议同时出现；
5. 哪些是本次真做了，哪些还没做（例如委托单、登录交接、语音播报）。
```