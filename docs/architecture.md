# 系统架构

## 双运行时设计

本项目提供两套可同时维护的运行时，两套版本共用同一套 EJS 模板与业务语义，功能保持一致：

| 运行时 | 入口 | 数据库 | 会话 |
|---|---|---|---|
| 本地 Node.js | `src/app.js` | sql.js 文件数据库 `data/audiovisual.db` | express-session（内存） |
| Cloudflare Pages | `functions/[[path]].js`（构建生成） | D1 | HMAC 签名 Cookie |

## 技术栈对比

| 类别 | 本地版 | Cloudflare 版 |
|------|--------|---------------|
| **运行时** | Node.js 18+ | Pages Functions (Workers) |
| **Web 框架** | Express.js 4.x | 原生 `fetch` + Request/Response |
| **模板引擎** | EJS 运行时渲染 | EJS 构建期预编译 |
| **数据库** | SQLite (sql.js) | D1（`env.DB`） |
| **认证** | express-session + API Key | HMAC 签名 Cookie + API Key |
| **Session 存储** | MemoryStore（重启失效） | 签名 Cookie（无服务端状态） |
| **样式** | 自定义 CSS 变量设计系统 + 多主题 | 同左（纯客户端） |
| **构建/测试** | — | esbuild / `npm run test:cf` |

## Cloudflare 适配原理

Cloudflare Pages Functions 运行在 Workers 运行时中，不支持 Node.js 文件系统、`eval` / `new Function` 或内存 Session，因此做了如下适配：

- **数据库**：`worker/db.js` 通过 `env.DB` 调用 D1，首次请求自动建表、写入默认解析接口与影视导航。
- **会话**：`worker/session.js` 使用 Web Crypto HMAC-SHA256 对 `{uid, exp}` 签名，写入 `HttpOnly; Secure; SameSite=Lax` Cookie，不依赖共享内存。
- **模板**：`scripts/build-cloudflare.js` 在构建期用 EJS 把 `src/views/**/*.ejs` 编译成纯 JS 函数（含 include 变量继承），产出 `worker/templates.generated.js`，再由 esbuild 打包进 `functions/[[path]].js`。
- **路由导出**：Pages Functions 的 catch-all 路由要求具名导出 `onRequest(context, env)`，与 Workers 的 `fetch(request, env)` 签名不同；构建脚本通过 footer 补出 `onRequest` 别名，Worker 内做签名适配。
- **静态资源**：catch-all 路由会拦截所有请求（含静态文件）。`favicon.ico` 与 `wallpapers/default.jpg` 由构建脚本内联为 base64 生成 `worker/static.generated.js`，Worker 用 `getInlineAsset(pathname)` 直接返回。
- **HTTP 客户端**：原生 `fetch` + `AbortController` 替代 axios。
- **上传**：`FormData` 读写备份文件，替代 multer。
- **备份**：D1 版把备份 JSON 存在 `backup_files.content` 字段，无需文件系统。

> ⚠️ 修改任何 `.ejs` 模板或静态资源后，必须重新执行 `npm run build:cf`，否则线上仍使用旧版本。

## 解析探测策略

Cloudflare 边缘节点访问国内解析接口（如 `bd.jx.cn`）常抛 `Invalid URL string` / 5xx，服务端探测不可靠。因此 `/api/parse/smart` 的策略是：

- 只有接口**明确返回失败内容标记**（解析失败、视频不存在等）才判定不可用并切换接口；
- 网络层探测失败（5xx / 异常 / 超时）则信任接口配置放行。

真正加载解析页的是用户浏览器（国内网络），而非边缘节点，这样既保留智能切换能力，又不会被边缘网络限制误杀。

## 目录结构

```
AudioVisual/
├── src/                     # 本地 Express 运行时
│   ├── app.js               # 主应用入口
│   ├── db.js                # SQLite (sql.js) 数据层
│   ├── routes/              # auth / main / admin 路由
│   ├── middleware/auth.js   # 认证与管理员鉴权
│   └── views/               # EJS 模板（与云端共用）
│       ├── auth/            # 登录、注册
│       ├── main/            # 首页、解析、文档、个人中心等
│       ├── admin/           # 管理后台各页面
│       └── partials/        # header、theme 等公共组件
├── worker/                  # Cloudflare Pages Functions 运行时
│   ├── index.js             # 路由入口（HTTP / 鉴权 / 页面 / API）
│   ├── db.js                # D1 数据层，首次请求自动建表
│   ├── session.js           # HMAC 签名 Cookie 会话
│   ├── utils.js             # 工具函数
│   ├── templates.generated.js  # [生成] EJS 预编译模板
│   └── static.generated.js     # [生成] 内联静态资源
├── functions/[[path]].js    # [生成] Pages Functions 部署产物
├── scripts/                 # 构建与测试脚本
│   ├── build-cloudflare.js  # 生成 Worker 产物
│   └── test-cloudflare.js   # 模拟 D1 的端到端测试
├── docs/                    # 项目文档（本目录）
├── data/                    # [本地] SQLite 数据库（不提交）
├── backup/                  # [本地] 备份文件（不提交）
├── public/                  # 静态资源（favicon.ico、壁纸）
├── .env.example             # 环境变量示例
├── wrangler.toml            # Cloudflare Pages + D1 正式配置
├── schema.sql               # D1 表结构（供手动初始化参考）
└── README.md                # 项目概览
```
