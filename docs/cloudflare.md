# Cloudflare Pages + D1 部署指南

> 返回：[文档索引](README.md) · [项目概览](../README.md) · [快速开始](getting-started.md)

本项目提供两套可同时维护的运行时：

| 运行时 | 入口 | 数据库 | 会话 |
|---|---|---|---|
| 本地 Node.js | `src/app.js` | sql.js 文件数据库 `data/audiovisual.db` | express-session（内存） |
| Cloudflare Pages | `functions/[[path]].js`（构建生成） | D1 | HMAC 签名 Cookie |

两套版本共用同一套 EJS 模板与业务语义，功能保持一致。

---

## 1. 工作原理

Cloudflare Pages Functions 运行在 Workers 运行时中，不支持 Node.js 的文件系统、`eval` / `new Function` 或 `express-session` 内存存储，因此做了如下适配：

- **数据库**：`worker/db.js` 通过 `env.DB` 调用 D1，首次请求自动建表、写入默认解析接口与影视导航。
- **会话**：`worker/session.js` 使用 Web Crypto HMAC-SHA256 对 `{uid, exp}` 签名并写入 `HttpOnly; Secure; SameSite=Lax` Cookie，不依赖共享内存。
- **模板**：`scripts/build-cloudflare.js` 在构建期用 EJS 把 `src/views/**/*.ejs` 编译成纯 JS 函数（含 include 变量继承），产出 `worker/templates.generated.js`，再由 esbuild 打包进 `functions/[[path]].js`。
- **HTTP 客户端**：使用原生 `fetch` + `AbortController` 替代 axios 的接口连通性探测。
- **上传**：使用 `FormData` 读写备份文件，替代 multer。
- **备份**：D1 版把备份 JSON 存在 `backup_files.content` 字段中，支持列表、下载、恢复、删除，无需文件系统。

> ⚠️ 修改任何 `.ejs` 模板后，必须重新执行 `npm run build:cf`，否则线上仍使用旧模板。

---

## 2. 首次部署

### 2.1 安装依赖

```bash
npm install
```

### 2.2 创建 D1 数据库

```bash
npx wrangler login
npx wrangler d1 create audiovisual
```

仓库根目录已包含正式配置文件 `wrangler.toml`，其中声明了 binding 名为 `DB` 的 D1 绑定。把命令返回的 `database_id` 填入该文件的 `database_id` 字段即可；使用一键部署按钮时，Cloudflare 会自动创建 D1 并回填此值，可跳过本步。

Worker 会在第一次请求时自动建表；如需手动初始化可执行：

```bash
npx wrangler d1 execute audiovisual --remote --file=./schema.sql
```

### 2.3 设置密钥（不要写进配置文件）

```bash
npx wrangler pages secret put SESSION_SECRET --project-name audiovisual
```

`SESSION_SECRET` 建议使用 32 位以上随机字符串。所有变量/密钥都直接在 Cloudflare Pages 项目设置中添加，不写进 `wrangler.toml` 或仓库文件：

```bash
npx wrangler pages secret put VAR_NAME --project-name audiovisual
```

**管理员账号两种方式**：
- 预置管理员：同时添加 `ADMIN_USERNAME`、`ADMIN_PASSWORD`、`ADMIN_EMAIL` 三个 Secret，且数据库尚无用户时，首次请求会自动创建该管理员：
  ```bash
  npx wrangler pages secret put ADMIN_USERNAME --project-name audiovisual
  npx wrangler pages secret put ADMIN_PASSWORD --project-name audiovisual
  npx wrangler pages secret put ADMIN_EMAIL --project-name audiovisual
  ```
- 自注册兜底：三项 Secret 都不配置时，部署后访问 `/register` 注册的第一个用户会自动成为管理员。

⚠️ 注意：Secret 需在首次请求触发初始化**之前**配置好；若数据库已有用户，预置管理员不会创建（避免覆盖）。新增/修改 Secret 后需重新部署一次才会对新实例生效。

### 2.4 构建并部署

```bash
npm run build:cf
npx wrangler pages deploy public --project-name audiovisual
```

也可以直接执行 `npm run deploy:cf`（自动先构建再部署）。

部署后访问 `https://<项目名>.pages.dev`，先注册第一个用户（自动成为管理员），再登录使用。

### 2.5 通过 GitHub 自动部署

`worker/templates.generated.js` 与 `functions/[[path]].js` 是构建生成的文件，已加入 `.gitignore`，仓库中不包含它们。Cloudflare Pages 连接 GitHub 仓库时请按如下配置：

| 设置项 | 值 |
|---|---|
| 分支 | `master` |
| 构建命令 | `npm install && npm run build:cf` |
| 构建输出目录 | `public` |
| 环境变量 | `NODE_VERSION=20` |
| D1 绑定 | 变量名 `DB`，绑定自建 D1 数据库 |
| 密钥（Secret） | `SESSION_SECRET`（建议设置）；可选预置管理员 `ADMIN_USERNAME` / `ADMIN_PASSWORD` / `ADMIN_EMAIL`；其他密钥按需自行添加 |
| 明文变量（vars） | 无必需项；按需自行添加 |

Pages 会在每次推送到 `master` 分支时自动构建、生成 `functions/[[path]].js` 并部署。首次打开部署后的站点即自动完成 D1 初始化（建表 + 默认数据），详见本文开头的说明。

### 2.6 一键部署按钮

[项目 README](../README.md) 顶部提供了 Deploy to Cloudflare 按钮。它会读取仓库根目录的 `wrangler.toml`，自动克隆仓库到你的 GitHub/GitLab 账号、创建 D1 数据库并回填 `database_id`、配置自动构建。部署完成后仍需：

1. 在 Cloudflare 项目设置中添加 Secret：`SESSION_SECRET`（建议设置）；如需预置管理员，在首次访问站点前添加 `ADMIN_USERNAME` / `ADMIN_PASSWORD` / `ADMIN_EMAIL`。
2. 确认构建命令为 `npm install && npm run build:cf`，输出目录为 `public`。
3. 首次打开站点触发 D1 自动初始化。

---

## 3. 本地调试 Pages 版本

```bash
# 先编辑 wrangler.toml，填入本地 D1 的 database_id，然后：
npm run build:cf
npx wrangler pages dev public --d1 DB=audiovisual --local
```

如果本地 D1 尚未创建，可用 `npx wrangler d1 create audiovisual --local` 或直接使用远程 D1：

```bash
npx wrangler pages dev public --d1 DB=audiovisual
```

---

## 4. 从本地 Node 版迁移数据

1. 在本地版本进入 **管理后台 → 数据备份 → 导出备份**，下载 JSON 文件。
2. 在 Cloudflare 版本进入 **管理后台 → 数据备份 → 导入备份**，上传该 JSON，选择「覆盖」或「合并」。
3. 备份 JSON 只包含解析接口与影视导航配置；**用户账号和 API Key 不会迁移**，请在 Cloudflare 版本重新注册或通过环境变量创建管理员。

---

## 5. 验证

无需 Cloudflare 账号即可做本地端到端验证：

```bash
npm run build:cf
npm run test:cf
```

该脚本用 sql.js 模拟 D1、用 Node 内置 Request/Response 模拟 Workers，覆盖注册登录、鉴权、页面渲染、后台管理、备份导入导出与登出流程。

---

## 6. 已知差异与限制

- 备份文件在 Pages 版存于 D1 表 `backup_files.content`；Node 版旧备份文件（磁盘上的 JSON）需要重新导入才能恢复。
- Pages 版备份记录中的 `filepath` 为 `d1://backup_files/<文件名>` 形式的逻辑路径。
- 解析接口探测使用 `HEAD` 请求，单请求最多尝试 15 个接口，每个接口超时 5 秒；受 Cloudflare Workers 子请求数配额限制。
- 静态资源目录 `public/` 目前仅包含 `favicon.ico`；所有页面由 Worker 动态渲染。
- Cloudflare Workers 中会话 Cookie 始终带 `Secure` 标记，本地通过 `wrangler pages dev` 的 HTTPS 地址访问。
