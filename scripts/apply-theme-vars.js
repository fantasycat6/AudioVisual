/**
 * 一次性迁移脚本：把 EJS 模板中的硬编码颜色替换为 CSS 主题变量。
 * 仅处理页面模板，不处理 partials/theme.ejs 与 partials/header.ejs 与 smart_player.ejs。
 * 支持：属性值中的颜色（含 linear-gradient / border 复合值 / inline style / SVG fill）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const VIEWS = path.join(ROOT, 'src', 'views');

const files = [];
function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.ejs') && !p.includes('partials') && !p.endsWith('smart_player.ejs')) files.push(p);
    }
}
walk(VIEWS);

// 与上下文无关的固定颜色映射（含渐变内的颜色）
const HEX_MAP = {
    '#1e1e2f': 'var(--bg)',
    '#252532': 'var(--bg-elevated)',
    '#16161e': 'var(--bg-subtle)',
    '#2a2a3a': 'var(--bg-hover)',
    '#4a4a5a': 'var(--border-strong)',
    '#ff6768': 'var(--accent)',
    '#ff5252': 'var(--accent-hover)',
    '#ff8787': 'var(--accent-hover)',
    '#ff6b6b': 'var(--accent-hover)',
    '#ff6b7a': 'var(--danger)',
    '#dc3545': 'var(--danger)',
    '#c82333': 'var(--danger-hover)',
    '#28a745': 'var(--success)',
    '#218838': 'var(--success)',
    '#5cdb7a': 'var(--success-text)',
    '#ffc107': 'var(--warning)',
    '#4dabf7': 'var(--info)',
    '#61afef': 'var(--info)',
    '#999': 'var(--text-muted)',
    '#666': 'var(--text-muted)',
    '#555': 'var(--text-faint)',
    '#5c6370': 'var(--text-muted)',
    '#ccc': 'var(--text-muted)',
    '#ddd': 'var(--text-muted)',
    '#e0e0e0': 'var(--text-muted)',
    '#444': 'var(--border-strong)',
    '#3a3a5a': 'var(--border-strong)',
    '#c678dd': 'var(--accent)',
    '#98c379': 'var(--success)',
    '#007bff': 'var(--info)'
};

function convert(src) {
    // #fff / #ffffff：根据是否处于 background 上下文区分
    src = src.replace(/([a-z-]*background[a-z-]*\s*:\s*[^;}"']*?)(#fff\b|#ffffff\b)/gi, '$1var(--bg-elevated)');
    src = src.replace(/#fff\b|#ffffff\b/g, 'var(--text)');
    // #3a3a4a：边框上下文用 --border，其余用 --border-strong
    src = src.replace(/([a-z-]*border[a-z-]*\s*:\s*[^;}"']*?)(#3a3a4a\b)/gi, '$1var(--border)');
    src = src.replace(/#3a3a4a\b/g, 'var(--border-strong)');
    // 其他固定颜色
    for (const [from, to] of Object.entries(HEX_MAP)) {
        const re = new RegExp(from.replace('#', '#') + '\\b', 'gi');
        src = src.replace(re, to);
    }
    // rgba 主题色
    src = src.replace(/rgba\(\s*255\s*,\s*103\s*,\s*104\s*,\s*([\d.]+)\s*\)/g, 'rgba(var(--accent-rgb), $1)');
    src = src.replace(/rgba\(\s*40\s*,\s*167\s*,\s*69\s*,\s*([\d.]+)\s*\)/g, 'var(--success-soft)');
    // 加载遮罩：改为主题半透明背景
    src = src.replace(/rgba\(\s*30\s*,\s*30\s*,\s*47\s*,\s*0\.9\s*\)/g, 'rgba(var(--bg-elevated-rgb), 0.9)');
    return src;
}

for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    const out = convert(src);
    if (out !== src) {
        fs.writeFileSync(file, out, 'utf8');
        console.log('[theme] 已转换', path.relative(ROOT, file));
    }
}
