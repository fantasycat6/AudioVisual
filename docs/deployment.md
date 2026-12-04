# 本地部署

本文档介绍将 Node.js 版部署到自建服务器的常用方式。Cloudflare Pages 部署请见 [Cloudflare 部署](cloudflare.md)。

## 使用 PM2 部署

```bash
# 安装 PM2
npm install -g pm2

# 启动应用
pm2 start src/app.js --name "audiovisual-web"

# 保存配置并设置开机自启
pm2 save
pm2 startup
```

## 使用 Nginx 反向代理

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

## Docker 部署（可选）

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY . .
EXPOSE 5000
CMD ["node", "src/app.js"]
```

## 安全建议

1. **修改默认配置**
   - 按需更换默认端口（5000）
   - 设置强 `SESSION_SECRET`（至少 32 位随机字符）
   - 首个注册用户即为管理员，请为其设置强密码
2. **启用 HTTPS**
   - 使用 Nginx 反向代理 + SSL 证书，或使用 Cloudflare 等 CDN
3. **定期维护**
   - 备份 `data/audiovisual.db` 数据库
   - 更新依赖包（`npm update`）
   - 监控 `server.log` 日志文件

## 故障排除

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

本地版使用内存存储 Session，服务器重启后会丢失登录状态。这是简化设计的预期行为；如需跨重启保持登录，可改用数据库或 Redis 存储方案。

### favicon 不显示

模板统一使用根路径 `/favicon.ico`，`src/app.js` 已注册根路径路由。若自建反向代理，请确认根路径请求被正确转发。
