/**
 * Worker 端通用工具函数（无 Node.js 依赖）
 */

const CHINA_OFFSET = 8 * 60 * 60 * 1000;

/** 返回一个"按中国时区字段表示"的 Date 对象（UTC+8 平移） */
function chinaNow() {
    return new Date(Date.now() + CHINA_OFFSET);
}

/** 中国时区当前时间字符串 YYYY-MM-DD HH:mm:ss */
function chinaNowStr(date) {
    const d = date ? shiftToChina(date) : chinaNow();
    const p = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ` +
        `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

/** 中国时区日期 YYYY-MM-DD */
function chinaDateStr(date) {
    return chinaNowStr(date).slice(0, 10);
}

/** 把任意 Date / ISO 字符串转换为 UTC+8 平移后的 Date */
function shiftToChina(date) {
    if (date instanceof Date) return new Date(date.getTime() + CHINA_OFFSET);
    if (typeof date === 'number') return new Date(date + CHINA_OFFSET);
    return new Date(new Date(date).getTime() + CHINA_OFFSET);
}

/**
 * 格式化中国时间。
 * 数据库里的 created_at 是"中国本地时间字符串"，不再依赖运行环境的系统时区。
 */
function formatChinaTime(date, format = '%Y-%m-%d %H:%M:%S') {
    if (date === null || date === undefined || date === '') return '';

    let parts;
    if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(date)) {
        const normalized = date.replace('T', ' ').replace(/\.\d+/, '').replace(/[+-]\d{2}:?\d{2}$|Z$/, '').trim();
        parts = normalized.split(/\s+/);
    } else {
        const d = shiftToChina(date);
        const p = n => String(n).padStart(2, '0');
        parts = [
            `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`,
            `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`
        ];
    }

    const [datePart, timePart = '00:00:00'] = parts;
    const [year, month, day] = datePart.split('-');
    const [hours, minutes, seconds = '00'] = timePart.split(':');
    return format
        .replace('%Y', year)
        .replace('%m', month)
        .replace('%d', day)
        .replace('%H', hours)
        .replace('%M', minutes)
        .replace('%S', seconds);
}

/** 备份文件名中使用的中国时间戳 */
function chinaFileStamp(date = chinaNow()) {
    const p = n => String(n).padStart(2, '0');
    return `${date.getUTCFullYear()}${p(date.getUTCMonth() + 1)}${p(date.getUTCDate())}` +
        `_${p(date.getUTCHours())}${p(date.getUTCMinutes())}${p(date.getUTCSeconds())}`;
}

/** 解析请求体：JSON / form-urlencoded / multipart-form-data */
async function parseBody(request) {
    const contentType = request.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
        try {
            return await request.json();
        } catch {
            return {};
        }
    }
    if (contentType.includes('multipart/form-data') || contentType.includes('application/x-www-form-urlencoded')) {
        try {
            const form = await request.formData();
            const body = {};
            for (const [key, value] of form.entries()) {
                body[key] = typeof value === 'string' ? value : value;
            }
            return body;
        } catch {
            return {};
        }
    }
    return {};
}

/** 请求是否期望 JSON 响应 */
function wantsJson(request) {
    const contentType = request.headers.get('content-type') || '';
    const accept = request.headers.get('accept') || '';
    return contentType.includes('application/json') || accept.includes('application/json');
}

/** 字符串形式的布尔值转布尔 */
function toBool(value) {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return value !== 0;
    return value === true || value === 'true' || value === '1' || value === 'on';
}

module.exports = {
    CHINA_OFFSET,
    chinaNow,
    chinaNowStr,
    chinaDateStr,
    shiftToChina,
    formatChinaTime,
    chinaFileStamp,
    parseBody,
    wantsJson,
    toBool
};
