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
const OUTPUT_FILE = path.join(ROOT, 'functions', '[[path]].js');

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
    await buildWorker();
})().catch(err => {
    console.error('[build] 构建失败:', err);
    process.exit(1);
});
