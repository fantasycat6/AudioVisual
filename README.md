# AudioVisual Web - 视频解析平台

基于 Node.js + Express 的视频解析 Web 平台，同时支持 Cloudflare Pages + D1 无服务器部署。本仓库为独立仓库（非 fork），`master` 为 Node.js 版，`main` 为 Python Flask v3.0 版。

[![Node.js](https://img.shields.io/badge/Node.js-18+-green.svg)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-4.x-blue.svg)](https://expressjs.com/)
[![SQLite](https://img.shields.io/badge/SQLite-3-orange.svg)](https://www.sqlite.org/)
[![License](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

## 📚 文档

完整文档已按主题拆分到 [`docs/`](docs/) 目录：

| 文档 | 说明 |
|---|---|
| [快速开始](docs/getting-started.md) | 环境要求、安装配置、本地启动 |
| [功能特性](docs/features.md) | 解析、导航、用户系统、主题外观 |
| [系统架构](docs/architecture.md) | 双运行时设计、技术栈、目录结构 |
| [API 接口](docs/api.md) | 解析接口的参数与响应格式 |
| [本地部署](docs/deployment.md) | PM2、Nginx、Docker、安全与排错 |
| [Cloudflare 部署](docs/cloudflare.md) | Pages + D1、Git 自动部署、密钥配置 |
| [更新日志](docs/changelog.md) | 版本变更、贡献指南、许可证 |

## 🌟 快速概览

- 🎬 **视频解析** — 智能解析 + 快速获取，多接口自动切换，默认启用「冰豆解析」
- 🌍 **影视导航** — 优质影视资源站，支持后台管理
- 👥 **用户系统** — 注册/登录、API Key、个人中心、调用记录
- 🔧 **管理后台** — 用户、接口、导航、调用记录管理
- 💾 **数据备份** — 配置导出/导入、备份恢复
- 🎨 **多主题** — 5 套主题 + 自定义背景图，本地持久化

## ☁️ 一键部署到 Cloudflare

仓库已包含正式 `wrangler.toml`（D1 绑定名 `DB`），可一键部署到 Cloudflare Pages：

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/fantasycat6/AudioVisual)

部署前请阅读 [Cloudflare 部署指南](docs/cloudflare.md) 了解 D1 绑定与密钥配置；管理员可通过 `ADMIN_USERNAME` / `ADMIN_PASSWORD` / `ADMIN_EMAIL` 预置，或由首个注册用户自动成为管理员。

## 🚀 本地快速启动

```bash
git clone -b master https://github.com/fantasycat6/AudioVisual.git
cd AudioVisual
npm ci
cp .env.example .env    # 按需修改配置，务必设置 SESSION_SECRET
npm start
```

访问 <http://localhost:5000>，详见 [快速开始](docs/getting-started.md)。

## 🔌 API 速览

```http
GET /api/parse/smart?video_url={url}&api_key={your_key}
GET /api/parse/quick?api_key={your_key}
GET /api/drama-sites?api_key={your_key}
```

完整参数与响应示例见 [API 接口文档](docs/api.md)。

## 🛠️ 技术栈

| 类别 | 本地版 | Cloudflare 版 |
|------|--------|---------------|
| 运行时 | Node.js 18+ | Pages Functions (Workers) |
| 框架 | Express.js 4.x | 原生 fetch + Request/Response |
| 模板 | EJS 运行时渲染 | EJS 构建期预编译 |
| 数据库 | SQLite (sql.js) | D1 |
| 认证 | express-session + API Key | HMAC 签名 Cookie + API Key |

更多细节见 [系统架构](docs/architecture.md)。

## 📄 许可证

本项目采用 [MIT](LICENSE) 许可证。

---

**项目地址**：<https://github.com/fantasycat6/AudioVisual> · **最后更新**：2026-12-04
