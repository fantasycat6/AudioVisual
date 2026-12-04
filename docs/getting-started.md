# 快速开始

本文档帮助你在本机跑起 AudioVisual 的 Node.js 版本。云端部署请见 [Cloudflare 部署](cloudflare.md)。

## 环境要求

- Node.js 18+（推荐 20.x LTS）
- npm 9+ 或 yarn

## 1. 克隆项目

```bash
git clone -b master https://github.com/fantasycat6/AudioVisual.git
cd AudioVisual
```

## 2. 安装依赖

```bash
npm ci
```

> 项目已提交 `package-lock.json`，用 `npm ci` 可保证依赖版本一致。

## 3. 配置环境变量

复制 `.env.example` 为 `.env` 并修改配置（`.env` 不会提交到仓库）：

```env
PORT=5000
NODE_ENV=production
TZ=Asia/Shanghai
SESSION_SECRET=your-secure-secret-key-here-change-this-min-32-chars
DB_PATH=./data/audiovisual.db
```

生成强 `SESSION_SECRET`：

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

⚠️ **重要**：生产环境务必将 `SESSION_SECRET` 替换为至少 32 位的强随机值。

### 管理员账号

有两种方式确定管理员：

1. **预置管理员**：在 `.env` 中同时填写 `ADMIN_USERNAME` / `ADMIN_PASSWORD` / `ADMIN_EMAIL`，且数据库中尚无用户时，会自动创建该管理员。
2. **自注册兜底**：三项留空时，访问 `/register` 注册的第一个用户会自动成为管理员。

云端等价做法是在 Cloudflare Pages 项目设置中添加同名 Secret，详见 [Cloudflare 部署](cloudflare.md#23-设置密钥不要写进配置文件)。

## 4. 启动服务

```bash
# 开发模式
npm run dev

# 生产模式
npm start

# 或使用 PM2 进程管理器
pm2 start src/app.js --name "audiovisual-web"
```

访问 <http://localhost:5000>。

首次打开会自动建表并写入默认的解析接口与影视导航数据，无需手动执行 SQL。

## 下一步

- 了解有哪些功能 → [功能特性](features.md)
- 部署到生产环境 → [本地部署](deployment.md) / [Cloudflare 部署](cloudflare.md)
- 对接解析 API → [API 接口](api.md)
