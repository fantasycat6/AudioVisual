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

const accent = '(?:accent|danger|success|info|warning)';
// 彩色背景声明之后紧跟 color: var(--text)（允许跨行与同一行）
const re = new RegExp(
    '(background(?:-color)?:\\s*var\\(--' + accent + '\\);\\s*(?:\\r?\\n\\s*)?color:\\s*)var\\(--text\\)(\\s*;)',
    'g'
);

for (const f of files) {
    let s = fs.readFileSync(f, 'utf8');
    const out = s.replace(re, '$1#fff$2');
    if (out !== s) {
        fs.writeFileSync(f, out, 'utf8');
        console.log('修正白字:', path.relative(ROOT, f));
    }
}
