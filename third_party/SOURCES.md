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
