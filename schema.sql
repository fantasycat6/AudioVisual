-- AudioVisual Cloudflare D1 数据库结构
-- Worker 首次请求会自动建表并写入默认数据；此文件仅用于手动初始化或检查 schema。

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    is_admin INTEGER DEFAULT 0,
    created_at TEXT,
    last_login TEXT,
    api_key TEXT UNIQUE,
    api_key_created_at TEXT
);

CREATE TABLE IF NOT EXISTS parse_apis (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    is_enabled INTEGER DEFAULT 1,
    sort_order INTEGER DEFAULT 0,
    created_at TEXT
);

CREATE TABLE IF NOT EXISTS drama_sites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    description TEXT,
    icon TEXT DEFAULT '🎬',
    is_enabled INTEGER DEFAULT 1,
    sort_order INTEGER DEFAULT 0,
    created_at TEXT
);

CREATE TABLE IF NOT EXISTS api_call_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    api_type TEXT NOT NULL,
    video_url TEXT NOT NULL,
    success INTEGER DEFAULT 1,
    api_id INTEGER,
    api_name TEXT,
    error_message TEXT,
    response_time_ms INTEGER,
    created_at TEXT
);

-- 与 Node 版本相比，D1 版增加 content 字段，把备份 JSON 直接存进数据库
-- （Workers 运行时没有文件系统，无法写 backup/ 目录）
CREATE TABLE IF NOT EXISTS backup_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    filename TEXT NOT NULL,
    filepath TEXT NOT NULL,
    file_size INTEGER,
    backup_type TEXT DEFAULT 'full',
    description TEXT,
    created_at TEXT,
    content TEXT
);

CREATE INDEX IF NOT EXISTS idx_logs_created_at ON api_call_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_logs_user_id ON api_call_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_logs_api_type ON api_call_logs(api_type);
