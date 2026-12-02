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
