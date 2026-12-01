// Nach "electron-builder --dir": Symbol/Versionsinfo setzen, Hilfsdateien dazulegen,
// Ergebnis nach dist/Planviewer verschieben. Läuft unter Windows und Linux.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const version = require(path.join(root, 'package.json')).version;
const src = path.join(root, 'dist', 'win-unpacked');
const dst = path.join(root, 'dist', 'Planviewer');
if (!fs.existsSync(path.join(src, 'Planviewer.exe'))) { console.error('dist/win-unpacked/Planviewer.exe fehlt – ist electron-builder fehlerfrei durchgelaufen?'); process.exit(1); }
execFileSync(process.execPath, [path.join(__dirname, 'set_exe_info.cjs'), path.join(src, 'Planviewer.exe'), path.join(root, 'build', 'icon.ico'), version], { stdio: 'inherit' });
for (const f of fs.readdirSync(path.join(root, 'build', 'portable'))) fs.copyFileSync(path.join(root, 'build', 'portable', f), path.join(src, f));
fs.rmSync(dst, { recursive: true, force: true });
fs.renameSync(src, dst);
console.log('\nFertig: ' + path.join(dst, 'Planviewer.exe') + '  (Version ' + version + ')');
