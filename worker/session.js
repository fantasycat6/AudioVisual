/**
 * 无状态签名 Cookie 会话（Cloudflare Workers 兼容）
 *
 * Pages Functions 运行在无状态隔离环境中，不能使用 express-session 的 MemoryStore。
 * 这里用 HMAC-SHA256 对 { uid, exp } 签名，防止伪造；Session 数据随 Cookie 传输，
 * 不依赖任何共享内存或文件存储。
 */

const SESSION_COOKIE = 'av_session';
const FLASH_COOKIE = 'av_flash';
const SESSION_MAX_AGE = 30 * 24 * 60 * 60; // 30 天
const FLASH_MAX_AGE = 60; // 1 分钟

function base64urlEncode(bytes) {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64urlDecode(value) {
    const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
    const binary = atob(padded);
    return Uint8Array.from(binary, c => c.charCodeAt(0));
}

function encodePayload(payload) {
    return base64urlEncode(new TextEncoder().encode(JSON.stringify(payload)));
}

function decodePayload(token) {
    try {
        return JSON.parse(new TextDecoder().decode(base64urlDecode(token)));
    } catch {
        return null;
    }
}

async function hmacKey(secret) {
    return crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(secret || 'audiovisual-secret-key-2026'),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign', 'verify']
    );
}

async function signToken(payload, secret) {
    const encoded = encodePayload(payload);
    const key = await hmacKey(secret);
    const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(encoded));
    return `${encoded}.${base64urlEncode(new Uint8Array(signature))}`;
}

async function verifyToken(token, secret) {
    if (!token || typeof token !== 'string' || !token.includes('.')) return null;
    const [encoded, signature] = token.split('.');
    if (!encoded || !signature) return null;
    try {
        const key = await hmacKey(secret);
        const valid = await crypto.subtle.verify(
            'HMAC',
            key,
            base64urlDecode(signature),
            new TextEncoder().encode(encoded)
        );
        if (!valid) return null;
        const payload = decodePayload(encoded);
        if (!payload || (payload.exp && payload.exp < Date.now())) return null;
        return payload;
    } catch {
        return null;
    }
}

function getCookie(request, name) {
    const header = request.headers.get('cookie') || '';
    for (const part of header.split(';')) {
        const idx = part.indexOf('=');
        if (idx === -1) continue;
        if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
    }
    return '';
}

function cookieString(name, value, maxAge) {
    const parts = [`${name}=${value}`, 'Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax'];
    if (maxAge !== undefined) parts.push(`Max-Age=${maxAge}`);
    return parts.join('; ');
}

async function readSession(request, secret) {
    const payload = await verifyToken(getCookie(request, SESSION_COOKIE), secret);
    return payload && payload.uid ? payload : null;
}

async function createSessionCookie(userId, remember, secret) {
    const payload = {
        uid: userId,
        iat: Date.now(),
        exp: Date.now() + SESSION_MAX_AGE * 1000
    };
    const token = await signToken(payload, secret);
    return cookieString(SESSION_COOKIE, token, remember ? SESSION_MAX_AGE : undefined);
}

function clearSessionCookie() {
    return cookieString(SESSION_COOKIE, '', 0);
}

async function readFlash(request, secret) {
    const payload = await verifyToken(getCookie(request, FLASH_COOKIE), secret);
    if (!payload || !payload.message) return null;
    return { type: payload.type || 'error', message: payload.message };
}

async function createFlashCookie(type, message, secret) {
    const payload = { type, message, exp: Date.now() + FLASH_MAX_AGE * 1000 };
    const token = await signToken(payload, secret);
    return cookieString(FLASH_COOKIE, token, FLASH_MAX_AGE);
}

function clearFlashCookie() {
    return cookieString(FLASH_COOKIE, '', 0);
}

module.exports = {
    SESSION_COOKIE,
    FLASH_COOKIE,
    readSession,
    createSessionCookie,
    clearSessionCookie,
    readFlash,
    createFlashCookie,
    clearFlashCookie
};
