# AudioVisual Web - 视频解析平台 (Node.js版本)

基于 Node.js + Express 的视频解析 Web 平台。本仓库为独立仓库（非 fork），同时保存 Python Flask 版（`main` 分支）与 Node.js 版（`master` 分支）。

[![Node.js](https://img.shields.io/badge/Node.js-18+-green.svg)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-4.x-blue.svg)](https://expressjs.com/)
[![SQLite](https://img.shields.io/badge/SQLite-3-orange.svg)](https://www.sqlite.org/)
[![License](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

## 🌟 项目分支

| 分支 | 内容 | 说明 |
|---|---|---|
| **`master`** | Node.js + Express + Cloudflare Pages 版 | 默认分支，本页内容 ⬅️ |
| **`main`** | Python Flask v3.0 版 | 原 Python 版完整代码 |
| `legacy-static` | 早期静态站点存档 | 从旧 fork 的 `master` 分支保留 |

## ☁️ Cloudflare Pages + D1 支持

除本地 Node.js / PM2 部署外，项目已适配 **Cloudflare Pages Functions + D1** 无服务器部署。仓库已包含正式配置文件 `wrangler.toml`，Cloudflare 可据此识别 D1 绑定并一键部署：

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/fantasycat6/AudioVisual)

一键部署会自动克隆仓库到你的账号、创建 D1 数据库并回填 `database_id`、配置自动构建。默认管理员为 **`admin` / `admin`**（写在 `wrangler.toml` 的 `[vars]` 中），部署后只需设置 `SESSION_SECRET` Secret；生产环境建议再用 Secret 覆盖 `ADMIN_PASSWORD` 并尽快改掉默认密码。

手动部署方式：

```bash
npm install
npm run build:cf          # 预编译 EJS 模板并生成 functions/[[path]].js
npx wrangler pages deploy public --project-name audiovisual
```

通过 GitHub 自动部署时，在 Cloudflare Pages 构建设置中填写：

| 设置项 | 值 |
|---|---|
| 构建命令 | `npm install && npm run build:cf` |
| 构建输出目录 | `public` |
| `NODE_VERSION` | `20` |
| 分支 | `master` |

`worker/templates.generated.js` 与 `functions/[[path]].js` 是构建产物，已加入 `.gitignore`，由构建命令自动生成。完整配置、D1 绑定、密钥设置与迁移步骤见 [CLOUDFLARE.md](CLOUDFLARE.md)。

## ✅ 项目状态

**🎉 生产就绪** - 所有核心功能已实现并通过测试，可部署到生产环境

### 最新更新 (2026-12-04)
- ✅ **多主题系统** - 5 套主题（浅色/深色/海洋/森林/暮紫），默认浅色，一键切换并本地持久化
- ✅ **个性化背景图** - 支持自定义背景图片 URL，默认使用 wetab.link 壁纸，一键恢复默认
- ✅ **界面重构** - 统一 CSS 变量设计系统，导航栏、卡片、表单、表格、按钮全面重做，清晰整洁
- ✅ Cloudflare Pages + D1 部署支持（详见 [CLOUDFLARE.md](CLOUDFLARE.md))
- ✅ 背景壁纸外链失败时自动回退本地副本；导航栏改为用户下拉菜单，个人中心支持修改邮箱
- ✅ 用户列表按 ID 升序显示；默认仅启用「冰豆解析」并移除「茉小影」；智能选择解析失败自动切换下一个接口

### 历史更新 (2026-04-07)
- ✅ 修复登录功能的 Session 和 Flash 机制问题
- ✅ 修复登出时的空值访问错误
- ✅ 优化异步控制流，消除重复响应错误
- ✅ 简化 Session 存储方案（内存存储，无需 Redis）

## 🚀 功能特性

- 🎬 **视频解析** - 支持智能解析和快速获取，多接口自动切换
- 🌍 **影视导航** - 整合优质影视资源站，支持后台管理
- 👥 **用户系统** - 注册/登录、API Key 认证、用户中心、调用记录
- 🔧 **管理后台** - 用户管理、接口管理、导航管理、调用记录查看
- 💾 **数据备份** - 数据库导入导出，配置备份与恢复
- 🔐 **会话管理** - 支持"记住我"功能，Session 持久化
- 📱 **响应式设计** - 适配桌面和移动端浏览器
- ⚡ **性能优化** - 数据库查询优化，UI 改进
- 🎨 **多主题外观** - 5 套主题 + 自定义背景图片，页面右下角「外观设置」按钮即可切换，偏好保存在浏览器本地

### 🎨 主题与背景图片
点击页面右下角的调色板按钮打开「外观设置」面板：
- **主题风格**：浅色（默认）、深色、海洋、森林、暮紫，共 5 套；切换即时生效并保存到 localStorage
- **背景图片**：填入任意图片直链后点击「应用背景」；留空并应用则关闭背景图，使用纯色背景
- **恢复默认**：一键还原为默认壁纸 `https://static.wetab.link/user-wallpaper/zh/647c84a0c3d4c5ad73032b0a/647c84a0c3d4c5ad73032b0a.jpg`
- 主题偏好按浏览器本地存储，不影响其他用户，也无需服务端配置；视频全屏播放页固定使用深色以保证观看体验

## 📦 快速开始

### 环境要求
- Node.js 18+ (推荐 20.x LTS)
- npm 9+ 或 yarn

### 1. 克隆项目

```bash
git clone -b master https://github.com/fantasycat6/AudioVisual.git
cd AudioVisual
```

### 2. 安装依赖

```bash
npm ci
```

### 3. 配置环境变量

复制 `.env.example` 为 `.env` 并修改配置（`.env` 不会提交到仓库）：

```env
PORT=5000
NODE_ENV=production
TZ=Asia/Shanghai
SESSION_SECRET=your-secure-secret-key-here-change-this-min-32-chars
DB_PATH=./data/audiovisual.db

# 默认管理员账号：admin / admin（首次登录后请立即修改密码）
# 三项全部留空时，第一个注册的用户会自动成为管理员
ADMIN_USERNAME=admin
ADMIN_PASSWORD=admin
ADMIN_EMAIL=admin@example.com
```

⚠️ **安全提醒**：默认账号 `admin` / 密码 `admin` 仅用于快速体验，暴露到公网前务必修改密码。

生成强 `SESSION_SECRET`：

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

⚠️ **重要**：生产环境务必将 `SESSION_SECRET` 替换为至少32位的强密码！

### 4. 启动服务

```bash
# 开发模式
npm run dev

# 生产模式
npm start

# 或使用 PM2 进程管理器
pm2 start src/app.js --name "audiovisual-web"
```

访问 http://localhost:5000

## 📁 目录结构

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
│   └── templates.generated.js  # [生成] EJS 预编译模板
├── functions/[[path]].js    # [生成] Pages Functions 部署产物
├── scripts/                 # 构建、测试与历史迁移脚本
│   ├── build-cloudflare.js  # 生成 Worker 产物
│   ├── test-cloudflare.js   # 模拟 D1 的端到端测试
│   └── apply-theme-vars.js / fix-button-text.js  # 历史样式迁移
├── data/                    # [本地] SQLite 数据库（不提交）
├── backup/                  # [本地] 备份文件（不提交）
├── public/                  # 静态资源（favicon.ico）
├── .env.example             # 环境变量示例
├── wrangler.toml            # Cloudflare Pages + D1 正式配置（一键部署读取）
├── schema.sql               # D1 表结构（供手动初始化参考）
├── CLOUDFLARE.md            # Cloudflare 部署指南
└── README.md                # 项目说明
```

## 🔌 API 接口文档

### 智能解析

```http
GET /api/parse/smart?video_url={url}&api_key={your_key}
```

**参数**:
- `video_url` - 视频链接地址
- `api_key` - 用户 API Key

**响应**:
```json
{
  "success": true,
  "data": {
    "title": "视频标题",
    "url": "解析后的视频地址",
    "source": "解析接口来源"
  }
}
```

### 快速获取接口列表

```http
GET /api/parse/quick?api_key={your_key}
```

### 获取影视导航

```http
GET /api/drama-sites?api_key={your_key}
```

## 🛠️ 技术栈

| 类别 | 本地版 | Cloudflare 版 |
|------|--------|---------------|
| **运行时** | Node.js 18+ | Pages Functions (Workers) |
| **Web 框架** | Express.js 4.x | 原生 `fetch` + Request/Response |
| **模板引擎** | EJS 运行时渲染 | EJS 构建期预编译 |
| **数据库** | SQLite (sql.js) | D1 (`env.DB`) |
| **认证** | express-session + API Key | HMAC 签名 Cookie + API Key |
| **Session 存储** | MemoryStore（重启失效） | 签名 Cookie（无服务端状态） |
| **样式** | 自定义 CSS 变量设计系统 + 多主题 | 同左（纯客户端） |
| **构建/测试** | — | esbuild / `npm run test:cf` |

## 🚀 生产部署

### 使用 PM2 部署

```bash
# 安装 PM2
npm install -g pm2

# 启动应用
pm2 start src/app.js --name "audiovisual-web"

# 保存配置
pm2 save
pm2 startup
```

### 使用 Nginx 反向代理

```nginx
server {
    listen 80;
    server_name your-domain.com;
    
    location / {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
```

### Cloudflare Pages + D1（GitHub 自动部署）

1. 在 Cloudflare 创建 Pages 项目并连接本仓库的 `master` 分支。
2. 构建设置：构建命令 `npm install && npm run build:cf`，输出目录 `public`，环境变量 `NODE_VERSION=20`。
3. 仓库根目录的 `wrangler.toml` 已声明 binding 名为 `DB` 的 D1 绑定；一键部署会自动创建数据库并回填 ID，手动部署时请把 Cloudflare 返回的 `database_id` 填入该文件。
4. 在 Pages 项目设置中添加密钥 `SESSION_SECRET`、`ADMIN_PASSWORD`；`ADMIN_USERNAME`、`ADMIN_EMAIL` 可放在 `wrangler.toml` 的 `[vars]` 中。
5. 首次打开站点会自动建表并写入默认解析接口与影视导航，无需手动执行 SQL。
6. 修改任何 `.ejs` 模板后需重新构建（提交后 Pages 会自动构建）；生成文件不入库。

详见 [CLOUDFLARE.md](CLOUDFLARE.md)。

### Docker 部署 (可选)

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY . .
EXPOSE 5000
CMD ["node", "src/app.js"]
```

## ⚠️ 安全建议

1. **修改默认配置**
   - 更换默认端口 (5000)
   - 设置强 SESSION_SECRET (至少32位随机字符)
   - 将默认管理员 `admin / admin` 改为强密码（本地改 `.env`，云端用 Secret 覆盖 `ADMIN_PASSWORD`）

2. **启用 HTTPS**
   - 使用 Nginx 反向代理 + SSL 证书
   - 或使用 Cloudflare 等 CDN 服务

3. **定期维护**
   - 备份 `data/audiovisual.db` 数据库
   - 更新依赖包 (`npm update`)
   - 监控 `server.log` 日志文件

## 🐛 故障排除

### 端口被占用

```bash
# Windows
netstat -ano | findstr :5000
taskkill /F /PID [PID]

# Linux/macOS
lsof -i :5000
kill -9 [PID]
```

### 数据库问题

```bash
# 备份数据库
cp data/audiovisual.db backup/audiovisual-$(date +%Y%m%d).db

# 修复损坏的数据库
sqlite3 data/audiovisual.db ".dump" | sqlite3 data/audiovisual-new.db
mv data/audiovisual.db data/audiovisual-corrupt.db
mv data/audiovisual-new.db data/audiovisual.db
```

### Session 问题

开发环境使用内存存储 Session，服务器重启后会丢失登录状态。如需持久化，可配置数据库存储或 Redis。

## 📝 更新日志

### 2026-12-04
- ✨ 新增 Cloudflare Pages + D1 部署支持，本地 Node 版与云端版共用模板和业务语义
- ✨ 新增 5 套主题与自定义背景图片，全站 UI 按 CSS 变量设计系统重构
- 🔧 修复 `is_enabled` / `is_admin` 布尔比较、flash 调用、时区格式化与 SQL 参数拼接等问题
- 🔧 完善 `.gitignore`、`.env.example` 与部署文档，提交 `package-lock.json`

### 2026-04-07
- 🔧 修复登录功能的 Session 保存和 Flash 机制
- 🔧 修复登出时的空值访问错误
- 🔧 优化异步控制流处理
- 🎉 项目达到生产就绪状态

### 2026-04-06
- ✨ 初始版本发布
- ✨ 完成 Python Flask 版本的完整复刻
- ✨ 添加管理后台优化

## 🤝 贡献指南

1. Fork 本项目
2. 创建功能分支 (`git checkout -b feature/AmazingFeature`)
3. 提交更改 (`git commit -m 'Add some AmazingFeature'`)
4. 推送到分支 (`git push origin feature/AmazingFeature`)
5. 创建 Pull Request

## 📄 许可证

本项目采用 [MIT](LICENSE) 许可证

## 🙏 致谢

- 原 Python Flask 版本 AudioVisual 项目
- Express.js 社区
- Bootstrap 团队

---

**项目维护**: fantasycat6  
**最后更新**: 2026年12月4日  
**版本**: v1.1.0-nodejs
