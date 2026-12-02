# Pathly 技术升级记录（阶段一，2026-12-02）

## 基线与隔离

基线：Pathly-final-recovery，提交 8a97a7a。开发分支 upgrade/opensource-p0；独立 worktree 为 /Users/conths/Documents/ChatGPT/Pathly-upgrade。原 main、未跟踪报告与密钥文件没有改动。独立目录复用了原安装依赖的符号链接；原 public 中未纳入 Git 的素材复制到开发目录，以保留首页视觉。未复制 .env 文件、未推送 GitHub。

## 实际已有能力

源码已存在 attractionEligibility / recommendationValue / identity / visitDuration、scheduleDay、feasibility、improveDays、weatherOptimizer，以及国内外地图服务。因此景点过滤、去重、酒店、营业时间、跨天调整与天气优化不宣称为本次新增。

## 本阶段实际新增

新增 src/planner/constrainedOrdering.js，接入 src/planner/planner.js 的日内排序阶段。旧流程对距离排序后，仅尝试一次完整排程，失败即回退。新流程对已有地点集合进行有限排列搜索，最多 720 次评估，每次调用原 scheduleDay 检查开放时间、餐饮、酒店、预算和锁定约束。评价目标为交通分钟与原有参观时段惩罚之和；不删除地点、不缩短游览时间、不放宽硬约束。

输入：地点数组及 evaluate、score、accept 回调和评估上限。输出：排序后的 items、schedule、evaluations、exhausted。时间复杂度上界 O(min(n!,720) × 单次排程成本)，适合现有每天 3—5 个景点；达到上限不宣称全局最优。没有替代多日规划器或改变 UI。

本模块为自主实现的有界排列搜索，不是 OR-Tools、2-opt 移植或 AI Agent。当前提升针对已选地点的日内顺序，不解决全部候选选择与跨天全局最优问题。

## 验证

原有 135 项 Node 测试通过；新增 3 项测试后共 138 项通过，覆盖更优可行顺序、固定位置、评估上限及保留全部节点。新测试为合成回归案例，不代表真实城市改善比例。未编造北京、上海、巴黎实测数据，尚未完成城市级交通距离/耗时、重复与冲突数、规划耗时的完整前后基准测试。

## 开源研究状态与许可证边界

已读用户提供文档，确认六个候选仓库地址。参考目录独立于 Pathly，位于原任务目录 work/pathly-references。GitHub 克隆与直接 HTTP 访问遇到连接超时；当前不能宣称已取得或审阅这六个上游的实际源码、commit 或许可证正文。文档中的许可证只能视作待核验线索。

- TREK：待核验；不复制 AGPL 源码。
- TRIP：待核验 MIT 正文与具体组件。
- trip-planner：待核验核心算法及授权。
- TripWeave Agent：待核验工具注册及重规划源码。
- Compass：待核验评分、校验模块与授权。
- OR-Tools：尚未添加依赖或移植求解器。

本阶段没有复制上述仓库源码，因此没有伪造来源路径或移植记录。

## 尚未完成

上游源码与许可证审计、城市级对比基准、P0 全面验收、P1 工具调用智能体与编辑工作台、P2 导出升级及完整浏览器回归仍待完成。现有 Agent/编辑/导出能力需进一步检查后再确定增量范围。本文是阶段记录，不是全部任务完成报告。

## 当前答辩建议

可以演示现有约束排程和新增排序回归案例，解释为何距离最短不等于行程可执行；不得声称已完成开源模块移植、OR-Tools 集成或新增 AI 工具调用。真实城市收益必须在固定同一候选集、酒店、必去点与交通来源后实测。

构建结果：使用本机独立 Node 运行 Vite，生产构建成功（2.12 秒）；保留现有大包体积警告。首次构建的原生模块签名及缺失未跟踪素材问题已通过使用独立 Node 和复制原 public 素材解决，未改动业务界面。

# 阶段二：网络复核、源码核验与实际复用

本节更新阶段一的网络阻塞及“尚无上游复用”状态；阶段一代码和测试保持保留。

## 网络诊断事实

当前权限为 unrestricted、network enabled、approval never，没有证据表明当前网络被沙盒拦截，因此未请求不必要的授权。只读 `scutil --proxy` 显示本地 127.0.0.1:7897；环境中无 proxy 变量，`git config --show-origin --get-regexp` 显示原全局 Git HTTP/HTTPS 代理。未修改系统代理、全局 Git 配置或安全设置。

复核命令：

```sh
curl -I --connect-timeout 5 --max-time 10 https://github.com
curl -L -sS -o /dev/null -w '%{http_code}' --connect-timeout 5 --max-time 12 https://github.com/OWNER/REPO
git ls-remote https://github.com/OWNER/REPO.git HEAD
```

GitHub 官网为 200；octocat/Hello-World 及四个目标仓库的网页均为 200、ls-remote 均成功。目标仓库地址正确，也未发生认证拒绝。此次可达不能反推上次超时的确切原因。

TripWeave、trip-planner 普通浅克隆成功。TREK、TRIP 普通克隆在 55 秒上限终止；改用 `git clone --depth 1 --filter=blob:none --no-checkout` 成功，随后 `git show HEAD:文件路径` 按需取得许可证与相关源码，避免大量媒体传输。成功的仓库及提交、具体文件、许可证和自主修改记录见 third_party/SOURCES.md。

## 功能落地

1. **真实业务工具注册与派发**：复用 TripWeave MIT ToolRegistry，新增 backend/assistant_tools.py。`GET /api/assistant/tools` 返回工具 schema；`GET /api/assistant/run?tool=find_destination&query=苏州` 查询城市；`get_weather` 使用 latitude/longitude 查询现有真实天气服务。此处是可调用工具基础层，不是完整 AI 聊天或模型驱动 Agent，返回值明确标注未使用模型。现有 Vercel GET 转发仍复用同一个 Handler。
2. **拖拽排序与跨天移动**：复用并适配 trip-planner 的 moveStop；src/planner/editing.js 实现原子重排，失败不写入原计划；TripResultView 的卡片增加拖动手柄及日期选择，不改变首页、书法、自定义光标或配色。保留上下移动按钮便于键盘及触屏使用。更新后清空旧路线几何，由现有响应式地图及交通更新链路重算。使用既有 snapshot 支持撤销。
3. **复用取舍**：不把上游更弱的时间窗算法覆盖 Pathly；不把 TREK AGPL React 组件复制进项目；不为 TRIP Angular 地图组件引入另一套前端框架。

## 验证及边界

- Node：142 项通过（原 138 项加 4 项跨天编辑测试），覆盖不丢地点、锁定保护、目标日闭馆回滚和无效索引。
- Python：最终全量 50 项通过，其中工具相关 6 项通过；包括真实本地 HTTP 测试，schema 返回与非法工具 HTTP 400 均核验。天气/城市适配测试使用明确的测试替身，没有伪造真实 API 成功记录。
- 生产构建通过，保留既有大包体积警告。
- 尚未完成新拖拽控件的浏览器操作验收，不能将构建和逻辑测试当作浏览器实测。
- 模型推理、自然语言修改、工具驱动计划写入及修改预览尚未接入；当前不能宣称已完成完整 AI 旅行助手。真实查询仍受原服务配置、网络与额度影响。
- 尚未生成真实城市级升级前后对比指标；不得编造改善百分比。阶段一的有界约束搜索保留，不伪称它源于上游移植。

## 可复现演示

使用开发分支启动 Pathly，生成至少两天行程；通过“移至日期”移动未锁定景点，再测试锁定节点和闭馆日期拒绝移动。桌面端可用“拖动排序”把景点放到另一卡片位置；原上下移动按钮继续可用。使用后端工具 schema 接口展示可调用业务能力与参数定义，明确这是下一步 AI 工具调用的基础，而非现成大模型问答界面。
