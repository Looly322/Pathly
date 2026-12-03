# 已核验开源来源（2026-12-02）

参考源码独立存储在 `/Users/conths/Documents/ChatGPT/Pathly-References`，未执行上游安装脚本或复制环境密钥。

| 上游及固定提交 | 许可证正文 | 实际阅读源码 | 处理 |
|---|---|---|---|
| https://github.com/Allanhyu/tripweave-agent @ 22a76aee6749ac9930b2244d8fbe76dd04ed9b38 | LICENSE，MIT | backend/app/core/tool.py、agent.py；backend/app/domain/hybrid_planner.py | tool.py 原样复制至 backend/vendor/tripweave/tool.py；Pathly 独立适配器另写，许可保留于 TripWeave-MIT.txt |
| https://github.com/dguywhoknows/trip-planner @ 86e0b880c6f346f1335c61a8a134cb5fc1b2862a | LICENSE，MIT | src/core.js 的 optimizeRoute、scheduleDay、moveStop、outliers、预算计算 | moveStop 适配至 src/vendor/trip-planner/moveStop.js，许可保留于 trip-planner-MIT.txt |
| https://github.com/liketrek/TREK @ a4446f16bed419279182f02a2684d737cdb01b2e | LICENSE，AGPL-3.0 | client/src/components/Planner/useDayPlanDragState.ts | 仅研究拖拽状态取消与组件卸载问题，未移植源码 |
| https://github.com/itskovacs/TRIP @ 856b1edfe81a735fce4b544c2e16a6518cebf164 | license.txt，MIT | src/src/app/services/trip-map.service.ts | 阅读 updateMapVisualization、applyHighlight、cleanupMap、onRowEnter；Angular signals/DI 与 Vue 不兼容，且既有 Pathly 地图已能响应计划变化，未重复引入整套服务 |

## TripWeave 适配边界

原注册器按 Python 注解生成 schema，维护工具白名单并派发函数，但本身不是完整参数校验器，也不是 LLM。

Pathly 的 assistant_tools.py 增加明确的两项业务工具、参数转换、经纬度范围与城市查询长度检查。通过已有服务查询实际目的地与天气，结果带工具名、参数与 modelUsed=false；无伪造回答。HTTP 层拒绝未知工具，不允许任意函数调用，沿用现有请求截止时间。

上游 agent.py 是有限循环的 JSON action 协议，required_tools 只检查调用集合；异常工具调用也可能被记录为已调用。因此不直接把整套代理作为已验证的规划执行器。后续接入模型需要区分成功/失败工具、限制轮数、对计划修改进行预览与确定性校验，不能接受模型自行宣称校验成功。

hybrid_planner.py 的确定性快路径、并行查询、TTL 缓存与 ReAct fallback 有借鉴价值；Pathly 已有天气/搜索缓存与规划器，直接引入会重复服务层与供应商配置。本次仅移植无框架依赖的注册器。

## trip-planner 适配内容

moveStop 保留深复制、删除源项、插入目标项的核心结构；将 days.stops 转为 Pathly days.items；删除默认写入 09:00 的逻辑；新增索引检查。外层 editing.js 调用原 scheduleDay 校验源日、目标日及锁定节点，以原子方式提交或拒绝。原对象不被改写，不隐式删除必去点。

未采用上游 scheduleDay：其营业结束检查仅使用 min(30,duration)，不能保证整个参观时段在开放范围内，弱于 Pathly 当前约束。未重复移植 optimizeRoute：Pathly 已有最近邻、2-opt 和阶段一 constrainedOrdering。

## 尚未覆盖

Compass、OR-Tools 的源码审计及正式接入仍未完成。本轮没有把“读过相关文件”扩大描述为逐行审计整个仓库，也没有宣称已本地运行上游完整应用。

## 阶段三增量：可确认的工具调用闭环

继续基于同一 TripWeave 提交审阅 `backend/app/core/agent.py` 的 `HandwrittenAgent.run`、`AgentOutputParser`，以及 `backend/app/domain/hybrid_planner.py` 的确定性快路径和 ReAct fallback。本轮没有引入上游 Agent 框架、并发规划层或整套供应商服务。

- `backend/app/core/llm.py` → `backend/vendor/tripweave/llm.py`：MIT 客户端实际复用。改为 Pathly 环境加载，移除默认供应商与默认模型，默认超时 25 秒，限制输出 token，隐藏供应商错误正文，不返回 reasoning_content。
- `backend/app/core/types.py` → `backend/vendor/tripweave/types.py`：原样保留数据结构，当前使用 `ChatMessage`。完整 MIT 许可仍在 `TripWeave-MIT.txt`。
- `backend/assistant_agent.py` 与 `src/assistant/session.js` 为 Pathly 自主适配：沿用 JSON action / observation 的交互协议，将真实模型请求留在后端，将确定性 Vue/JavaScript 规划工具留在前端。每次会话创建独立草稿，最多 8 轮；成功读取当前计划后才允许修改；模型结束时强制执行独立校验；最后需用户确认。失败的工具调用不伪报成功。
- `hybrid_planner.py` 的“确定性执行优先”思想落实为人工编辑与模型共用的确定性工具，不复制第二套路线、天气、缓存和行程生成逻辑。
- TREK / TRIP 仍仅参考交互设计，未新增其源码拷贝。`constrainedOrdering`、优化对比与独立行程校验是 Pathly 原有/自主代码，不能归因为 TripWeave 或 OR-Tools。

## 方案 B 增量：完整功能模块（2026-12-02）

以下覆盖上文“仅移植注册器”的历史状态，固定提交不变。

### TripWeave Agent 执行子系统（MIT）

直接复制 `backend/app/core/{agent,memory,prompt}.py` 至 `backend/vendor/tripweave/`，连同已复用的 llm/types/tool 构成实际执行子系统。不是重新编写相似循环：生产入口调用上游 `HandwrittenAgent.run`，保留 JSON action 解析与修复、观察压缩、步骤记录、required_tools、多轮记忆和执行预算。

自主修改：agent.py 只有成功工具才计入 required_tools；prompt.py 不要求输出内部推理。memory.py 原样。适配文件 `backend/assistant_runtime.py` 提供请求隔离、调用次数/时间/输入限制与 Node 草稿工具桥；`scripts/assistant-tool-host.mjs` 调用已有 Pathly 确定性工具，前端预览确认后才应用。耗尽循环而最后一步恰好是被拒绝的 final_answer，仍视为失败。

没有复制 hybrid_planner.py 的第二套服务与供应商规划器，也没有声称移植整个 TripWeave 产品。真实模型尚未获授权调用；这部分是已接线、待真实模型验收。

### 曾使用的 trip-planner 消费核算子系统（MIT）

以下为历史来源记录。相关记账模块已从当前源码移除。

`src/core.js` 的整个 expenses 区段（toHome/balances/settleUp/spendByCategory）直接复制到 `src/vendor/trip-planner/expenses.js`，算法正文不改，只加来源注释及 ESM exports。保留 `third_party/trip-planner-MIT.txt`。

适配层 `src/travel/ledger.js` 负责本币、逐笔冻结汇率、输入校验、本机持久化；`TravelLedger.vue` 把上游 app.js 中的记账、同行分摊、分类统计、结算流程适配至 Vue 与 Pathly 视觉，UI 为自主适配，不是原样复制上游界面。结算是贪心匹配，不能宣称数学上全局最少转账。无需支付、后端数据库或实时汇率。

### 不引入的模块

TREK 仍为 AGPL 设计参考，未复制其源码。TRIP 的 Angular route-manager.service.ts 以 signals/Leaflet 管理路线、标签与高亮；现有 AMap + MapLibre 联动已覆盖实际需要，未将它包装成“已移植”。trip-planner scheduleDay 营业时间检查较弱，保留 Pathly 约束排程。

Photon 只是实际服务接入，不是源码移植：[官方 API 文档](https://github.com/komoot/photon/blob/master/docs/api-v1.md)。固定公共端点、限制结果与半径、核对国家及角色，保留 OSM 署名；公共实例不保证可用性。

## Cairn 协作升级（2026-12-02）

- 上游 https://github.com/thkleinert/cairn ，浅克隆目录 `/Users/conths/Documents/ChatGPT/Pathly-References/cairn`，固定提交 `c464fb493048fbab71f4473ea5a943cb876584d4`。MIT，Copyright (c) 2026 Thomas Kleinert，完整许可 `third_party/Cairn-MIT.txt`。
- 实际直接复用：`supabase/schema.sql` 的 trips/trip_members/trip_invites 数据结构、owner 自动入组触发器、auth_uid/is_trip_member/is_trip_editor、create_trip、get_trip_members、remove_collaborator、create/get/accept/revoke_trip_invite 全套 RPC 与相关 RLS/列权限，组成 `supabase/migrations/001_cairn_collaboration.sql`，不是重写几项类似函数。
- 必要修改：uuid_generate_v4 改 gen_random_uuid 避免扩展 search_path；accept_trip_invite 加 FOR UPDATE 防止同链接并发重复领取；收紧 PUBLIC/anon execute、禁直接写成员表；未安装匿名共享旅行 RPC，用户需加入计划。schema 按一个新项目上的事务安装。
- `src/hooks/useAuth.ts` 完整生命周期/密码恢复/其他会话退出流程移植至 `src/vendor/cairn/auth.js`（Vue refs 替代 React hooks）。`src/lib/supabase.ts` 的客户端创建/开放注册查询适配到 client.js；浏览器拒绝管理密钥。
- useTrips/useCollaborators 的旅行列表、成员查询、邀请与撤销 RPC 流程适配到 trips.js；邀请直接调用上游 SQL 而非带管理员权限的新账号 provision Edge Function，采用 Supabase 自助注册。原始 hooks 留于 third_party/cairn-upstream 供来源核对，不作为 React 运行依赖。
- Pathly 自主适配明确分开：002_pathly_documents.sql 的完整多日快照、版本化 CAS、行锁、历史和轻量 Realtime 信号；src/collaboration/session.js 对接已有编辑器，处理版本冲突、本机草稿备份、刷新/重连回补；CloudAccount/SharedTripBar 是保持原视觉的新 Vue 组件。没有声称将 Cairn 的整个 usePlaces、Mapbox 地图、讨论模块或 React UI 原样移植。
- 官方 SDK `@supabase/supabase-js` 固定 npm `2.108.2`，MIT；完整 auth/database/realtime SDK 通过依赖集成，不自制密码/JWT/WebSocket 栈。lockfile 固定 tarball 与 integrity，许可在 Supabase-js-MIT.txt。原 recovery node_modules 不再被升级目录安装操作复用，已复制为独立依赖目录。
- TREK 仍未复制 AGPL 源码。Cairn 是本轮可兼容的首选。TripWeave 原执行子系统保留，未新增另一套 Agent；等待真实 Key。共享模型请求的 Supabase JWT 角色校验由 backend/shared_access.py 执行，最后写入仍受数据库权限和版本约束。
