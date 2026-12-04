# 更新日志与贡献

> 返回：[文档索引](README.md)

## 更新日志

### 2026-12-04

- ✨ 新增 Cloudflare Pages + D1 部署支持，本地 Node 版与云端版共用模板和业务语义
- ✨ 新增 5 套主题与自定义背景图片，全站 UI 按 CSS 变量设计系统重构
- 🔧 修复 `is_enabled` / `is_admin` 布尔比较、flash 调用、时区格式化与 SQL 参数拼接等问题
- 🔧 完善 `.gitignore`、`.env.example` 与部署文档，提交 `package-lock.json`
- 🔧 用户下拉菜单、返回管理后台按钮、背景壁纸全屏覆盖、静态资源内联等 UI 修复
- 🔧 修复 Cloudflare 边缘探测国内解析接口失败的问题，改为"仅在明确失败时切换接口"

### 2026-04-07

- 🔧 修复登录功能的 Session 保存和 Flash 机制
- 🔧 修复登出时的空值访问错误
- 🔧 优化异步控制流处理
- 🎉 项目达到生产就绪状态

### 2026-04-06

- ✨ 初始版本发布
- ✨ 完成 Python Flask 版本的完整复刻
- ✨ 添加管理后台优化

## 贡献指南

1. Fork 本项目
2. 创建功能分支（`git checkout -b feature/AmazingFeature`）
3. 提交更改（`git commit -m 'Add some AmazingFeature'`）
4. 推送到分支（`git push origin feature/AmazingFeature`）
5. 创建 Pull Request

> 修改 `.ejs` 模板或 `public/` 静态资源后，请执行 `npm run build:cf` 并运行 `npm run test:cf` 验证，再提交。

## 许可证

本项目采用 [MIT](../LICENSE) 许可证。

## 致谢

- 原 Python Flask 版本 AudioVisual 项目
- Express.js 社区
- Bootstrap 团队
