// Planviewer bauen (Windows und Linux)
// Gebaut wird in einem frischen Temp-Ordner außerhalb von Dropbox, damit
// Sperren durch Dropbox/Virenscanner/abgebrochene Läufe nicht stören.
// Ergebnis: dist/Planviewer/Planviewer.exe
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const version = require(path.join(root, 'package.json')).version;
const tmpBase = path.join(os.tmpdir(), 'planviewer-build');
const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
const out = path.join(tmpBase, stamp);
const run = (args) => execFileSync(process.execPath, args, { cwd: root, stdio: 'inherit' });

// alte Temp-Bauordner aufräumen (gesperrte werden übersprungen)
if (fs.existsSync(tmpBase)) for (const d of fs.readdirSync(tmpBase)) { try { fs.rmSync(path.join(tmpBase, d), { recursive: true, force: true }); } catch {} }

console.log('\n== Oberfläche bündeln ==');
run([path.join(root, 'build.mjs'), '--minify']);

console.log('\n== Programm packen (temporär in ' + out + ') ==');
run([require.resolve('electron-builder/cli.js', { paths: [root] }), '--win', '--x64', '--dir',
  '-c.win.signAndEditExecutable=false', '-c.directories.output=' + out]);

const unpacked = path.join(out, 'win-unpacked');
const exe = path.join(unpacked, 'Planviewer.exe');
if (!fs.existsSync(exe)) { console.error('Planviewer.exe wurde nicht erzeugt.'); process.exit(1); }

console.log('\n== Symbol und Versionsinfo setzen ==');
run([path.join(__dirname, 'set_exe_info.cjs'), exe, path.join(root, 'build', 'icon.ico'), version]);
for (const f of fs.readdirSync(path.join(root, 'build', 'portable'))) fs.copyFileSync(path.join(root, 'build', 'portable', f), path.join(unpacked, f));

console.log('\n== Nach dist\\Planviewer kopieren ==');
const distDir = path.join(root, 'dist');
fs.mkdirSync(distDir, { recursive: true });
let target = path.join(distDir, 'Planviewer');
try { fs.rmSync(target, { recursive: true, force: true }); }
catch (e) {
  target = path.join(distDir, 'Planviewer_' + stamp);
  console.warn('Hinweis: dist\\Planviewer ist gesperrt (läuft Planviewer noch?) – Ausgabe stattdessen nach ' + target);
}
fs.cpSync(unpacked, target, { recursive: true });
try { fs.rmSync(out, { recursive: true, force: true }); } catch {}
console.log('\nFertig: ' + path.join(target, 'Planviewer.exe') + '  (Version ' + version + ')');
