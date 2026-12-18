// Desktop apps of Claw Friends, built on a Mac without downloading Electron: the game (game/dist) goes into a new
// app.asar, which replaces the one in the packaged Electron 45 shells of Scaredy Bat, renamed and re-iconed. Writes
//   release/ClawFriends-mac-universal.zip   release/ClawFriends-win-x64.zip   release/ClawFriends-linux-x86_64.AppImage
// Usage: (cd game && npm run build) && cd desktop && npm install && npm run build
// Needs macOS (ditto, codesign, PlistBuddy), zip, and unsquashfs + mksquashfs (brew install squashfs).
// The donor shells (never changed) default to ../../ScaredyBat/dist; override with CF_DONOR_MAC / _WIN / _LINUX.
import asar from '@electron/asar';
import * as ResEdit from 'resedit';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE), DIST = path.join(ROOT, 'game', 'dist'), OUT = path.join(ROOT, 'release');
const DONORS = path.join(ROOT, '..', 'ScaredyBat', 'dist');
const MAC = process.env.CF_DONOR_MAC || path.join(DONORS, 'mac', 'ScaredyBat-mac-universal.zip');
const WIN = process.env.CF_DONOR_WIN || path.join(DONORS, 'win', 'ScaredyBat-win-x64.zip');
const LINUX = process.env.CF_DONOR_LINUX || path.join(DONORS, 'linux', 'ScaredyBat-linux-x86_64.AppImage');
const NAME = 'Claw Friends', EXE = 'ClawFriends', ID = 'io.itch.gianneangely.clawfriends';
const pkg = JSON.parse(fs.readFileSync(path.join(HERE, 'package.json'), 'utf8'));
const run = (cmd, args, opts) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'], ...opts }).toString();

for (const f of [path.join(DIST, 'index.html'), MAC, WIN, LINUX]) if (!fs.existsSync(f)) throw new Error(`missing ${f} (game: cd game && npm run build)`);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'clawfriends-'));   // (~1 GB of unpacked shells, removed on exit)
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
fs.mkdirSync(OUT, { recursive: true });

// ---- app.asar: the shell (main.cjs, smoke.cjs, package.json, window icon) + www/ = the game without the dev kidsheet ----
const app = path.join(tmp, 'app');
fs.mkdirSync(app);
for (const f of ['main.cjs', 'smoke.cjs', 'package.json', 'icon.png']) fs.copyFileSync(path.join(HERE, f), path.join(app, f));
fs.cpSync(DIST, path.join(app, 'www'), { recursive: true, filter: (f) => !path.basename(f).startsWith('kidsheet.') && path.basename(f) !== '.DS_Store' });
const ASAR = path.join(tmp, 'app.asar');
await asar.createPackage(app, ASAR);
const hash = createHash('sha256').update(asar.getRawHeader(ASAR).headerString).digest('hex');   // (Electron's asar integrity)
console.log(`app.asar ${(fs.statSync(ASAR).size / 1e6).toFixed(1)} MB: ${asar.listPackage(ASAR).filter((f) => f.split('/').length === 2).join(' ')}`);

// ---- macOS: rename the app, its executable and helper apps; new plist values, icon, asar; ad-hoc signature ----
{
  const dir = path.join(tmp, 'mac');
  run('ditto', ['-x', '-k', MAC, dir]);
  const donor = path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.app')));
  const C = path.join(donor, 'Contents'), plist = path.join(C, 'Info.plist');
  const pb = (file, ...cmds) => run('/usr/libexec/PlistBuddy', cmds.flatMap((c) => ['-c', c]).concat(file));
  const [oldName, oldExe, oldId] = ['CFBundleName', 'CFBundleExecutable', 'CFBundleIdentifier'].map((k) => pb(plist, `Print :${k}`).trim());
  for (const h of fs.readdirSync(path.join(C, 'Frameworks')).filter((f) => f.startsWith(`${oldName} Helper`))) {
    const name = h.replace(oldName, NAME).replace(/\.app$/, ''), hc = path.join(C, 'Frameworks', `${name}.app`, 'Contents');
    fs.renameSync(path.join(C, 'Frameworks', h), path.join(C, 'Frameworks', `${name}.app`));
    fs.renameSync(path.join(hc, 'MacOS', h.replace(/\.app$/, '')), path.join(hc, 'MacOS', name));
    const hid = pb(path.join(hc, 'Info.plist'), 'Print :CFBundleIdentifier').trim().replace(oldId, ID);
    pb(path.join(hc, 'Info.plist'), `Set :CFBundleExecutable "${name}"`, `Set :CFBundleDisplayName "${name}"`, `Set :CFBundleIdentifier ${hid}`);
  }
  fs.renameSync(path.join(C, 'MacOS', oldExe), path.join(C, 'MacOS', NAME));
  pb(plist, `Set :CFBundleExecutable "${NAME}"`, `Set :CFBundleName "${NAME}"`, `Set :CFBundleDisplayName "${NAME}"`, `Set :CFBundleIdentifier ${ID}`,
    `Set :CFBundleShortVersionString ${pkg.version}`, `Set :CFBundleVersion ${pkg.version}`,
    'Set :LSApplicationCategoryType public.app-category.casual-games', `Set :ElectronAsarIntegrity:Resources/app.asar:hash ${hash}`);
  fs.copyFileSync(path.join(HERE, 'icons', 'icon.icns'), path.join(C, 'Resources', 'icon.icns'));
  fs.copyFileSync(ASAR, path.join(C, 'Resources', 'app.asar'));
  const appDir = path.join(dir, `${NAME}.app`);
  fs.renameSync(donor, appDir);
  run('codesign', ['--force', '--deep', '--sign', '-', appDir]);
  run('codesign', ['--verify', '--deep', '--strict', appDir]);
  const zip = path.join(OUT, 'ClawFriends-mac-universal.zip');
  fs.rmSync(zip, { force: true });
  run('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', appDir, zip]);
}

// ---- Windows: rename the exe; icon, version info and asar integrity written with resedit (no Wine) ----
{
  const dir = path.join(tmp, 'win');
  run('unzip', ['-q', WIN, '-d', dir]);
  const old = fs.readdirSync(dir).find((f) => f.endsWith('.exe')), exe = path.join(dir, `${EXE}.exe`);
  fs.renameSync(path.join(dir, old), exe);
  const R = ResEdit.default ?? ResEdit;
  const nt = R.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true });
  const res = R.NtExecutableResource.from(nt);
  const ico = R.Data.IconFile.from(fs.readFileSync(path.join(HERE, 'icons', 'icon.ico')));
  R.Resource.IconGroupEntry.replaceIconsForResource(res.entries, 1, 1033, ico.icons.map((i) => i.data));
  const vi = R.Resource.VersionInfo.fromEntries(res.entries)[0], v = pkg.version.split('.').map(Number);
  vi.setStringValues({ lang: 1033, codepage: 1200 }, {
    ProductName: NAME, FileDescription: NAME, CompanyName: 'Gianne Angely', LegalCopyright: 'Gianne Angely',
    OriginalFilename: `${EXE}.exe`, FileVersion: `${pkg.version}.0`, ProductVersion: `${pkg.version}.0`,
  });
  vi.setFileVersion(v[0], v[1], v[2], 0, 1033);
  vi.setProductVersion(v[0], v[1], v[2], 0, 1033);
  vi.outputToResourceEntries(res.entries);
  const integrity = res.entries.find((e) => e.type === 'INTEGRITY' && e.id === 'ELECTRONASAR');
  if (integrity) integrity.bin = new TextEncoder().encode(JSON.stringify([{ file: 'resources\\app.asar', alg: 'SHA256', value: hash }])).buffer;
  res.outputResource(nt);
  fs.writeFileSync(exe, Buffer.from(nt.generate()));
  fs.copyFileSync(ASAR, path.join(dir, 'resources', 'app.asar'));
  const zip = path.join(OUT, 'ClawFriends-win-x64.zip');
  fs.rmSync(zip, { force: true });
  run('zip', ['-r', '-9', '-X', '-q', zip, '.'], { cwd: dir });
}

// ---- Linux: AppImage = the donor's runtime + a new squashfs (renamed binary, .desktop file, icon, asar) ----
{
  const head = Buffer.alloc(64);
  const fd = fs.openSync(LINUX, 'r'); fs.readSync(fd, head, 0, 64, 0);
  const size = Number(head.readBigUInt64LE(0x28)) + head.readUInt16LE(0x3A) * head.readUInt16LE(0x3C);   // the runtime ELF's end
  const runtime = Buffer.alloc(size); fs.readSync(fd, runtime, 0, size, 0); fs.closeSync(fd);
  const dir = path.join(tmp, 'linux');
  run('unsquashfs', ['-q', '-o', String(size), '-d', dir, LINUX]);
  const old = fs.readdirSync(dir).find((f) => f.endsWith('.desktop')).replace(/\.desktop$/, '');
  fs.renameSync(path.join(dir, old), path.join(dir, EXE));
  const apprun = path.join(dir, 'AppRun');
  const script = fs.readFileSync(apprun, 'utf8');
  if (!script.includes(`BIN="$APPDIR/${old}"`)) throw new Error('AppRun: no BIN line to rename');
  fs.writeFileSync(apprun, script.replace(`BIN="$APPDIR/${old}"`, `BIN="$APPDIR/${EXE}"`));
  fs.rmSync(path.join(dir, `${old}.desktop`));
  fs.writeFileSync(path.join(dir, `${EXE}.desktop`), ['[Desktop Entry]', `Name=${NAME}`, 'Exec=AppRun --no-sandbox %U', 'Terminal=false',
    'Type=Application', `Icon=${EXE}`, `StartupWMClass=${NAME}`, `X-AppImage-Version=${pkg.version}`, `Comment=${pkg.description}`, 'Categories=Game;', ''].join('\n'));
  for (const f of [`${old}.png`, '.DirIcon']) fs.rmSync(path.join(dir, f));
  fs.rmSync(path.join(dir, 'usr', 'share', 'icons'), { recursive: true });
  const icon = path.join('usr', 'share', 'icons', 'hicolor', '512x512', 'apps', `${EXE}.png`);
  fs.mkdirSync(path.dirname(path.join(dir, icon)), { recursive: true });
  fs.copyFileSync(path.join(HERE, 'icon.png'), path.join(dir, icon));
  fs.symlinkSync(icon, path.join(dir, `${EXE}.png`));
  fs.symlinkSync(icon, path.join(dir, '.DirIcon'));
  fs.copyFileSync(ASAR, path.join(dir, 'resources', 'app.asar'));
  const sq = path.join(tmp, 'app.squashfs');
  run('mksquashfs', [dir, sq, '-all-root', '-noappend', '-comp', 'gzip', '-b', '131072', '-no-fragments', '-no-xattrs', '-quiet']);
  const out = path.join(OUT, 'ClawFriends-linux-x86_64.AppImage');
  fs.writeFileSync(out, runtime);
  fs.appendFileSync(out, fs.readFileSync(sq));
  fs.chmodSync(out, 0o755);
}

for (const f of fs.readdirSync(OUT)) console.log(`${(fs.statSync(path.join(OUT, f)).size / 1e6).toFixed(1)} MB  release/${f}`);
