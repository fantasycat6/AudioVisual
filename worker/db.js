/**
 * Cloudflare D1 数据访问层
 * 与 Node 版本 src/db.js 的模型语义保持一致，全部为异步接口。
 */
const bcrypt = require('bcryptjs');
const { chinaNowStr, chinaDateStr } = require('./utils');

let initPromise = null;

async function ensureInit(env) {
    if (!initPromise) {
        initPromise = initialize(env).catch(err => {
            initPromise = null; // 允许下次请求重试
            throw err;
        });
    }
    return initPromise;
}

async function initialize(env) {
    const db = env.DB;
    if (!db) throw new Error('D1 数据库绑定 DB 不存在，请检查 wrangler.toml 配置');

    await db.batch([
        db.prepare(`CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            is_admin INTEGER DEFAULT 0,
            created_at TEXT,
            last_login TEXT,
            api_key TEXT UNIQUE,
            api_key_created_at TEXT
        )`),
        db.prepare(`CREATE TABLE IF NOT EXISTS parse_apis (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            url TEXT NOT NULL,
            is_enabled INTEGER DEFAULT 1,
            sort_order INTEGER DEFAULT 0,
            created_at TEXT
        )`),
        db.prepare(`CREATE TABLE IF NOT EXISTS drama_sites (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            url TEXT NOT NULL,
            description TEXT,
            icon TEXT DEFAULT '🎬',
            is_enabled INTEGER DEFAULT 1,
            sort_order INTEGER DEFAULT 0,
            created_at TEXT
        )`),
        db.prepare(`CREATE TABLE IF NOT EXISTS api_call_logs (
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
        )`),
        db.prepare(`CREATE TABLE IF NOT EXISTS backup_files (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            filename TEXT NOT NULL,
            filepath TEXT NOT NULL,
            file_size INTEGER,
            backup_type TEXT DEFAULT 'full',
            description TEXT,
            created_at TEXT,
            content TEXT
        )`)
    ]);

    // 字段自动迁移（兼容旧版 D1 数据库）
    const info = await db.prepare('PRAGMA table_info(users)').all();
    const cols = (info.results || []).map(row => row.name);
    if (!cols.includes('api_key')) {
        await db.prepare('ALTER TABLE users ADD COLUMN api_key TEXT UNIQUE').run();
    }
    if (!cols.includes('api_key_created_at')) {
        await db.prepare('ALTER TABLE users ADD COLUMN api_key_created_at TEXT').run();
    }
    const backupInfo = await db.prepare('PRAGMA table_info(backup_files)').all();
    if (!(backupInfo.results || []).some(row => row.name === 'content')) {
        await db.prepare('ALTER TABLE backup_files ADD COLUMN content TEXT').run();
    }

    const apiCount = await db.prepare('SELECT COUNT(*) AS c FROM parse_apis').first();
    if (!apiCount || !apiCount.c) {
        for (const api of DEFAULT_APIS) {
            await db.prepare(
                'INSERT INTO parse_apis (name, url, sort_order, is_enabled, created_at) VALUES (?, ?, ?, ?, ?)'
            ).bind(api.name, api.url, api.sort_order, api.is_enabled ? 1 : 0, chinaNowStr()).run();
        }
    }

    const siteCount = await db.prepare('SELECT COUNT(*) AS c FROM drama_sites').first();
    if (!siteCount || !siteCount.c) {
        for (const site of DEFAULT_DRAMA_SITES) {
            await db.prepare(
                'INSERT INTO drama_sites (name, url, description, icon, sort_order, is_enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
            ).bind(site.name, site.url, site.description, site.icon, site.sort_order, site.is_enabled ? 1 : 0, chinaNowStr()).run();
        }
    }

    const userCount = await db.prepare('SELECT COUNT(*) AS c FROM users').first();
    const adminUsername = env.ADMIN_USERNAME || '';
    const adminPassword = env.ADMIN_PASSWORD || '';
    const adminEmail = env.ADMIN_EMAIL || '';
    if ((!userCount || !userCount.c) && adminUsername && adminPassword && adminEmail) {
        await db.prepare(
            'INSERT INTO users (username, email, password_hash, is_admin, created_at) VALUES (?, ?, ?, 1, ?)'
        ).bind(adminUsername, adminEmail, bcrypt.hashSync(adminPassword, 10), chinaNowStr()).run();
    }
}

const DEFAULT_APIS = [
    { name: '虾米视频解析', url: 'https://jx.xmflv.com/?url=', sort_order: 1, is_enabled: false },
    { name: '七七云解析', url: 'https://jx.77flv.cc/?url=', sort_order: 2, is_enabled: false },
    { name: 'Player-JY', url: 'https://jx.playerjy.com/?url=', sort_order: 3, is_enabled: false },
    { name: '789解析', url: 'https://jiexi.789jiexi.icu:4433/?url=', sort_order: 4, is_enabled: false },
    { name: '极速解析', url: 'https://jx.2s0.cn/player/?url=', sort_order: 5, is_enabled: false },
    { name: '冰豆解析', url: 'https://bd.jx.cn/?url=', sort_order: 6, is_enabled: true },
    { name: '973解析', url: 'https://jx.973973.xyz/?url=', sort_order: 7, is_enabled: false },
    { name: 'CK', url: 'https://www.ckplayer.vip/jiexi/?url=', sort_order: 8, is_enabled: false },
    { name: '七哥解析', url: 'https://jx.nnxv.cn/tv.php?url=', sort_order: 9, is_enabled: false },
    { name: '夜幕', url: 'https://www.yemu.xyz/?url=', sort_order: 10, is_enabled: false },
    { name: '盘古', url: 'https://www.pangujiexi.com/jiexi/?url=', sort_order: 11, is_enabled: false },
    { name: 'playm3u8', url: 'https://www.playm3u8.cn/jiexi.php?url=', sort_order: 12, is_enabled: false },
    { name: '芒果TV1', url: 'https://video.isyour.love/player/getplayer?url=', sort_order: 13, is_enabled: false },
    { name: '芒果TV2', url: 'https://im1907.top/?jx=', sort_order: 14, is_enabled: false },
    { name: 'HLS解析', url: 'https://jx.hls.one/?url=', sort_order: 15, is_enabled: false }
];

const DEFAULT_DRAMA_SITES = [
    { name: '影巢movie', url: 'https://www.movie1080.xyz/', description: '高清影视资源，美日韩剧优选', icon: '🎬', sort_order: 1, is_enabled: true },
    { name: '猴影工坊', url: 'https://monkey-flix.com/', description: 'Netflix同步资源，猴影精选', icon: '🐒', sort_order: 2, is_enabled: true },
    { name: '网飞猫', url: 'https://www.ncat21.com/', description: '网飞猫影视，追剧首选', icon: '🐱', sort_order: 3, is_enabled: true }
];

function toUser(row) {
    if (!row) return null;
    return { ...row, is_admin: row.is_admin === 1 };
}

function toApi(row) {
    if (!row) return null;
    return { ...row, is_enabled: row.is_enabled === 1 };
}

function toSite(row) {
    if (!row) return null;
    return { ...row, is_enabled: row.is_enabled === 1 };
}

function toLog(row) {
    return { ...row, success: row.success === 1 };
}

function createModels(env) {
    const db = env.DB;

    const all = async (sql, params = []) => {
        const result = await db.prepare(sql).bind(...params).all();
        return result.results || [];
    };
    const first = async (sql, params = []) => db.prepare(sql).bind(...params).first();
    const run = async (sql, params = []) => db.prepare(sql).bind(...params).run();

    const UserModel = {
        async create(username, email, password, isAdmin = false) {
            const info = await run(
                'INSERT INTO users (username, email, password_hash, is_admin, created_at) VALUES (?, ?, ?, ?, ?)',
                [username, email, bcrypt.hashSync(password, 10), isAdmin ? 1 : 0, chinaNowStr()]
            );
            return this.findById(info.meta?.last_row_id);
        },
        async findById(id) {
            return toUser(await first('SELECT * FROM users WHERE id = ?', [id]));
        },
        async findByUsername(username) {
            return toUser(await first('SELECT * FROM users WHERE username = ?', [username]));
        },
        async findByEmail(email) {
            return toUser(await first('SELECT * FROM users WHERE email = ?', [email]));
        },
        async findByUsernameOrEmail(value) {
            return toUser(await first('SELECT * FROM users WHERE username = ? OR email = ?', [value, value]));
        },
        async findByApiKey(key) {
            if (!key) return null;
            return toUser(await first('SELECT * FROM users WHERE api_key = ?', [key]));
        },
        verifyPassword(user, password) {
            if (!user || !user.password_hash) return false;
            return bcrypt.compareSync(password, user.password_hash);
        },
        async updateLastLogin(id) {
            return run('UPDATE users SET last_login = ? WHERE id = ?', [chinaNowStr(), id]);
        },
        async updatePassword(id, password) {
            return run('UPDATE users SET password_hash = ? WHERE id = ?', [bcrypt.hashSync(password, 10), id]);
        },
        async updateEmail(id, email) {
            return run('UPDATE users SET email = ? WHERE id = ?', [email, id]);
        },
        async generateApiKey(id) {
            const bytes = new Uint8Array(32);
            crypto.getRandomValues(bytes);
            const key = 'av_' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
            await run('UPDATE users SET api_key = ?, api_key_created_at = ? WHERE id = ?', [key, chinaNowStr(), id]);
            return key;
        },
        async revokeApiKey(id) {
            return run('UPDATE users SET api_key = NULL, api_key_created_at = NULL WHERE id = ?', [id]);
        },
        async findAll() {
            return (await all('SELECT * FROM users ORDER BY id ASC')).map(toUser);
        },
        async toggleAdmin(id) {
            await run('UPDATE users SET is_admin = CASE WHEN is_admin = 1 THEN 0 ELSE 1 END WHERE id = ?', [id]);
            return this.findById(id);
        },
        async delete(id) {
            await run('DELETE FROM api_call_logs WHERE user_id = ?', [id]);
            return run('DELETE FROM users WHERE id = ?', [id]);
        },
        async count() {
            const row = await first('SELECT COUNT(*) AS c FROM users');
            return row?.c || 0;
        }
    };

    const ParseAPI = {
        async create(name, url, sortOrder = 0, isEnabled = true) {
            const info = await run(
                'INSERT INTO parse_apis (name, url, sort_order, is_enabled, created_at) VALUES (?, ?, ?, ?, ?)',
                [name, url, sortOrder, isEnabled ? 1 : 0, chinaNowStr()]
            );
            return this.findById(info.meta?.last_row_id);
        },
        async createWithId(id, name, url, sortOrder = 0, isEnabled = true) {
            try {
                const info = await run(
                    'INSERT INTO parse_apis (id, name, url, sort_order, is_enabled, created_at) VALUES (?, ?, ?, ?, ?, ?)',
                    [id, name, url, sortOrder, isEnabled ? 1 : 0, chinaNowStr()]
                );
                return this.findById(info.meta?.last_row_id || id);
            } catch {
                return this.create(name, url, sortOrder, isEnabled);
            }
        },
        async findById(id) {
            return toApi(await first('SELECT * FROM parse_apis WHERE id = ?', [id]));
        },
        async findAllEnabled() {
            return (await all('SELECT * FROM parse_apis WHERE is_enabled = 1 ORDER BY sort_order')).map(toApi);
        },
        async findAll() {
            return (await all('SELECT * FROM parse_apis ORDER BY sort_order')).map(toApi);
        },
        async update(id, data) {
            const fields = [];
            const values = [];
            if (data.name !== undefined) { fields.push('name = ?'); values.push(data.name); }
            if (data.url !== undefined) { fields.push('url = ?'); values.push(data.url); }
            if (data.is_enabled !== undefined) { fields.push('is_enabled = ?'); values.push(data.is_enabled ? 1 : 0); }
            if (data.sort_order !== undefined) { fields.push('sort_order = ?'); values.push(data.sort_order); }
            if (fields.length) {
                values.push(id);
                await run(`UPDATE parse_apis SET ${fields.join(', ')} WHERE id = ?`, values);
            }
            return this.findById(id);
        },
        async toggle(id) {
            await run('UPDATE parse_apis SET is_enabled = CASE WHEN is_enabled = 1 THEN 0 ELSE 1 END WHERE id = ?', [id]);
            return this.findById(id);
        },
        async delete(id) {
            return run('DELETE FROM parse_apis WHERE id = ?', [id]);
        },
        async reorder(orderList) {
            for (let i = 0; i < orderList.length; i++) {
                await run('UPDATE parse_apis SET sort_order = ? WHERE id = ?', [i + 1, orderList[i]]);
            }
        },
        async getMaxSortOrder() {
            const row = await first('SELECT MAX(sort_order) AS m FROM parse_apis');
            return row?.m || 0;
        },
        async count() {
            const row = await first('SELECT COUNT(*) AS c FROM parse_apis');
            return row?.c || 0;
        },
        async deleteAll() {
            return run('DELETE FROM parse_apis');
        }
    };

    const DramaSite = {
        async create(name, url, description = '', icon = '🎬', sortOrder = 0, isEnabled = true) {
            const info = await run(
                'INSERT INTO drama_sites (name, url, description, icon, sort_order, is_enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
                [name, url, description, icon, sortOrder, isEnabled ? 1 : 0, chinaNowStr()]
            );
            return this.findById(info.meta?.last_row_id);
        },
        async createWithId(id, name, url, description = '', icon = '🎬', sortOrder = 0, isEnabled = true) {
            try {
                const info = await run(
                    'INSERT INTO drama_sites (id, name, url, description, icon, sort_order, is_enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                    [id, name, url, description, icon, sortOrder, isEnabled ? 1 : 0, chinaNowStr()]
                );
                return this.findById(info.meta?.last_row_id || id);
            } catch {
                return this.create(name, url, description, icon, sortOrder, isEnabled);
            }
        },
        async findById(id) {
            return toSite(await first('SELECT * FROM drama_sites WHERE id = ?', [id]));
        },
        async findAllEnabled() {
            return (await all('SELECT * FROM drama_sites WHERE is_enabled = 1 ORDER BY sort_order')).map(toSite);
        },
        async findAll() {
            return (await all('SELECT * FROM drama_sites ORDER BY sort_order')).map(toSite);
        },
        async update(id, data) {
            const fields = [];
            const values = [];
            for (const key of ['name', 'url', 'description', 'icon']) {
                if (data[key] !== undefined) { fields.push(`${key} = ?`); values.push(data[key]); }
            }
            if (data.is_enabled !== undefined) { fields.push('is_enabled = ?'); values.push(data.is_enabled ? 1 : 0); }
            if (fields.length) {
                values.push(id);
                await run(`UPDATE drama_sites SET ${fields.join(', ')} WHERE id = ?`, values);
            }
            return this.findById(id);
        },
        async toggle(id) {
            await run('UPDATE drama_sites SET is_enabled = CASE WHEN is_enabled = 1 THEN 0 ELSE 1 END WHERE id = ?', [id]);
            return this.findById(id);
        },
        async delete(id) {
            return run('DELETE FROM drama_sites WHERE id = ?', [id]);
        },
        async getMaxSortOrder() {
            const row = await first('SELECT MAX(sort_order) AS m FROM drama_sites');
            return row?.m || 0;
        },
        async count() {
            const row = await first('SELECT COUNT(*) AS c FROM drama_sites');
            return row?.c || 0;
        },
        async deleteAll() {
            return run('DELETE FROM drama_sites');
        }
    };

    const APICallLog = {
        async create(data) {
            const info = await run(
                `INSERT INTO api_call_logs
                 (user_id, api_type, video_url, success, api_id, api_name, error_message, response_time_ms, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    data.user_id ?? null, data.api_type, data.video_url, data.success ? 1 : 0,
                    data.api_id ?? null, data.api_name ?? null, data.error_message ?? null,
                    data.response_time_ms ?? null, chinaNowStr()
                ]
            );
            return { id: info.meta?.last_row_id };
        },
        async findAll(limit = 100) {
            return (await all(
                `SELECT l.*, u.username AS user_username, u.email AS user_email
                 FROM api_call_logs l LEFT JOIN users u ON l.user_id = u.id
                 ORDER BY l.created_at DESC LIMIT ?`, [limit]
            )).map(toLog);
        },
        async findWithFilters(limit = 100, page = 1, status = null, apiType = null) {
            const conditions = [];
            const params = [];
            if (status === 'success' || status === 'error') {
                conditions.push('l.success = ?');
                params.push(status === 'success' ? 1 : 0);
            }
            if (apiType && apiType !== 'all') {
                conditions.push('l.api_type = ?');
                params.push(apiType);
            }
            const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
            params.push(limit, Math.max(0, (page - 1) * limit));
            return (await all(
                `SELECT l.*, u.username AS user_username, u.email AS user_email
                 FROM api_call_logs l LEFT JOIN users u ON l.user_id = u.id
                 ${where} ORDER BY l.created_at DESC LIMIT ? OFFSET ?`, params
            )).map(toLog);
        },
        async countWithFilters(status = null, apiType = null) {
            const conditions = [];
            const params = [];
            if (status === 'success' || status === 'error') {
                conditions.push('success = ?');
                params.push(status === 'success' ? 1 : 0);
            }
            if (apiType && apiType !== 'all') {
                conditions.push('api_type = ?');
                params.push(apiType);
            }
            const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
            const row = await first(`SELECT COUNT(*) AS c FROM api_call_logs ${where}`, params);
            return row?.c || 0;
        },
        async findByUser(userId, limit = 50) {
            return (await all(
                `SELECT l.*, u.username AS user_username, u.email AS user_email
                 FROM api_call_logs l LEFT JOIN users u ON l.user_id = u.id
                 WHERE l.user_id = ? ORDER BY l.created_at DESC LIMIT ?`, [userId, limit]
            )).map(toLog);
        },
        async count() {
            return (await first('SELECT COUNT(*) AS c FROM api_call_logs'))?.c || 0;
        },
        async countSuccess() {
            return (await first('SELECT COUNT(*) AS c FROM api_call_logs WHERE success = 1'))?.c || 0;
        },
        async countToday() {
            return (await first('SELECT COUNT(*) AS c FROM api_call_logs WHERE substr(created_at, 1, 10) = ?', [chinaDateStr()]))?.c || 0;
        },
        async countTodayActiveUsers() {
            return (await first(
                'SELECT COUNT(DISTINCT user_id) AS c FROM api_call_logs WHERE substr(created_at, 1, 10) = ? AND user_id IS NOT NULL',
                [chinaDateStr()]
            ))?.c || 0;
        },
        async getAvgResponseTime() {
            return (await first('SELECT AVG(response_time_ms) AS c FROM api_call_logs WHERE response_time_ms IS NOT NULL'))?.c || 0;
        },
        async getLast24HoursTrend() {
            const hours = [];
            const counts = [];
            // created_at 以中国本地时间字符串存储，直接在 UTC+8 时间轴上生成小时桶
            const shifted = new Date(Date.now() + 8 * 60 * 60 * 1000);
            const hourStart = new Date(shifted);
            hourStart.setUTCMinutes(0, 0, 0);
            for (let i = 23; i >= 0; i--) {
                const start = new Date(hourStart.getTime() - i * 3600000);
                const end = new Date(start.getTime() + 3600000);
                const p = n => String(n).padStart(2, '0');
                const startStr = `${start.getUTCFullYear()}-${p(start.getUTCMonth() + 1)}-${p(start.getUTCDate())} ${p(start.getUTCHours())}:00:00`;
                const endStr = `${end.getUTCFullYear()}-${p(end.getUTCMonth() + 1)}-${p(end.getUTCDate())} ${p(end.getUTCHours())}:00:00`;
                hours.push(`${p(start.getUTCHours())}:00`);
                const row = await first(
                    'SELECT COUNT(*) AS c FROM api_call_logs WHERE created_at >= ? AND created_at < ?',
                    [startStr, endStr]
                );
                counts.push(row?.c || 0);
            }
            return { hours, counts };
        },
        async getApiStats(limit = 10) {
            return await all(
                'SELECT api_name, COUNT(*) AS count FROM api_call_logs WHERE api_name IS NOT NULL GROUP BY api_name ORDER BY count DESC LIMIT ?',
                [limit]
            );
        }
    };

    const BackupFile = {
        async create(filename, filepath, fileSize, backupType = 'full', description = '', content = null) {
            const info = await run(
                'INSERT INTO backup_files (filename, filepath, file_size, backup_type, description, created_at, content) VALUES (?, ?, ?, ?, ?, ?, ?)',
                [filename, filepath, fileSize, backupType, description, chinaNowStr(), content]
            );
            return this.findById(info.meta?.last_row_id);
        },
        async findById(id) {
            return first('SELECT * FROM backup_files WHERE id = ?', [id]);
        },
        async findAll() {
            return all('SELECT * FROM backup_files ORDER BY created_at DESC');
        },
        async delete(id) {
            return run('DELETE FROM backup_files WHERE id = ?', [id]);
        }
    };

    return { UserModel, ParseAPI, DramaSite, APICallLog, BackupFile };
}

module.exports = { ensureInit, createModels, DEFAULT_APIS, DEFAULT_DRAMA_SITES };
