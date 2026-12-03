# Pathly：需要你准备的两项外部服务

更新时间：2026-12-02。仅用于 Pathly-upgrade；不要改正式 recovery 项目。密钥不要发到聊天或提交 Git。

## 1. Supabase（推荐先用 Free）

1. 打开 https://supabase.com/dashboard ，注册并创建一个**全新的空白项目**，例如 pathly-upgrade。选择 Free 与合适地区。保存数据库密码，不必把密码交给前端。
2. 在项目 Connect / Settings → API Keys 获取 Project URL 和 **Publishable key**。将以下两项加入 `/Users/conths/Documents/ChatGPT/Pathly-upgrade/.env.local`，保留已有高德配置：

```dotenv
VITE_SUPABASE_URL=https://你的项目编号.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=你的PublishableKey
```

这是可公开的项目连接凭据，访问权限依靠用户 JWT + 数据库 RLS。**不得填入 Secret key、service_role 或数据库密码。**旧项目只有 anon key 时可使用 VITE_SUPABASE_ANON_KEY，但建议新 Publishable key。

3. SQL Editor 中依次运行下列两个文件的完整内容：
   - `supabase/migrations/001_cairn_collaboration.sql`
   - `supabase/migrations/002_pathly_documents.sql`

每个文件都是事务；非幂等，不要重复执行。只用于新建空白项目，不覆盖已有业务库。第一个安装 Cairn 的成员和邀请完整模块，第二个安装 Pathly 版本化行程文档、历史与 Realtime 信号。成功后会出现 trips、trip_members、trip_invites、trip_documents、trip_revisions、trip_signals。

4. Authentication → Providers / Sign In：启用 Email 和新用户注册。URL Configuration：Site URL 填 `http://127.0.0.1:5188`，Redirect URLs 加入 `http://127.0.0.1:5188/**`；如用 localhost，再加入对应 localhost 地址。保持邮箱验证开启。
5. **注册/密码重置邮件需要可用邮件发送配置**。Supabase 内置测试邮件仅允许项目团队的授权地址，限额低，不适合任意两个用户注册。正式注册测试请在 Auth → SMTP Settings 配置你自己的 SMTP 服务（凭据只填 Supabase 控制台）。SMTP 可能有额外费用，以供应商为准。不要通过关闭邮箱验证来假称完整注册验证已通过。
6. 为真实验收准备两个独立邮箱 A/B；在两个独立浏览器会话中由用户注册或输入密码。无需把邮箱密码发给助手。邀请链接是一次性 bearer link，拥有链接并登录即可领取；邮箱仅为备注，继承 Cairn 设计。
7. 告诉我“Supabase 配置及两份 SQL 已完成”。我会重启 Vite，验证项目连通后实际执行双账号邀请、编辑、同步、持久化、权限拒绝和并发冲突验收。

Free 当前 $0/月，含 500 MB 数据库、50,000 MAU、200 个 Realtime 峰值连接、每月 200 万实时消息；不活跃一周会暂停。Pro 当前 $25/月起。课程演示先用 Free，无需购买 Pro。完整行程每次修订会保留历史，数据库占用需要留意。

- https://supabase.com/pricing
- https://supabase.com/docs/guides/auth/auth-smtp
- https://supabase.com/docs/guides/api/api-keys （如页面跳转，以当前 getting-started/api-keys 为准）

本机 127.0.0.1 邀请链接只能在这台电脑访问；两个浏览器会话可验证协作。跨设备演示还需要两台设备可访问同一个前端地址，并在 Supabase 配置该地址。不要把“云端数据库已部署”当成“前端已公网部署”。

## 2. DeepSeek 真实模型

推荐先用 **DeepSeek 官方 deepseek-flash**，支持当前 Chat Completions、中文及 JSON 输出，费用低于其 Pro 档。申请平台：https://platform.deepseek.com ，注册后在 API Keys 创建专用于 Pathly 的 Key。

将以下配置加入 `/Users/conths/Documents/ChatGPT/Pathly-upgrade/backend/.env`，保留原有地图服务配置：

```dotenv
LLM_API_KEY=在本机粘贴真实Key
LLM_BASE_URL=https://api.deepseek.com
LLM_MODEL_ID=deepseek-flash
LLM_RESPONSE_FORMAT=json_object
PATHLY_AI_ENABLED=0
```

配置完成后告诉我“DeepSeek 已配置，可以少量真实调用”。此前你要求配置好后再授权，因此先保留 PATHLY_AI_ENABLED=0；获得授权后再启用并重启后端。不要给 Key 加 VITE_ 前缀，不要放到前端 .env.local，也不要贴到聊天。

官方当前非缓存输入价格 $0.15–0.30 / 百万 token，输出 $0.60–1.20 / 百万 token，取决于高峰/低峰；缓存命中另有更低价。按实际 token 从赠送或充值余额扣费，无可用赠送余额需充值。网页版聊天与 API 计费不是一回事。先少量充值即可，最低金额看控制台，不购买未需要的套餐。

源码检查结果：已有 TripWeave Agent/LLM/Memory/Prompt 与工具桥，**缺的是真实服务配置与验收**。当前客户端使用 JSON action 协议驱动实际业务工具，并非供应商原生 tools 参数；官方模型支持 JSON。新版 DeepSeek 默认开启 thinking，当前 1200 输出 token / 25 秒客户端上限可能不适合默认推理模式；取得 Key 后优先做一次非思考模式兼容适配和真实调用，再验证读取行程 → 查询天气 → 搜索/修改景点 → 约束校验 → 预览确认。没有增加新的 AI 框架或模拟回答。

共享 AI 请求增加 Supabase JWT 角色核验；最终写入仍由数据库角色与 expected revision 检查，模型不能绕过只读角色，也不能静默覆盖更新。共享编辑配置后无需额外服务端 Secret key：本机后端读取 .env.local 中公开的 Supabase 项目连接值，部署时也可设 SUPABASE_URL、SUPABASE_PUBLISHABLE_KEY。

官方依据：
- https://api-docs.deepseek.com/
- https://api-docs.deepseek.com/quick_start/pricing/
- https://api-docs.deepseek.com/guides/thinking_mode/

## 本轮状态

费用分摊和旅行记账功能已移除。保留行程预算估算和已有本地旅行历史，旧账目字段在分享前仍会被过滤。Cairn MIT 协作模块已适配到代码，SDK 已安装；当前没有 Supabase 项目凭据，**尚未执行迁移到云端，不能称为已可用的多人协作服务**。真实模型同样未调用。配置完成后的真实验收才是完成标准。
