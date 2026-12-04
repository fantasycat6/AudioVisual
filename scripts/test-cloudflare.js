/**
 * Cloudflare Worker 本地模拟测试
 *
 * 使用 sql.js 模拟 D1 绑定，使用 Node 内置 Request/Response 模拟 Fetch 事件，
 * 端到端验证 Worker 路由、鉴权、模板渲染、备份导入导出等核心流程。
 *
 * 用法: node scripts/test-cloudflare.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const esbuild = require('esbuild');
const initSqlJs = require('sql.js');

function makeMockD1(SQL) {
    const db = new SQL.Database();
    function prepare(sql) {
        let params = [];
        const api = {
            bind(...values) {
                params = values;
                return api;
            },
            async all() {
                const result = db.exec(sql, params);
                if (!result.length) return { results: [], success: true };
                const { columns, values } = result[0];
                return {
                    success: true,
                    results: values.map(row => {
                        const obj = {};
                        columns.forEach((col, i) => { obj[col] = row[i]; });
                        return obj;
                    })
                };
            },
            async first() {
                const { results } = await api.all();
                return results[0] || null;
            },
            async run() {
                db.run(sql, params);
                const last = db.exec('SELECT last_insert_rowid() AS id');
                return {
                    success: true,
                    meta: { last_row_id: last.length ? last[0].values[0][0] : null }
                };
            }
        };
        return api;
    }
    return {
        prepare,
        async batch(statements) {
            for (const stmt of statements) await stmt.run();
            return [];
        }
    };
}

function request(url, options = {}) {
    return new Request('https://example.pages.dev' + url, options);
}

async function main() {
    const SQL = await initSqlJs();
    const outfile = path.join(os.tmpdir(), `audiovisual-worker-test-${process.pid}.cjs`);
    await esbuild.build({
        entryPoints: [path.resolve(__dirname, '..', 'worker', 'index.js')],
        outfile,
        bundle: true,
        format: 'cjs',
        platform: 'node',
        target: 'node20',
        logLevel: 'silent'
    });
    const worker = require(outfile);
    const env = {
        DB: makeMockD1(SQL),
        SESSION_SECRET: 'test-secret-for-local-validation',
        ADMIN_USERNAME: 'admin',
        ADMIN_PASSWORD: 'admin123',
        ADMIN_EMAIL: 'admin@example.com'
    };

    let cookie = '';
    function collectCookies(response) {
        const raw = response.headers.getSetCookie ? response.headers.getSetCookie() : [response.headers.get('set-cookie')];
        for (const c of raw) {
            if (!c) continue;
            const name = c.split('=')[0];
            if (/Max-Age=0/i.test(c)) {
                cookie = cookie.split('; ').filter(x => !x.startsWith(name + '=')).join('; ');
            } else {
                const value = c.split(';')[0];
                cookie = cookie.split('; ').filter(x => !x.startsWith(name + '=')).concat(value).join('; ');
            }
        }
    }
    async function call(url, options = {}) {
        const headers = new Headers(options.headers || {});
        if (cookie) headers.set('cookie', cookie);
        const response = await worker.fetch(request(url, { ...options, headers }), env);
        collectCookies(response);
        return response;
    }
    function assert(condition, message) {
        if (!condition) throw new Error('断言失败: ' + message);
        console.log('  ✓ ' + message);
    }

    console.log('1) 初始化：未登录访问首页应跳转登录页');
    let res = await call('/');
    assert(res.status === 302, '首页未登录返回 302');
    assert((res.headers.get('location') || '').startsWith('/login'), '跳转到 /login');

    console.log('2) 注册第一个用户（自动成为管理员）');
    const form = new URLSearchParams({ username: 'tester', email: 'tester@example.com', password: 'secret123', confirm_password: 'secret123' });
    res = await call('/register', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: form
    });
    assert(res.status === 302, '注册成功返回 302');
    assert(cookie.includes('av_session='), '已下发会话 Cookie');

    console.log('3) 登录后访问首页、解析接口列表');
    res = await call('/');
    const html = await res.text();
    assert(res.status === 200, '首页渲染成功');
    if (!html.includes('AudioVisual')) console.log('[调试] 首页 HTML 片段:', html.slice(0, 800));
    assert(html.includes('AudioVisual'), '首页包含站点标题');
    // 环境变量已预创建管理员，因此该注册用户是普通用户
    assert(!html.includes('管理后台'), '普通用户不显示管理员入口');
    res = await call('/admin');
    assert(res.status === 302, '普通用户访问后台被拒绝');

    res = await call('/api/apis');
    const apis = await res.json();
    assert(Array.isArray(apis) && apis.length === 1, `默认仅返回启用的解析接口（${apis.length} 条）`);
    assert(apis[0].name === '冰豆解析', '默认仅启用冰豆解析');
    assert(apis[0].is_enabled === true, 'is_enabled 为布尔值');

    console.log('4) API Key 外部调用');
    res = await call('/profile/api-key/generate', { method: 'POST' });
    const keyResult = await res.json();
    assert(keyResult.success && keyResult.api_key.startsWith('av_'), 'API Key 生成成功');

    const savedCookie = cookie;
    cookie = '';
    res = await call(`/api/apis?api_key=${keyResult.api_key}`, { headers: { accept: 'application/json' } });
    assert(res.status === 200, '通过 API Key 可访问 API');
    res = await call('/api/apis', { headers: { accept: 'application/json' } });
    assert(res.status === 401, '无凭证访问 API 返回 401');
    cookie = savedCookie;

    console.log('5) 外部 smart 解析鉴权');
    res = await call('/api/parse/smart?type=json&video_url=https%3A%2F%2Fexample.com%2Fv.mp4', { headers: { accept: 'application/json' } });
    assert(res.status === 403, '外部 API 缺少 api_key 返回 403');
    res = await call('/api/parse/smart?video_url=https%3A%2F%2Fexample.com%2Fv.mp4', { headers: { accept: 'application/json' } });
    assert(res.status === 200, '内部已登录调用 smart 解析成功');

    console.log('6) 管理员登录与后台页面');
    cookie = '';
    res = await call('/login', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ username: 'admin', password: 'admin123' })
    });
    assert(res.status === 302, '管理员登录成功');
    for (const page of ['/admin', '/admin/users', '/admin/apis', '/admin/drama-sites', '/admin/backup', '/admin/call-logs']) {
        res = await call(page);
        assert(res.status === 200, `${page} 渲染成功`);
    }
    res = await call('/admin/apis/add', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: '测试接口', url: 'https://example.com/?url=' })
    });
    assert((await res.json()).success, '新增解析接口成功');
    res = await call('/admin/apis', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ order: [] }) });
    assert(res.status === 404, 'POST /admin/apis 不存在（reorder 路径独立）');

    console.log('7) 备份创建、列表、下载与导入');
    res = await call('/admin/backup/create');
    const backupResult = await res.json();
    assert(backupResult.success && backupResult.backup.id, 'D1 备份记录创建成功');
    res = await call('/admin/backup/list');
    assert((await res.json()).backups.length === 1, '备份列表返回 1 条记录');
    res = await call(`/admin/backup/download/${backupResult.backup.id}`);
    const backupJson = await res.json();
    assert(backupJson.parse_apis.length === 16, '下载的备份包含 16 条解析接口');

    const formData = new FormData();
    formData.append('mode', 'overwrite');
    formData.append('backup_file', new Blob([JSON.stringify(backupJson)], { type: 'application/json' }), 'backup.json');
    res = await call('/admin/backup/import', { method: 'POST', body: formData });
    const importResult = await res.json();
    assert(importResult.success && importResult.imported.apis === 16, '备份覆盖导入成功');

    console.log('8) 退出登录');
    res = await call('/logout');
    assert(res.status === 302, '退出登录返回 302');
    res = await call('/admin');
    assert(res.status === 302, '退出后访问后台跳转登录页');

    fs.unlinkSync(outfile);
    console.log('\n全部 Cloudflare 模拟测试通过 ✅');
}

main().catch(err => {
    console.error('\n测试失败 ❌', err);
    process.exit(1);
});
