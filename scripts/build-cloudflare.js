/**
 * Cloudflare Pages + D1 构建脚本
 *
 * 1. 将 src/views 下的 EJS 模板在构建期编译为纯 JS 函数
 *    （Workers 运行时禁止 eval / new Function，因此不能运行时编译模板）
 * 2. 使用 esbuild 将 worker/ 源码打包为 functions/[[path]].js
 *
 * 用法: npm run build:cf
 */
const fs = require('fs');
const path = require('path');
const ejs = require('ejs');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const VIEWS_DIR = path.join(ROOT, 'src', 'views');
const WORKER_DIR = path.join(ROOT, 'worker');
const TEMPLATES_FILE = path.join(WORKER_DIR, 'templates.generated.js');
const STATIC_FILE = path.join(WORKER_DIR, 'static.generated.js');
const OUTPUT_FILE = path.join(ROOT, 'functions', '[[path]].js');

// Pages 的 catch-all 路由会拦截所有请求（含静态文件），无法依赖平台静态资源服务。
// 将少量必需的静态资源内联为 base64，由 Worker 直接返回，保证 favicon 与背景回退图可用。
const INLINE_ASSETS = [
    { route: '/favicon.ico', file: 'favicon.ico', type: 'image/x-icon' },
    { route: '/wallpapers/default.jpg', file: 'wallpapers/default.jpg', type: 'image/jpeg' }
];

// EJS 编译产物中会被当作自由变量的关键字 / 全局对象
const KEYWORDS = new Set([
    'var', 'let', 'const', 'function', 'return', 'if', 'else', 'for', 'while', 'do',
    'switch', 'case', 'default', 'break', 'continue', 'try', 'catch', 'finally',
    'throw', 'new', 'typeof', 'void', 'delete', 'in', 'of', 'instanceof', 'this',
    'true', 'false', 'null', 'undefined', 'NaN', 'Infinity',
    'Math', 'JSON', 'Date', 'Number', 'String', 'Boolean', 'Array', 'Object',
    'RegExp', 'Error', 'parseInt', 'parseFloat', 'isNaN', 'isFinite',
    'encodeURI', 'encodeURIComponent', 'decodeURI', 'decodeURIComponent',
    'console', 'window', 'document', 'alert',
    'locals', 'escapeFn', 'include', 'rethrow'
]);

/**
 * 从 EJS 代码中收集需要注入的自由标识符
 */
function collectIdentifiers(code) {
    // 去掉字符串字面量和注释，避免把字符串内容误判为变量
    const cleaned = code
        .replace(/`(?:\\[\s\S]|[^\\`])*`/g, '""')
        .replace(/'(?:\\.|[^\\'])*'/g, '""')
        .replace(/"(?:\\.|[^\\"])*"/g, '""')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '')
        .replace(/\.\s*[A-Za-z_$][\w$]*/g, ''); // 去掉 obj.prop 中的 prop

    const found = new Set();
    const re = /[A-Za-z_$][\w$]*/g;
    let m;
    while ((m = re.exec(cleaned)) !== null) {
        if (!KEYWORDS.has(m[0])) found.add(m[0]);
    }
    return found;
}

function listEjsFiles(dir, base = dir, out = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            listEjsFiles(full, base, out);
        } else if (entry.name.endsWith('.ejs')) {
            out.push(path.relative(base, full).replace(/\\/g, '/'));
        }
    }
    return out;
}

function buildTemplates() {
    const files = listEjsFiles(VIEWS_DIR);
    const entries = [];

    for (const file of files) {
        const source = fs.readFileSync(path.join(VIEWS_DIR, file), 'utf8');

        // 收集所有 EJS 代码块中的自由变量
        const identifiers = new Set();
        const tagRe = /<%([-=]?)([\s\S]*?)%>/g;
        let tag;
        while ((tag = tagRe.exec(source)) !== null) {
            for (const id of collectIdentifiers(tag[2])) identifiers.add(id);
        }

        // 构建期编译，_with:false 保证产物中没有 with 语句（ESM 严格模式要求）
        const compiled = ejs.compile(source, {
            client: true,
            _with: false,
            compileDebug: false,
            filename: file
        }).toString();

        // 在无 with 的编译版本中注入 locals 变量声明
        const names = Array.from(identifiers).sort();
        const preamble = names.length
            ? '\n  ' + names.map(n => `var ${n} = __locals.${n};`).join('\n  ') + '\n'
            : '';
        const fnSource = compiled.replace(
            /^(function anonymous\(locals, escapeFn, include, rethrow\s*\)\s*\{)/,
            `$1  var __locals = locals || {};${preamble}`
        );

        const key = file.replace(/\.ejs$/, '');
        entries.push({ key, fnSource });
    }

    const lines = [
        '/* eslint-disable */',
        '// 本文件由 scripts/build-cloudflare.js 自动生成，请勿手动修改',
        'const HTML_ESCAPE_RULES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", \'"\': "&#34;", "\'": "&#39;" };',
        'function escapeHtml(markup) {',
        '  if (markup === undefined || markup === null) return \'\';',
        '  return String(markup).replace(/[&<>\'\"]/g, c => HTML_ESCAPE_RULES[c] || c);',
        '}',
        'function rethrow(err) { throw err; }',
        'const compiled = {'
    ];

    for (const entry of entries) {
        lines.push(`  ${JSON.stringify(entry.key)}: ${entry.fnSource},`);
    }

    lines.push(
        '};',
        '// include 路径统一按文件名解析（模板仅使用 ../partials/header）',
        'function resolveInclude(requested) {',
        '  const base = String(requested).split(\'/\').pop();',
        '  const direct = \'partials/\' + base;',
        '  return compiled[direct] || compiled[base];',
        '}',
        'export function render(name, data) {',
        '  const fn = compiled[name];',
        '  if (!fn) throw new Error(\'Template not found: \' + name);',
        '  const locals = data || {};',
        '  // 与 EJS 原生 include 行为一致：子模板继承父模板变量，并允许局部覆盖',
        '  const include = (requested, includeData) => {',
        '    const child = resolveInclude(requested);',
        '    if (!child) throw new Error(\'Template include not found: \' + requested);',
        '    return child({ ...locals, ...(includeData || {}) }, escapeHtml, include, rethrow);',
        '  };',
        '  return fn(locals, escapeHtml, include, rethrow);',
        '}',
        ''
    );

    fs.writeFileSync(TEMPLATES_FILE, lines.join('\n'), 'utf8');
    console.log(`[build] 已编译 ${files.length} 个 EJS 模板 -> worker/templates.generated.js`);
}

function buildStaticAssets() {
    const entries = [];
    for (const asset of INLINE_ASSETS) {
        const full = path.join(ROOT, 'public', asset.file);
        if (!fs.existsSync(full)) {
            console.warn(`[build] 跳过不存在的静态资源: ${asset.file}`);
            continue;
        }
        const base64 = fs.readFileSync(full).toString('base64');
        entries.push({ route: asset.route, type: asset.type, base64 });
    }
    const lines = [
        '/* eslint-disable */',
        '// 本文件由 scripts/build-cloudflare.js 自动生成，请勿手动修改',
        'const assets = {'
    ];
    for (const e of entries) {
        lines.push(`  ${JSON.stringify(e.route)}: { type: ${JSON.stringify(e.type)}, base64: ${JSON.stringify(e.base64)} },`);
    }
    lines.push(
        '};',
        'function decodeBase64(b64) {',
        '  const bin = atob(b64);',
        '  const bytes = new Uint8Array(bin.length);',
        '  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);',
        '  return bytes;',
        '}',
        'function getInlineAsset(pathname) {',
        '  const asset = assets[pathname];',
        '  if (!asset) return null;',
        '  return new Response(decodeBase64(asset.base64), {',
        '    headers: {',
        "      'Content-Type': asset.type,",
        "      'Cache-Control': 'public, max-age=86400'",
        '    }',
        '  });',
        '}',
        'module.exports = { getInlineAsset };',
        ''
    );
    fs.writeFileSync(STATIC_FILE, lines.join('\n'), 'utf8');
    console.log(`[build] 已内联 ${entries.length} 个静态资源 -> worker/static.generated.js`);
}

async function buildWorker() {
    fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
    await esbuild.build({
        entryPoints: [path.join(WORKER_DIR, 'index.js')],
        outfile: OUTPUT_FILE,
        bundle: true,
        format: 'esm',
        platform: 'browser',
        target: 'es2022',
        minify: false,
        legalComments: 'none',
        // Pages Functions 的 functions/[[path]].js 必须导出具名的 onRequest 才会被识别为路由；
        // esbuild 把 CommonJS 的 module.exports 打包成 export default，因此在此补一个具名别名。
        // require_index() 由 esbuild 缓存，重复调用返回同一对象，无副作用。
        footer: {
            js: '\nconst __avWorker = require_index();\nexport const onRequest = __avWorker.onRequest;\nexport const fetch = __avWorker.fetch;\n'
        },
        logLevel: 'info'
    });
    console.log(`[build] Worker 已生成 -> functions/[[path]].js`);
}

(async () => {
    buildTemplates();
    buildStaticAssets();
    await buildWorker();
})().catch(err => {
    console.error('[build] 构建失败:', err);
    process.exit(1);
});
