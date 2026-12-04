/**
 * AudioVisual Web - Cloudflare Pages Functions 入口
 *
 * 与 Express 版本功能一致，但完全运行在 Workers 运行时：
 * - D1 替代 sql.js 文件数据库
 * - 签名 Cookie 替代 express-session
 * - 构建期预编译 EJS 模板（Workers 禁止运行时编译）
 * - fetch 替代 axios，FormData 替代 multer
 */
const { ensureInit, createModels } = require('./db');
const {
    readSession, createSessionCookie, clearSessionCookie,
    readFlash, createFlashCookie, clearFlashCookie
} = require('./session');
const {
    chinaNow, chinaNowStr, chinaFileStamp, formatChinaTime,
    parseBody, wantsJson, toBool
} = require('./utils');
const { render } = require('./templates.generated');
const { getInlineAsset } = require('./static.generated');

const routes = [];

function compilePattern(pattern) {
    const keys = [];
    const source = pattern.replace(/:([A-Za-z_]\w*)/g, (_, key) => {
        keys.push(key);
        return '([^/]+)';
    });
    return { regex: new RegExp(`^${source}/?$`), keys };
}

function route(method, pattern, ...handlers) {
    routes.push({ method, ...compilePattern(pattern), handlers });
}

function attachCookies(response, cookies) {
    if (!cookies.length) return response;
    const headers = new Headers(response.headers);
    for (const cookie of cookies) headers.append('Set-Cookie', cookie);
    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers
    });
}

function isResponse(value) {
    return value instanceof Response;
}

function safeNext(value) {
    if (!value || typeof value !== 'string') return '/';
    if (!value.startsWith('/') || value.startsWith('//')) return '/';
    if (value.startsWith('/api/')) return '/';
    return value;
}

function formatFileSize(bytes) {
    if (!bytes) return '未知';
    const units = ['B', 'KB', 'MB', 'GB'];
    let size = bytes;
    let idx = 0;
    while (size >= 1024 && idx < units.length - 1) { size /= 1024; idx++; }
    return `${size.toFixed(1)} ${units[idx]}`;
}

// ============================================================
// 中间件
// ============================================================

async function loadUser(ctx) {
    if (ctx.user !== undefined) return ctx.user;
    const session = await readSession(ctx.request, ctx.secret);
    ctx.user = session ? await ctx.models.UserModel.findById(session.uid) : null;
    return ctx.user;
}

async function requireLogin(ctx) {
    const user = await loadUser(ctx);
    if (user) {
        ctx.isApiMode = false;
        return null;
    }
    if (wantsJson(ctx.request) || !ctx.wantsHtml) {
        return ctx.json({ error: 'Unauthorized', message: '请先登录' }, 401);
    }
    return ctx.redirect(`/login?next=${encodeURIComponent(ctx.path + ctx.url.search)}`);
}

function extractApiKey(ctx) {
    const fromQuery = ctx.url.searchParams.get('api_key');
    if (fromQuery) return fromQuery;
    const headerKey = ctx.request.headers.get('x-api-key');
    if (headerKey) return headerKey;
    const auth = ctx.request.headers.get('authorization') || '';
    if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
    return '';
}

function hasApiCredential(ctx) {
    return ctx.url.searchParams.has('api_key') ||
        !!ctx.request.headers.get('x-api-key') ||
        (ctx.request.headers.get('authorization') || '').startsWith('Bearer ');
}

async function requireApiOrLogin(ctx) {
    const user = await loadUser(ctx);
    if (user) {
        ctx.isApiMode = false;
        return null;
    }
    if (hasApiCredential(ctx)) {
        const apiKey = extractApiKey(ctx);
        const keyUser = apiKey ? await ctx.models.UserModel.findByApiKey(apiKey) : null;
        if (!keyUser) {
            if (ctx.wantsHtml) return ctx.html('<h1>403 Forbidden</h1><p>无效的 API Key</p>', 403);
            return ctx.json({ error: 'Forbidden', message: '无效的 API Key' }, 403);
        }
        ctx.user = keyUser;
        ctx.isApiMode = true;
        return null;
    }
    if (ctx.wantsHtml) return ctx.redirect(`/login?next=${encodeURIComponent(ctx.path + ctx.url.search)}`);
    return ctx.json({ error: 'Unauthorized', message: '请先登录' }, 401);
}

const FORBIDDEN_PAGE = `<!DOCTYPE html><html><head><title>403 Forbidden</title></head>
<body style="background:#111;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
<div style="text-align:center;"><h1 style="font-size:72px;margin:0;">403</h1><p style="font-size:18px;">Forbidden</p></div>
</body></html>`;

async function smartParseAuth(ctx) {
    const type = ctx.url.searchParams.get('type');
    const isExternal = type === 'json' || type === 'video';
    if (isExternal) {
        const key = ctx.url.searchParams.get('api_key');
        const user = key ? await ctx.models.UserModel.findByApiKey(key) : null;
        if (!user) return ctx.html(FORBIDDEN_PAGE, 403);
        ctx.user = user;
        ctx.isApiMode = true;
        return null;
    }
    const user = await loadUser(ctx);
    if (user) {
        ctx.isApiMode = false;
        // 内部请求默认按 json 处理
        if (!ctx.url.searchParams.has('type')) ctx.url.searchParams.set('type', 'json');
        return null;
    }
    return ctx.redirect(`/login?next=${encodeURIComponent(ctx.path + ctx.url.search)}`);
}

async function requireAdmin(ctx) {
    if (!ctx.user || !ctx.user.is_admin) {
        if (ctx.wantsHtml) {
            await ctx.setFlash('error', '需要管理员权限');
            return ctx.redirect('/');
        }
        return ctx.json({ error: 'Forbidden', message: '需要管理员权限' }, 403);
    }
    return null;
}

// ============================================================
// 路由实现
// ============================================================

// ---------- 登录 / 注册 / 登出 ----------

route('GET', '/login', async ctx => {
    const user = await loadUser(ctx);
    if (user) return ctx.redirect('/');
    const flash = await ctx.consumeFlash();
    return ctx.render('auth/login', {
        error: flash?.type === 'error' ? flash.message : null,
        success: flash?.type === 'success' ? flash.message : null,
        next: ctx.url.searchParams.get('next') || '',
        layout: false,
        flash: null
    });
});

route('POST', '/login', async ctx => {
    const body = await ctx.getBody();
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    if (!username || !password) {
        const message = !username ? '请输入用户名或邮箱' : '请输入密码';
        if (wantsJson(ctx.request)) return ctx.json({ success: false, message }, 400);
        await ctx.setFlash('error', message);
        return ctx.redirect('/login');
    }

    const user = await ctx.models.UserModel.findByUsernameOrEmail(username);
    if (!user || !ctx.models.UserModel.verifyPassword(user, password)) {
        if (wantsJson(ctx.request)) return ctx.json({ success: false, message: '用户名或密码错误' }, 401);
        await ctx.setFlash('error', '用户名或密码错误');
        return ctx.redirect('/login');
    }

    await ctx.models.UserModel.updateLastLogin(user.id);
    ctx.cookies.push(await createSessionCookie(user.id, !!body.remember, ctx.secret));
    const next = safeNext(body.next);
    if (wantsJson(ctx.request)) return ctx.json({ success: true, redirect: next });
    return ctx.redirect(next);
});

route('GET', '/register', async ctx => {
    const user = await loadUser(ctx);
    if (user) return ctx.redirect('/');
    const flash = await ctx.consumeFlash();
    return ctx.render('auth/register', {
        error: flash?.type === 'error' ? flash.message : null,
        flash: null,
        layout: false
    });
});

route('POST', '/register', async ctx => {
    const body = await ctx.getBody();
    const username = String(body.username || '').trim();
    const email = String(body.email || '').trim();
    const password = String(body.password || '');

    let message = '';
    if (username.length < 2 || username.length > 20) message = '用户名需要2-20个字符';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) message = '请输入有效的邮箱地址';
    else if (password.length < 6) message = '密码至少需要6个字符';
    else if (body.confirm_password !== password) message = '两次输入的密码不一致';

    if (!message && await ctx.models.UserModel.findByUsername(username)) message = '用户名已被占用';
    if (!message && await ctx.models.UserModel.findByEmail(email)) message = '邮箱已被注册';

    if (message) {
        if (wantsJson(ctx.request)) return ctx.json({ success: false, message }, 400);
        await ctx.setFlash('error', message);
        return ctx.redirect('/register');
    }

    const isFirstUser = (await ctx.models.UserModel.count()) === 0;
    const isAdminUser = isFirstUser ||
        (ctx.env.ADMIN_USERNAME && username === ctx.env.ADMIN_USERNAME) ||
        (ctx.env.ADMIN_EMAIL && email === ctx.env.ADMIN_EMAIL);

    const user = await ctx.models.UserModel.create(username, email, password, !!isAdminUser);
    ctx.cookies.push(await createSessionCookie(user.id, true, ctx.secret));
    if (wantsJson(ctx.request)) {
        return ctx.json({ success: true, message: '注册成功，请登录', redirect: '/' });
    }
    await ctx.setFlash('success', '注册成功，欢迎加入！');
    return ctx.redirect('/');
});

async function logout(ctx) {
    ctx.cookies.push(clearSessionCookie());
    if (ctx.method === 'POST' && wantsJson(ctx.request)) {
        return ctx.json({ success: true, redirect: '/login' });
    }
    return ctx.redirect('/login');
}
route('GET', '/logout', logout);
route('POST', '/logout', logout);

// ---------- 前台页面 / API ----------

route('GET', '/', requireApiOrLogin, async ctx => {
    const apis = await ctx.models.ParseAPI.findAllEnabled();
    return ctx.render('main/index', {
        apis, user: ctx.user, formatChinaTime, currentPage: 'home'
    });
});

route('GET', '/drama', requireApiOrLogin, async ctx => {
    const sites = await ctx.models.DramaSite.findAllEnabled();
    return ctx.render('main/drama', { sites, user: ctx.user, currentPage: 'drama' });
});

route('GET', '/api/apis', requireApiOrLogin, async ctx => {
    const apis = await ctx.models.ParseAPI.findAllEnabled();
    return ctx.json(apis.map(api => ({
        id: api.id, name: api.name, url: api.url,
        is_enabled: !!api.is_enabled, sort_order: api.sort_order
    })));
});

route('GET', '/api/drama-sites', requireApiOrLogin, async ctx => {
    const sites = await ctx.models.DramaSite.findAllEnabled();
    return ctx.json(sites.map(site => ({
        id: site.id, name: site.name, url: site.url, description: site.description,
        icon: site.icon, is_enabled: !!site.is_enabled, sort_order: site.sort_order
    })));
});

const ERROR_PAGE_STYLE = 'background:#111;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;';

route('GET', '/api/parse/smart', smartParseAuth, async ctx => {
    const videoUrl = ctx.url.searchParams.get('video_url');
    const type = ctx.url.searchParams.get('type') || 'json';
    const apiId = parseInt(ctx.url.searchParams.get('api_id'), 10);
    const maxRetries = Math.min(Math.max(parseInt(ctx.url.searchParams.get('max_retries'), 10) || 3, 1), 15);

    const fail = (status, title, detail) => {
        if (type === 'video') {
            return ctx.html(`<html><body style="${ERROR_PAGE_STYLE}"><div style="text-align:center;"><h2>${title}</h2><p>${detail}</p></div></body></html>`, status);
        }
        return ctx.json({ success: false, message: detail, error: title }, status);
    };

    if (!videoUrl) return fail(400, '❌ 缺少参数', '请提供 video_url 参数');

    const apis = await ctx.models.ParseAPI.findAllEnabled();
    if (!apis.length) return fail(404, '❌ 暂无可用解析接口', '暂无可用的解析接口');

    let startIndex = 0;
    if (!Number.isNaN(apiId)) {
        const idx = apis.findIndex(api => api.id === apiId);
        if (idx !== -1) startIndex = idx;
    }

    const startTime = Date.now();
    const triedApis = [];
    const probeErrors = [];
    let successApi = null;

    for (let i = 0; i < Math.min(maxRetries, apis.length); i++) {
        const idx = (startIndex + i) % apis.length;
        const api = apis[idx];
        triedApis.push({ id: api.id, name: api.name, url: api.url, index: idx });
        try {
            // 直接探测解析地址本身，避免首页可达但解析失败被误判为成功
            const baseUrl = api.url.startsWith('http') ? api.url : 'https://' + api.url;
            const probeUrl = baseUrl + encodeURIComponent(videoUrl);
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 5000);
            let response;
            try {
                response = await fetch(probeUrl, {
                    method: 'GET',
                    redirect: 'follow',
                    signal: controller.signal,
                    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AudioVisual/1.0)' }
                });
            } finally {
                clearTimeout(timer);
            }
            // Cloudflare 边缘节点访问国内解析接口常受网络限制（5xx / Invalid URL string / 超时），
            // 但真正加载解析页的是用户浏览器，其网络环境与边缘节点不同。
            // 因此只有接口「明确返回失败内容」才判定不可用并切换；网络层探测失败一律信任接口配置放行。
            const body = (await response.text()).slice(0, 2000);
            const explicitFail = /解析失败|播放地址获取失败|视频不存在|video not found|该视频不存在|资源不存在/i.test(body);
            if (!explicitFail) {
                successApi = api;
                break;
            }
            probeErrors.push(`${api.name}: 接口明确返回失败(${body.slice(0, 80)})`);
            console.log(`[解析] 接口 ${api.name} 明确返回失败`);
        } catch (error) {
            // 边缘探测失败（网络/超时/Invalid URL）不代表用户浏览器无法解析，信任接口放行
            probeErrors.push(`${api.name}: 边缘探测失败(${error.name} ${error.message})，已信任放行`);
            successApi = api;
            break;
        }
    }

    const responseTimeMs = Date.now() - startTime;
    try {
        await ctx.models.APICallLog.create({
            user_id: ctx.user?.id || null,
            api_type: 'smart_parse',
            video_url: videoUrl.substring(0, 200),
            success: !!successApi,
            api_id: successApi?.id || null,
            api_name: successApi?.name || 'unknown',
            error_message: successApi ? '' : probeErrors.join(' | ') || 'All parse APIs failed',
            response_time_ms: responseTimeMs
        });
    } catch (error) {
        console.error('日志记录失败:', error);
    }

    const nextIndex = (startIndex + triedApis.length) % apis.length;
    const nextApiId = apis[nextIndex]?.id;

    if (!successApi) {
        const names = triedApis.map(a => a.name).join('、');
        return fail(503, '❌ 解析失败', `已尝试接口：${names}。请检查视频链接或稍后重试`);
    }

    const parseUrl = successApi.url + encodeURIComponent(videoUrl);
    if (type === 'video') {
        return ctx.render('main/smart_player', {
            parse_url: parseUrl, video_url: videoUrl, api: successApi,
            all_apis: apis, next_api_id: nextApiId, isApiMode: ctx.isApiMode,
            formatChinaTime
        });
    }
    return ctx.json({
        success: true,
        message: `使用 ${successApi.name} 解析成功`,
        parse_url: parseUrl,
        api_id: successApi.id,
        api_name: successApi.name,
        next_api_id: nextApiId,
        tried_apis: triedApis
    });
});

route('GET', '/api/parse/quick', requireApiOrLogin, async ctx => {
    const startTime = Date.now();
    const apis = await ctx.models.ParseAPI.findAllEnabled();
    try {
        await ctx.models.APICallLog.create({
            user_id: ctx.user?.id,
            api_type: 'quick_parse',
            video_url: 'quick_api_list',
            success: true,
            response_time_ms: Date.now() - startTime
        });
    } catch (error) {
        console.error('日志记录失败:', error);
    }
    return ctx.json({
        success: true,
        message: `找到 ${apis.length} 个可用解析接口`,
        apis: apis.map(api => ({
            id: api.id, name: api.name, url: api.url,
            is_enabled: !!api.is_enabled, sort_order: api.sort_order
        }))
    });
});

route('GET', '/api-docs', requireApiOrLogin, async ctx => {
    const { APICallLog, ParseAPI, DramaSite } = ctx.models;
    const apis = await ParseAPI.findAllEnabled();
    const total = await APICallLog.count();
    const success = await APICallLog.countSuccess();
    return ctx.render('main/api_docs', {
        apis,
        total_api_calls: total,
        today_active_users: await APICallLog.countTodayActiveUsers(),
        success_rate: total > 0 ? (success / total * 100).toFixed(2) : 0,
        avg_response_time: Math.round(await APICallLog.getAvgResponseTime()),
        api_count: apis.length,
        drama_site_count: await DramaSite.count(),
        user: ctx.user,
        formatChinaTime,
        currentPage: 'api-docs'
    });
});

route('GET', '/profile', requireApiOrLogin, async ctx => {
    const logs = await ctx.models.APICallLog.findByUser(ctx.user.id, 20);
    return ctx.render('main/profile', { user: ctx.user, logs, formatChinaTime });
});

route('POST', '/profile/change-password', requireApiOrLogin, async ctx => {
    const body = await ctx.getBody();
    const oldPassword = String(body.old_password || '');
    const newPassword = String(body.new_password || '');
    if (!oldPassword || !newPassword) return ctx.json({ success: false, message: '旧密码和新密码不能为空' }, 400);
    if (newPassword.length < 6) return ctx.json({ success: false, message: '新密码至少需要6个字符' }, 400);
    if (!ctx.models.UserModel.verifyPassword(ctx.user, oldPassword)) {
        return ctx.json({ success: false, message: '旧密码错误' }, 400);
    }
    await ctx.models.UserModel.updatePassword(ctx.user.id, newPassword);
    return ctx.json({ success: true, message: '密码修改成功' });
});

route('POST', '/profile/change-email', requireApiOrLogin, async ctx => {
    const body = await ctx.getBody();
    const email = String(body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return ctx.json({ success: false, message: '邮箱格式不正确' }, 400);
    }
    const existing = await ctx.models.UserModel.findByEmail(email);
    if (existing && existing.id !== ctx.user.id) {
        return ctx.json({ success: false, message: '该邮箱已被其他用户使用' }, 400);
    }
    if (existing && ctx.user.email === email) {
        return ctx.json({ success: true, message: '邮箱未变更', email });
    }
    await ctx.models.UserModel.updateEmail(ctx.user.id, email);
    ctx.user.email = email;
    return ctx.json({ success: true, message: '邮箱修改成功', email });
});

route('POST', '/profile/api-key/generate', requireApiOrLogin, async ctx => {
    const apiKey = await ctx.models.UserModel.generateApiKey(ctx.user.id);
    const updated = await ctx.models.UserModel.findById(ctx.user.id);
    return ctx.json({
        success: true,
        api_key: apiKey,
        created_at: updated.api_key_created_at ? formatChinaTime(updated.api_key_created_at, '%Y-%m-%d %H:%M') : ''
    });
});

route('POST', '/profile/api-key/revoke', requireApiOrLogin, async ctx => {
    await ctx.models.UserModel.revokeApiKey(ctx.user.id);
    return ctx.json({ success: true, message: 'API Key 已撤销' });
});

// ---------- 管理后台 ----------

const adminGuards = [requireLogin, requireAdmin];

route('GET', '/admin', ...adminGuards, async ctx => {
    const { UserModel, ParseAPI, DramaSite, APICallLog } = ctx.models;
    const [userCount, apiCount, siteCount, total, today, successful, trend, apiStats] = await Promise.all([
        UserModel.count(), ParseAPI.count(), DramaSite.count(),
        APICallLog.count(), APICallLog.countToday(), APICallLog.countSuccess(),
        APICallLog.getLast24HoursTrend(), APICallLog.getApiStats(10)
    ]);
    return ctx.render('admin/index', {
        userCount, apiCount, siteCount,
        total_api_calls: total,
        today_calls: today,
        success_rate: total > 0 ? (successful / total * 100).toFixed(2) : 0,
        api_stats: apiStats,
        last_24h_counts_json: JSON.stringify(trend.counts),
        last_24h_hours_json: JSON.stringify(trend.hours),
        user: ctx.user,
        formatChinaTime,
        currentPage: 'admin'
    });
});

route('GET', '/admin/backup', ...adminGuards, async ctx => {
    return ctx.render('admin/backup', { user: ctx.user, formatChinaTime, currentPage: 'admin' });
});

route('GET', '/admin/users', ...adminGuards, async ctx => {
    return ctx.render('admin/users', {
        users: await ctx.models.UserModel.findAll(),
        user: ctx.user, formatChinaTime, currentPage: 'admin'
    });
});

route('POST', '/admin/users/:id/toggle-admin', ...adminGuards, async ctx => {
    const id = parseInt(ctx.params.id, 10);
    if (id === ctx.user.id) return ctx.json({ success: false, message: '不能修改自己的管理员状态' }, 400);
    const user = await ctx.models.UserModel.toggleAdmin(id);
    if (!user) return ctx.json({ success: false, message: '用户不存在' }, 404);
    return ctx.json({ success: true, is_admin: !!user.is_admin });
});

route('POST', '/admin/users/:id/reset-password', ...adminGuards, async ctx => {
    const body = await ctx.getBody();
    const password = String(body.password || '');
    if (password.length < 6) return ctx.json({ success: false, message: '密码至少需要6个字符' }, 400);
    await ctx.models.UserModel.updatePassword(parseInt(ctx.params.id, 10), password);
    return ctx.json({ success: true, message: '密码已重置' });
});

route('DELETE', '/admin/users/:id', ...adminGuards, async ctx => {
    const id = parseInt(ctx.params.id, 10);
    if (id === ctx.user.id) return ctx.json({ success: false, message: '不能删除自己的账号' }, 400);
    await ctx.models.UserModel.delete(id);
    return ctx.json({ success: true, message: '用户已删除' });
});

route('POST', '/admin/users/change-password', ...adminGuards, async ctx => {
    const body = await ctx.getBody();
    const oldPassword = String(body.old_password || '');
    const newPassword = String(body.new_password || '');
    if (!oldPassword || !newPassword) return ctx.json({ success: false, message: '旧密码和新密码不能为空' }, 400);
    if (newPassword.length < 6) return ctx.json({ success: false, message: '新密码至少需要6个字符' }, 400);
    if (!ctx.models.UserModel.verifyPassword(ctx.user, oldPassword)) {
        return ctx.json({ success: false, message: '旧密码错误' }, 400);
    }
    await ctx.models.UserModel.updatePassword(ctx.user.id, newPassword);
    return ctx.json({ success: true, message: '密码修改成功' });
});

function serializeApi(api) {
    return {
        id: api.id, name: api.name, url: api.url,
        is_enabled: !!api.is_enabled, sort_order: api.sort_order
    };
}

function serializeSite(site) {
    return {
        id: site.id, name: site.name, url: site.url, description: site.description,
        icon: site.icon, is_enabled: !!site.is_enabled, sort_order: site.sort_order
    };
}

route('GET', '/admin/apis', ...adminGuards, async ctx => {
    return ctx.render('admin/apis', {
        apis: await ctx.models.ParseAPI.findAll(),
        user: ctx.user, formatChinaTime, currentPage: 'admin'
    });
});

route('POST', '/admin/apis/add', ...adminGuards, async ctx => {
    const body = await ctx.getBody();
    const name = String(body.name || '').trim();
    const url = String(body.url || '').trim();
    if (!name || !url) return ctx.json({ success: false, message: '名称和URL不能为空' }, 400);
    const api = await ctx.models.ParseAPI.create(name, url, (await ctx.models.ParseAPI.getMaxSortOrder()) + 1);
    return ctx.json({ success: true, api: serializeApi(api) });
});

route('POST', '/admin/apis/reorder', ...adminGuards, async ctx => {
    const body = await ctx.getBody();
    if (Array.isArray(body.order)) {
        await ctx.models.ParseAPI.reorder(body.order.map(Number));
    }
    return ctx.json({ success: true });
});

route('PUT', '/admin/apis/:id', ...adminGuards, async ctx => {
    const body = await ctx.getBody();
    const data = {};
    if (body.name !== undefined) data.name = body.name;
    if (body.url !== undefined) data.url = body.url;
    if (body.is_enabled !== undefined) data.is_enabled = toBool(body.is_enabled);
    if (body.sort_order !== undefined) data.sort_order = parseInt(body.sort_order, 10);
    const api = await ctx.models.ParseAPI.update(parseInt(ctx.params.id, 10), data);
    if (!api) return ctx.json({ success: false, message: '接口不存在' }, 404);
    return ctx.json({ success: true, api: serializeApi(api) });
});

route('DELETE', '/admin/apis/:id', ...adminGuards, async ctx => {
    await ctx.models.ParseAPI.delete(parseInt(ctx.params.id, 10));
    return ctx.json({ success: true });
});

route('POST', '/admin/apis/:id/toggle', ...adminGuards, async ctx => {
    const api = await ctx.models.ParseAPI.toggle(parseInt(ctx.params.id, 10));
    if (!api) return ctx.json({ success: false, message: '接口不存在' }, 404);
    return ctx.json({ success: true, is_enabled: !!api.is_enabled });
});

route('GET', '/admin/drama-sites', ...adminGuards, async ctx => {
    return ctx.render('admin/drama_sites', {
        sites: await ctx.models.DramaSite.findAll(),
        user: ctx.user, formatChinaTime, currentPage: 'admin'
    });
});

route('POST', '/admin/drama-sites/add', ...adminGuards, async ctx => {
    const body = await ctx.getBody();
    const name = String(body.name || '').trim();
    const url = String(body.url || '').trim();
    if (!name || !url) return ctx.json({ success: false, message: '名称和URL不能为空' }, 400);
    const site = await ctx.models.DramaSite.create(
        name, url, body.description || '', body.icon || '🎬',
        (await ctx.models.DramaSite.getMaxSortOrder()) + 1
    );
    return ctx.json({ success: true, site: serializeSite(site) });
});

route('PUT', '/admin/drama-sites/:id', ...adminGuards, async ctx => {
    const body = await ctx.getBody();
    const data = {};
    for (const key of ['name', 'url', 'description', 'icon']) {
        if (body[key] !== undefined) data[key] = body[key];
    }
    if (body.is_enabled !== undefined) data.is_enabled = toBool(body.is_enabled);
    const site = await ctx.models.DramaSite.update(parseInt(ctx.params.id, 10), data);
    if (!site) return ctx.json({ success: false, message: '导航不存在' }, 404);
    return ctx.json({ success: true, site: serializeSite(site) });
});

route('DELETE', '/admin/drama-sites/:id', ...adminGuards, async ctx => {
    await ctx.models.DramaSite.delete(parseInt(ctx.params.id, 10));
    return ctx.json({ success: true });
});

route('POST', '/admin/drama-sites/:id/toggle', ...adminGuards, async ctx => {
    const site = await ctx.models.DramaSite.toggle(parseInt(ctx.params.id, 10));
    if (!site) return ctx.json({ success: false, message: '导航不存在' }, 404);
    return ctx.json({ success: true, is_enabled: !!site.is_enabled });
});

// ---------- 备份 ----------

function buildBackupPayload(apis, sites) {
    const now = chinaNow();
    const p = n => String(n).padStart(2, '0');
    const exportedAt = `${now.getUTCFullYear()}-${p(now.getUTCMonth() + 1)}-${p(now.getUTCDate())}` +
        `T${p(now.getUTCHours())}:${p(now.getUTCMinutes())}:${p(now.getUTCSeconds())}+08:00`;
    return {
        version: '1.0',
        exported_at: exportedAt,
        exported_at_timezone: 'Asia/Shanghai',
        parse_apis: apis.map(serializeApi),
        drama_sites: sites.map(serializeSite)
    };
}

async function createBackupRecord(ctx) {
    const { ParseAPI, DramaSite, BackupFile } = ctx.models;
    const payload = buildBackupPayload(await ParseAPI.findAll(), await DramaSite.findAll());
    const jsonStr = JSON.stringify(payload, null, 2);
    const filename = `audiovisual_backup_${chinaFileStamp()}.json`;
    const record = await BackupFile.create(filename, `d1://backup_files/${filename}`, jsonStr.length, 'manual', '手动备份', jsonStr);
    return { filename, jsonStr, record };
}

/** 备份导入 / 恢复共用逻辑 */
async function applyImport(ctx, data, mode) {
    const { ParseAPI, DramaSite } = ctx.models;
    const imported = { apis: 0, sites: 0 };
    const overwrite = mode === 'overwrite';

    if (overwrite) {
        await ParseAPI.deleteAll();
        await DramaSite.deleteAll();
    }

    if (Array.isArray(data.parse_apis)) {
        const existing = overwrite ? [] : await ParseAPI.findAll();
        const existingUrls = new Set(existing.map(a => a.url));
        const existingIds = new Set(existing.map(a => a.id));
        let nextOrder = overwrite ? 0 : await ParseAPI.getMaxSortOrder();

        for (const item of data.parse_apis) {
            const url = String(item?.url || '').trim();
            if (!url || existingUrls.has(url)) continue;
            const name = item.name || '未命名';
            const enabled = item.is_enabled !== false;
            nextOrder++;
            let created;
            if (!overwrite && item.id && existingIds.has(item.id)) {
                created = await ParseAPI.create(name, url, nextOrder, enabled);
            } else if (item.id) {
                created = await ParseAPI.createWithId(item.id, name, url, nextOrder, enabled);
            } else {
                created = await ParseAPI.create(name, url, nextOrder, enabled);
            }
            if (created) { imported.apis++; existingUrls.add(url); }
        }
    }

    if (Array.isArray(data.drama_sites)) {
        const existing = overwrite ? [] : await DramaSite.findAll();
        const existingUrls = new Set(existing.map(s => s.url));
        const existingIds = new Set(existing.map(s => s.id));
        let nextOrder = overwrite ? 0 : await DramaSite.getMaxSortOrder();

        for (const item of data.drama_sites) {
            const url = String(item?.url || '').trim();
            if (!url || existingUrls.has(url)) continue;
            const name = item.name || '未命名';
            const enabled = item.is_enabled !== false;
            nextOrder++;
            let created;
            if (!overwrite && item.id && existingIds.has(item.id)) {
                created = await DramaSite.create(name, url, item.description || '', item.icon || '🎬', nextOrder, enabled);
            } else if (item.id) {
                created = await DramaSite.createWithId(item.id, name, url, item.description || '', item.icon || '🎬', nextOrder, enabled);
            } else {
                created = await DramaSite.create(name, url, item.description || '', item.icon || '🎬', nextOrder, enabled);
            }
            if (created) { imported.sites++; existingUrls.add(url); }
        }
    }
    return imported;
}

route('GET', '/admin/backup/export', ...adminGuards, async ctx => {
    const { filename, jsonStr } = await createBackupRecord(ctx);
    return ctx.html(jsonStr, 200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`
    });
});

route('GET', '/admin/backup/create', ...adminGuards, async ctx => {
    try {
        const { filename, jsonStr, record } = await createBackupRecord(ctx);
        return ctx.json({
            success: true,
            message: '备份创建成功',
            backup: {
                id: record?.id ?? null,
                filename,
                filepath: `d1://backup_files/${filename}`,
                file_size: jsonStr.length,
                file_size_formatted: formatFileSize(jsonStr.length),
                backup_type: 'manual',
                description: '手动备份',
                created_at: record?.created_at || chinaNowStr(),
                created_at_formatted: formatChinaTime(record?.created_at || chinaNowStr())
            }
        });
    } catch (error) {
        return ctx.json({ success: false, message: '创建备份失败: ' + error.message }, 500);
    }
});

route('GET', '/admin/backup/list', ...adminGuards, async ctx => {
    const backups = await ctx.models.BackupFile.findAll();
    return ctx.json({
        success: true,
        backups: backups.map(b => ({
            id: b.id, filename: b.filename, filepath: b.filepath,
            file_size: b.file_size, file_size_formatted: formatFileSize(b.file_size),
            backup_type: b.backup_type, description: b.description,
            created_at: b.created_at,
            created_at_formatted: formatChinaTime(b.created_at, '%Y-%m-%d %H:%M:%S')
        }))
    });
});

route('GET', '/admin/backup/download/:id', ...adminGuards, async ctx => {
    const backup = await ctx.models.BackupFile.findById(parseInt(ctx.params.id, 10));
    if (!backup) return ctx.json({ success: false, message: '备份文件不存在' }, 404);
    const content = backup.content;
    if (!content) return ctx.json({ success: false, message: '备份内容不存在（旧版本备份未存储内容）' }, 404);
    return ctx.html(content, 200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${backup.filename}"`
    });
});

route('POST', '/admin/backup/import', ...adminGuards, async ctx => {
    const body = await ctx.getBody();
    const file = body.backup_file;
    if (!file || typeof file === 'string' || typeof file.text !== 'function') {
        return ctx.json({ success: false, message: '请上传 .json 格式的备份文件' }, 400);
    }
    if (!String(file.name || file.originalname || '').endsWith('.json')) {
        return ctx.json({ success: false, message: '请上传 .json 格式的备份文件' }, 400);
    }
    let data;
    try {
        data = JSON.parse(await file.text());
    } catch (error) {
        return ctx.json({ success: false, message: `文件解析失败：${error.message}` }, 400);
    }
    if (!data.parse_apis && !data.drama_sites) {
        return ctx.json({ success: false, message: '备份文件格式不正确' }, 400);
    }
    try {
        const mode = body.mode === 'overwrite' ? 'overwrite' : 'merge';
        const imported = await applyImport(ctx, data, mode);
        return ctx.json({
            success: true,
            message: mode === 'overwrite'
                ? `覆盖导入成功：解析接口 ${imported.apis} 条，影视导航 ${imported.sites} 条`
                : `合并导入成功：新增解析接口 ${imported.apis} 条，新增影视导航 ${imported.sites} 条`,
            imported, mode
        });
    } catch (error) {
        return ctx.json({ success: false, message: '导入失败: ' + error.message }, 500);
    }
});

route('POST', '/admin/backup/restore/:id', ...adminGuards, async ctx => {
    try {
        const backup = await ctx.models.BackupFile.findById(parseInt(ctx.params.id, 10));
        if (!backup) return ctx.json({ success: false, message: '备份文件不存在' }, 404);
        if (!backup.content) return ctx.json({ success: false, message: '备份内容不存在' }, 404);
        let data;
        try {
            data = JSON.parse(backup.content);
        } catch (error) {
            return ctx.json({ success: false, message: `备份文件解析失败: ${error.message}` }, 400);
        }
        const body = await ctx.getBody();
        const mode = body.mode === 'overwrite' ? 'overwrite' : 'merge';
        const imported = await applyImport(ctx, data, mode);
        return ctx.json({
            success: true,
            message: mode === 'overwrite'
                ? `覆盖恢复成功：解析接口 ${imported.apis} 条，影视导航 ${imported.sites} 条`
                : `合并恢复成功：新增解析接口 ${imported.apis} 条，新增影视导航 ${imported.sites} 条`,
            imported, mode
        });
    } catch (error) {
        return ctx.json({ success: false, message: '恢复失败: ' + error.message }, 500);
    }
});

route('DELETE', '/admin/backup/:id', ...adminGuards, async ctx => {
    const id = parseInt(ctx.params.id, 10);
    const backup = await ctx.models.BackupFile.findById(id);
    if (!backup) return ctx.json({ success: false, message: '备份文件不存在' }, 404);
    await ctx.models.BackupFile.delete(id);
    return ctx.json({ success: true, message: '备份已删除' });
});

route('GET', '/admin/call-logs', ...adminGuards, async ctx => {
    const { APICallLog } = ctx.models;
    const page = Math.max(parseInt(ctx.url.searchParams.get('page'), 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(ctx.url.searchParams.get('limit'), 10) || 50, 1), 200);
    const status = ctx.url.searchParams.get('status') || 'all';
    const apiType = ctx.url.searchParams.get('api_type') || 'all';
    try {
        const s = status !== 'all' ? status : null;
        const t = apiType !== 'all' ? apiType : null;
        const [totalLogs, logs, todayCalls, totalAllLogs, successCount, avg] = await Promise.all([
            APICallLog.countWithFilters(s, t),
            APICallLog.findWithFilters(limit, page, s, t),
            APICallLog.countToday(),
            APICallLog.count(),
            APICallLog.countSuccess(),
            APICallLog.getAvgResponseTime()
        ]);
        const totalPages = Math.ceil(totalLogs / Math.max(limit, 1));
        return ctx.render('admin/call_logs', {
            user: ctx.user, formatChinaTime, logs,
            total_logs: totalLogs, today_calls: todayCalls,
            success_rate: totalAllLogs > 0 ? (successCount / totalAllLogs * 100).toFixed(2) : 0,
            avg_response_time: avg,
            page, limit, total_pages: totalPages,
            has_prev: page > 1, has_next: page < totalPages,
            current_status: status, current_api_type: apiType,
            error: null
        });
    } catch (error) {
        return ctx.render('admin/call_logs', {
            user: ctx.user, formatChinaTime, logs: [], error: '加载调用记录失败: ' + error.message,
            total_logs: 0, today_calls: 0, success_rate: 0, avg_response_time: 0,
            page, limit, total_pages: 0, has_prev: false, has_next: false,
            current_status: status, current_api_type: apiType
        }, 500);
    }
});

route('GET', '/admin/api/data-stats', ...adminGuards, async ctx => {
    try {
        const [apiCount, siteCount] = await Promise.all([
            ctx.models.ParseAPI.count(), ctx.models.DramaSite.count()
        ]);
        return ctx.json({
            success: true, parse_api_count: apiCount, drama_site_count: siteCount,
            total_count: apiCount + siteCount
        });
    } catch (error) {
        return ctx.json({ success: false, message: '获取数据统计失败: ' + error.message }, 500);
    }
});

// ============================================================
// 请求分发
// ============================================================

function createContext(request, env, matches, models) {
    const url = new URL(request.url);
    const accept = request.headers.get('accept') || '';
    let bodyPromise = null;

    const ctx = {
        request, url, env, models,
        method: request.method,
        path: url.pathname,
        params: matches.params,
        secret: env.SESSION_SECRET || 'audiovisual-secret-key-2026',
        wantsHtml: accept.includes('text/html') || !accept.includes('application/json'),
        user: undefined,
        isApiMode: false,
        cookies: [],

        getBody() {
            if (!bodyPromise) bodyPromise = parseBody(request);
            return bodyPromise;
        },
        setFlash(type, message) {
            return createFlashCookie(type, message, ctx.secret).then(cookie => ctx.cookies.push(cookie));
        },
        async consumeFlash() {
            const flash = await readFlash(request, ctx.secret);
            if (flash) ctx.cookies.push(clearFlashCookie());
            return flash;
        },
        json(data, status = 200) {
            return new Response(JSON.stringify(data), {
                status,
                headers: { 'Content-Type': 'application/json; charset=utf-8' }
            });
        },
        html(body, status = 200, extraHeaders = {}) {
            return new Response(body, {
                status,
                headers: { 'Content-Type': 'text/html; charset=utf-8', ...extraHeaders }
            });
        },
        redirect(location, status = 302) {
            return new Response(null, { status, headers: { Location: location } });
        },
        render(template, data = {}, status = 200) {
            const flash = ctx._flash;
            const html = render(template, {
                user: ctx.user || null,
                flash: flash ? { [flash.type]: flash.message } : null,
                formatChinaTime,
                ...data
            });
            return new Response(html, {
                status,
                headers: { 'Content-Type': 'text/html; charset=utf-8' }
            });
        }
    };
    return ctx;
}

async function handleRequest(request, env) {
    const url = new URL(request.url);

    // catch-all 路由会拦截静态文件，favicon / 背景回退图由内联资源直接返回
    const inlineAsset = getInlineAsset(url.pathname);
    if (inlineAsset) return inlineAsset;

    await ensureInit(env);
    const models = createModels(env);

    for (const r of routes) {
        if (r.method !== request.method) continue;
        const m = r.regex.exec(url.pathname);
        if (!m) continue;
        const params = {};
        r.keys.forEach((key, i) => { params[key] = decodeURIComponent(m[i + 1]); });
        const ctx = createContext(request, env, { params }, models);
        ctx._flash = await readFlash(request, ctx.secret);
        if (ctx._flash && request.method === 'GET') ctx.cookies.push(clearFlashCookie());

        let result = null;
        for (const handler of r.handlers) {
            result = await handler(ctx);
            if (isResponse(result)) break;
        }
        return attachCookies(result || ctx.json({ error: 'Not Found' }, 404), ctx.cookies);
    }

    const accept = request.headers.get('accept') || '';
    if (accept.includes('text/html')) {
        const ctx = createContext(request, env, { params: {} }, models);
        ctx._flash = await readFlash(request, ctx.secret);
        return ctx.render('main/parse_error', {
            title: '404 - 页面未找到', message: '您访问的页面不存在', user: null
        }, 404);
    }
    return new Response(JSON.stringify({ error: 'Not Found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
    });
}

async function handleFetch(request, env) {
    try {
        return await handleRequest(request, env);
    } catch (error) {
        console.error('[Worker Error]', error);
        return new Response(JSON.stringify({
            error: 'Internal Server Error',
            message: error.message
        }), {
            status: 500,
            headers: { 'Content-Type': 'application/json; charset=utf-8' }
        });
    }
}

// fetch：供 Workers 运行时与本地模拟测试（scripts/test-cloudflare.js）使用
// onRequest：供 Cloudflare Pages Functions（functions/[[path]].js）识别为 catch-all 路由。
// Pages 的 onRequest 第一个参数是 context（含 request / env），与 Workers 的 fetch(request, env) 签名不同，
// 这里做适配后再调用同一套 handleFetch 实现。
module.exports = {
    fetch: handleFetch,
    async onRequest(context, env) {
        const request = context.request;
        const bindings = (env && Object.keys(env).length) ? env : context.env;
        return handleFetch(request, bindings);
    }
};
