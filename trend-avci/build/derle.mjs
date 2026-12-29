// Windows kurulum dosyasını üretir: electron-builder programı paketler, makensis tek EXE yapar.
// makensis PATH'te olmalı (Linux: apt install nsis, Windows: nsis.sourceforge.io).
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const kok = path.join(import.meta.dirname, '..');
const { version } = JSON.parse(readFileSync(path.join(kok, 'package.json')));
const kaynak = path.join(kok, 'dist', 'win-unpacked');
const calistir = (komut, girdi) => execFileSync(komut, girdi, { cwd: kok, stdio: 'inherit' });

calistir(process.execPath, [path.join(kok, 'node_modules', 'electron-builder', 'cli.js'), '--win', 'dir', '--x64', '--publish', 'never']);

// PNG'yi olduğu gibi ICO kabına koy (Windows bunu destekler).
const png = readFileSync(path.join(kok, 'web', 'icons', 'icon.png'));
const bas = Buffer.alloc(22);
bas.writeUInt16LE(1, 2); bas.writeUInt16LE(1, 4);
bas.writeUInt8(png.readUInt32BE(16) & 255, 6); bas.writeUInt8(png.readUInt32BE(20) & 255, 7);
bas.writeUInt16LE(1, 10); bas.writeUInt16LE(32, 12); bas.writeUInt32LE(png.length, 14); bas.writeUInt32LE(22, 18);
const simge = path.join(kok, 'dist', 'simge.ico');
writeFileSync(simge, Buffer.concat([bas, png]));

// Kaldırıcı yalnız bizim koyduğumuz dosyaları siler.
const satirlar = [];
const klasorler = [];
for (const d of readdirSync(kaynak, { recursive: true, withFileTypes: true })) {
  const yol = `$INSTDIR\\${path.relative(kaynak, path.join(d.parentPath, d.name)).split(path.sep).join('\\')}`;
  if (d.isDirectory()) klasorler.push(`RMDir "${yol}"`);
  else satirlar.push(`Delete "${yol}"`);
}
const silinecek = path.join(kok, 'dist', 'silinecek.nsh');
writeFileSync(silinecek, [...satirlar, ...klasorler.reverse()].join('\n'));

const D = process.platform === 'win32' ? '/D' : '-D';
const cikti = path.join(kok, 'dist', `TrendAvci-Kurulum-${version}.exe`);
calistir('makensis', ['-V2', '-INPUTCHARSET', 'UTF8', `${D}SURUM=${version}`, `${D}KAYNAK=${kaynak}`, `${D}AYRAC=${path.sep}`, `${D}SIMGE=${simge}`, `${D}SILINECEK=${silinecek}`, `${D}CIKTI=${cikti}`, path.join(kok, 'build', 'kurulum.nsi')]);
console.log(cikti);
