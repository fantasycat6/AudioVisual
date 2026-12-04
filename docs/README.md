# AudioVisual 文档

本目录按主题整理了 AudioVisual 的完整文档。如果你是第一次接触本项目，建议从[快速开始](getting-started.md)读起。

## 文档索引

| 文档 | 内容 | 适合人群 |
|---|---|---|
| [快速开始](getting-started.md) | 环境要求、克隆安装、环境变量配置、本地启动 | 所有新用户 |
| [功能特性](features.md) | 视频解析、影视导航、用户系统、管理后台、主题与背景 | 想了解功能的用户 |
| [系统架构](architecture.md) | 双运行时设计、技术栈对比、目录结构、工作原理 | 开发者、贡献者 |
| [API 接口](api.md) | 解析接口、快速接口、导航接口的参数与响应 | 对接 API 的开发者 |
| [本地部署](deployment.md) | PM2、Nginx、Docker 部署，安全建议，故障排除 | 自建服务器的用户 |
| [Cloudflare 部署](cloudflare.md) | Pages + D1 首次部署、Git 自动部署、密钥配置、数据迁移 | 使用云端的用户 |
| [更新日志](changelog.md) | 版本变更记录、贡献指南、许可证与致谢 | 所有人 |

## 按需求快速定位

- **想本地跑起来** → [快速开始](getting-started.md) → [本地部署](deployment.md)
- **想部署到 Cloudflare** → [Cloudflare 部署](cloudflare.md)
- **想用 API 做二次开发** → [API 接口](api.md)
- **想了解代码怎么组织、如何贡献** → [系统架构](architecture.md) → [更新日志](changelog.md#贡献指南)

## 项目概览

AudioVisual 是一个基于 Web 的视频解析平台，提供智能解析、影视导航、用户与 API Key 管理、数据备份等功能。同一套 EJS 模板与业务语义同时支持两种运行时：

- **本地版**：Node.js + Express + sql.js（SQLite）
- **云端版**：Cloudflare Pages Functions + D1

仓库地址：<https://github.com/fantasycat6/AudioVisual>
