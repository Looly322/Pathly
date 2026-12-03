# Pathly 团队统一启动与恢复说明

## 开发基线与工作保护

本轮候选修复分支：`repair/team-baseline-20261203`，基于 GitHub main 的 `9ad9be2`。main 已包含升级分支 `4121912`、同学的 `ca92fc2`（导出和稳定性修复）、`8b69945`（换城市清理旧选择）。不要退回 recovery 覆盖这些成果。修复未经完整外部服务验收，不能称作全部功能已上线。

每次开始协作先 `git status`，保存自己的改动，再 `git fetch origin`，从团队约定的基线创建个人分支。通过 PR 合并；不要强制推送或把整个旧项目文件夹覆盖到新代码上。合并后必须检查差异、执行测试并实际打开网站。

## 安装、配置、启动

需要 Node.js >=22.12 和 Python 3。在项目根目录运行 `npm ci`。

复制 `.env.example` 到 `.env.local`、`backend/.env.example` 到 `backend/.env`（文件已存在则合并，不覆盖）。从负责人取得高德开发配置，或按服务方规则申请自己的开发应用：

- `.env.local`：`VITE_AMAP_KEY` 是高德 Web端（JS API）Key；`VITE_AMAP_SERVICE_HOST=/_AMapService`。
- `backend/.env`：`AMAP_JS_KEY` 与前端 Key 相同，`AMAP_SECURITY_CODE` 是配套安全密钥。
- 密钥只在本地或部署平台环境变量中设置，不提交 Git，不贴到聊天或截图。后端系统环境变量优先于文件。

macOS/Linux：`npm run dev`。Windows 两个终端分别运行 `py -3 backend/server.py` 和 `npm run dev:web`。后端默认 8787，Vite 默认 5173（以终端输出为准）。必须同时运行前后端。

多个 worktree 并行时，可在启动后端及前端的两个终端均设置 `PATHLY_API_PORT=8789`（或其他空闲端口），然后前端指定不同端口。不要误用另一个分支的后端。macOS 示例：

```sh
PATHLY_API_PORT=8789 python3 backend/server.py
# 另一个终端
PATHLY_API_PORT=8789 npm run dev:web -- --port 5193 --strictPort
```

## Vercel 与本地是两个配置环境

复制本地 .env 不会给 Vercel 配置环境变量。Vercel 项目 Settings → Environment Variables 中需要设置对应环境（Production / Preview）：

- 构建时：`VITE_AMAP_KEY`、`VITE_AMAP_SERVICE_HOST=/_AMapService`。
- 服务端：`AMAP_JS_KEY`、`AMAP_SECURITY_CODE`。
- Supabase 配置如需启用：见下节。

改完前端环境变量必须重新构建部署。源码中的 `vercel.json` 转发 `/_AMapService/*` 到现有 Python 函数；函数保留 SDK 查询参数，并继续由固定高德上游代理校验路径、替换 Key 和附加安全密钥。不要把安全密钥写入 VITE_ 变量。本轮没有修改云端配置或部署正式站点。

## 原视频与图片

原视频 `public/videos/pathly-journey-nov17.mp4` 约 4.2 MB，配套封面约 102 KB；本轮恢复原文件并纳入 Git，无需 Git LFS。此前 `.gitignore` 排除了这两个文件，因此仓库部署没有它们。保留原播放、节省流量、减少动态效果和不可用时的回退逻辑。无需换视频或重新设计首页。

若后续视频明显增大，再评估 Git LFS 的团队下载与部署支持，或受控媒体存储；不能只提交本机绝对路径。切勿把 `.env` 连同素材提交。

## 注册登录、协作和 AI 的真实状态

用户已确认尚未配置 Supabase。现有 Cairn/Supabase 认证、邀请、权限、文档版本、实时订阅和数据库迁移均保留，但还未完成真实账号验收。登录入口恢复后会明确提示未配置，不模拟注册成功。

按 `SERVICE_SETUP.md` 创建 Supabase 项目并执行其中的迁移；前端设置 `VITE_SUPABASE_URL`、`VITE_SUPABASE_PUBLISHABLE_KEY`，后端权限校验设置 `SUPABASE_URL`、`SUPABASE_PUBLISHABLE_KEY`。仅使用公开项目 Key，禁止把 service_role、数据库密码放入浏览器。配置站点 URL、开发/正式回调地址和邮件注册设置。之后用两个独立账号测试邀请、权限、编辑同步、刷新持久化及并发冲突。

AI 的 TripWeave 运行时和业务工具仍在。当前无模型配置且未启用，不能声称真实 AI 可用。后端所需项为 `PATHLY_AI_ENABLED`、`LLM_API_KEY`、`LLM_BASE_URL`、`LLM_MODEL_ID`；涉及付费调用前需负责人确认。

## 必须做的实际验收

1. 首页原视频播放；暂停按钮可用；书法、图片、自定义光标保留。
2. 苏州 → 添加必去地点 → 搜索拙政园 → 加入 → 返回需求 → 生成多日行程。
3. Paris 等海外城市、底图、地点；酒店、餐厅、天气；行程编辑、历史、收藏。
4. 同学新增的文本、日历、地图导出，以及换城市不遗留旧酒店/必去地点。
5. 有真实 Supabase 和模型配置后，再验收账号协作及 AI，不能用单元测试替代。

提交前执行 `git check-ignore .env.local backend/.env`（应列出二者）和 `git ls-files .env.local backend/.env`（应为空）。本地 `test-results/` 不提交，其中可能含用户旅行数据。
