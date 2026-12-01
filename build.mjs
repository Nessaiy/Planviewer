// Baut den Renderer (src → app/renderer) und kopiert die WASM-Dateien
import * as esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';
const out = 'app/renderer';
fs.mkdirSync(out + '/wasm', { recursive: true });
const now = new Date();
const pad = (n) => String(n).padStart(2, '0');
const BUILD = `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
await esbuild.build({
  entryPoints: ['src/app.js'], bundle: true, outfile: out + '/bundle.js', format: 'esm', platform: 'browser', target: 'chrome120',
  minify: process.argv.includes('--minify'), sourcemap: false, logLevel: 'warning',
  define: { __BUILD__: JSON.stringify(BUILD) },
  external: ['node:*', 'fs', 'path', 'module', 'url', 'crypto', 'worker_threads', 'perf_hooks', 'os']
});
for (const f of ['index.html', 'styles.css']) fs.copyFileSync('src/' + f, path.join(out, f));
fs.copyFileSync('node_modules/web-ifc/web-ifc.wasm', out + '/wasm/web-ifc.wasm');
fs.copyFileSync('node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm', out + '/wasm/libredwg-web.wasm');
// pdf.js: Worker, Schriften, CMaps, WASM-Decoder
const pdfSrc = 'node_modules/pdfjs-dist';
fs.mkdirSync(out + '/pdfjs', { recursive: true });
fs.copyFileSync(pdfSrc + '/build/pdf.worker.min.mjs', out + '/pdfjs/pdf.worker.min.mjs');
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) if (fs.existsSync(pdfSrc + '/' + d)) fs.cpSync(pdfSrc + '/' + d, out + '/pdfjs/' + d, { recursive: true });
console.log('Renderer gebaut', BUILD, (fs.statSync(out + '/bundle.js').size / 1e6).toFixed(2) + ' MB');
