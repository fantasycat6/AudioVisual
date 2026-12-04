# API 接口文档

所有接口均支持两种认证方式：

- **会话认证**：浏览器登录后携带会话 Cookie（首页、个人中心等页面内调用）。
- **API Key 认证**：在请求中带 `api_key` 参数，例如 `?api_key=av_xxx`。可在「个人中心 → API Key」生成与撤销。

> 认证失败时：带 `Accept: application/json` 的请求返回 `401` / `403` JSON；普通浏览器请求会重定向到 `/login`。

## 智能解析

```http
GET /api/parse/smart?video_url={url}&api_key={your_key}
```

### 参数

| 参数 | 必填 | 说明 |
|---|---|---|
| `video_url` | 是 | 视频链接地址 |
| `api_key` | 外部调用必填 | 用户 API Key；已登录会话可省略 |
| `type` | 否 | `json`（默认）返回 JSON；`video` 返回可直接嵌入 iframe 的播放器页面 |
| `api_id` | 否 | 指定解析接口 ID；不指定则按接口顺序尝试 |
| `max_retries` | 否 | 最多尝试的接口数，1–15，默认 3 |

### 响应（type=json）

```json
{
  "success": true,
  "message": "使用 冰豆解析 解析成功",
  "parse_url": "https://bd.jx.cn/?url=https%3A%2F%2Fexample.com%2Fvideo",
  "api_id": 6,
  "api_name": "冰豆解析",
  "next_api_id": 6,
  "tried_apis": [
    { "id": 6, "name": "冰豆解析", "url": "https://bd.jx.cn/?url=", "index": 0 }
  ]
}
```

失败时返回：

```json
{ "success": false, "message": "解析失败，已尝试接口：...", "error": "..." }
```

`type=video` 用于播放器 iframe：成功时返回 HTML 播放页，失败时返回带错误提示的 HTML 页面。

> **自动切换**：前端按顺序逐个尝试解析接口，某个接口解析失败会自动切换到 `next_api_id` 指向的下一个接口，全部失败后才提示失败。

## 快速获取接口列表

```http
GET /api/parse/quick?api_key={your_key}
```

```json
{
  "success": true,
  "message": "找到 1 个可用解析接口",
  "apis": [
    { "id": 6, "name": "冰豆解析", "url": "https://bd.jx.cn/?url=", "is_enabled": true, "sort_order": 6 }
  ]
}
```

## 获取解析接口列表

```http
GET /api/apis?api_key={your_key}
```

返回当前启用的接口数组（仅 `is_enabled: true`）：

```json
[
  { "id": 6, "name": "冰豆解析", "url": "https://bd.jx.cn/?url=", "is_enabled": true, "sort_order": 6 }
]
```

## 获取影视导航

```http
GET /api/drama-sites?api_key={your_key}
```

```json
[
  {
    "id": 1,
    "name": "影巢movie",
    "url": "https://www.movie1080.xyz/",
    "description": "高清影视资源，美日韩剧优选",
    "icon": "🎬",
    "is_enabled": true,
    "sort_order": 1
  }
]
```

## 使用建议

- 外部程序调用请在「个人中心」生成 API Key，并妥善保管；泄露后及时撤销重新生成。
- 解析接口的可用性取决于目标站点，接口列表由管理员在后台维护，默认仅启用「冰豆解析」。
- 每次调用（含失败）都会记入调用日志，可在「管理后台 → 调用记录」查看成功率与平均响应时间。
