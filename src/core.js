'use strict';
// Minecraft core: version manifest, downloads, Fabric, argument building, launching.
const fs = require('fs'), fsp = fs.promises, path = require('path');
const cp = require('child_process'), crypto = require('crypto');

const UA = 'MagnetClient/1.0.0 (open-source launcher)';
const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const NAME = 'MagnetClient', VER = '1.0.0';

async function getJson(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
  return r.json();
}
async function download(url, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) return false;
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  let err;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
      await fsp.writeFile(dest + '.part', Buffer.from(await r.arrayBuffer()));
      await fsp.rename(dest + '.part', dest);
      return true;
    } catch (e) { err = e; }
  }
  throw err;
}
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}
function extract(file, dir) { // Windows 10+ ships bsdtar, which reads zip/jar/mrpack. (Git's GNU tar can't, so use System32 explicitly.)
  fs.mkdirSync(dir, { recursive: true });
  const bin = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  try { cp.execFileSync(bin, ['-xf', file, '-C', dir]); }
  catch (e) { if (process.platform === 'win32') throw e; cp.execFileSync('unzip', ['-o', '-q', file, '-d', dir]); }
}

let manifest;
async function listVersions() {
  manifest = manifest || await getJson(MANIFEST);
  return manifest.versions.map(v => ({ id: v.id, type: v.type, url: v.url }));
}
async function readVersion(root, id) {
  const f = path.join(root, 'versions', id, id + '.json');
  if (!fs.existsSync(f)) {
    const v = (await listVersions()).find(x => x.id === id);
    if (!v) throw new Error('Unknown Minecraft version: ' + id);
    const data = await getJson(v.url);
    await fsp.mkdir(path.dirname(f), { recursive: true });
    await fsp.writeFile(f, JSON.stringify(data));
    return data;
  }
  return JSON.parse(await fsp.readFile(f, 'utf8'));
}
async function resolve(root, id) { // merges "inheritsFrom" (Fabric profile -> vanilla)
  const v = await readVersion(root, id);
  if (!v.inheritsFrom) return { ...v, jarId: v.id };
  const p = await resolve(root, v.inheritsFrom);
  return {
    ...p, ...v, jarId: p.jarId,
    libraries: [...(v.libraries || []), ...(p.libraries || [])],
    arguments: { game: [...(p.arguments?.game || []), ...(v.arguments?.game || [])], jvm: [...(p.arguments?.jvm || []), ...(v.arguments?.jvm || [])] },
    assetIndex: v.assetIndex || p.assetIndex, downloads: v.downloads || p.downloads,
    javaVersion: v.javaVersion || p.javaVersion, minecraftArguments: v.minecraftArguments || p.minecraftArguments,
  };
}
async function installFabric(root, mc, lv) { // lv = pinned loader version (modpacks), otherwise newest stable
  let prof;
  if (lv) { try { prof = await getJson(`https://meta.fabricmc.net/v2/versions/loader/${mc}/${lv}/profile/json`); } catch {} }
  if (!prof) {
    const list = await getJson(`https://meta.fabricmc.net/v2/versions/loader/${mc}`);
    if (!list.length) throw new Error('Fabric does not support Minecraft ' + mc);
    lv = (list.find(x => x.loader.stable) || list[0]).loader.version;
    prof = await getJson(`https://meta.fabricmc.net/v2/versions/loader/${mc}/${lv}/profile/json`);
  }
  const f = path.join(root, 'versions', prof.id, prof.id + '.json');
  await fsp.mkdir(path.dirname(f), { recursive: true });
  await fsp.writeFile(f, JSON.stringify(prof));
  return prof.id;
}

function ok(rules) { // Mojang rule evaluation, Windows only; feature-gated rules (demo, custom resolution) are off
  if (!rules || !rules.length) return true;
  let res = false;
  for (const r of rules) {
    let m = true;
    if (r.os) {
      if (r.os.name && r.os.name !== 'windows') m = false;
      if (r.os.arch && r.os.arch !== (process.arch === 'ia32' ? 'x86' : 'x86_64')) m = false;
    }
    if (r.features) m = false;
    if (m) res = r.action === 'allow';
  }
  return res;
}
function mavenPath(name) {
  const [g, a, v, c] = name.split('@')[0].split(':');
  return `${g.replace(/\./g, '/')}/${a}/${v}/${a}-${v}${c ? '-' + c : ''}.jar`;
}
function collectLibs(r) {
  const jars = [], natives = [], seen = new Set();
  for (const lib of r.libraries) {
    if (!ok(lib.rules)) continue;
    const p = lib.name.split(':'), key = [p[0], p[1], p[3] || ''].join(':');
    if (lib.natives && lib.natives.windows) {
      const cls = lib.natives.windows.replace('${arch}', '64'), a = lib.downloads?.classifiers?.[cls];
      if (a) natives.push({ path: a.path, url: a.url });
    }
    if (seen.has(key)) continue;
    const a = lib.downloads?.artifact;
    if (lib.downloads && !a) continue; // natives-only entry
    seen.add(key);
    const rel = a ? a.path : mavenPath(lib.name);
    jars.push({ path: rel, url: a ? a.url : (lib.url || 'https://libraries.minecraft.net/') + rel });
  }
  return { jars, natives };
}

async function install(root, id, emit) {
  const r = await resolve(root, id);
  emit('Downloading game client', 0);
  await download(r.downloads.client.url, path.join(root, 'versions', r.jarId, r.jarId + '.jar'));
  const { jars, natives } = collectLibs(r), libs = [...jars, ...natives];
  let n = 0;
  await pool(libs, 8, async l => { await download(l.url, path.join(root, 'libraries', l.path)); emit(`Libraries ${++n}/${libs.length}`, n / libs.length); });
  if (natives.length) {
    const nd = path.join(root, 'versions', id, 'natives');
    for (const l of natives) extract(path.join(root, 'libraries', l.path), nd);
  }
  const ai = r.assetIndex, idxFile = path.join(root, 'assets', 'indexes', ai.id + '.json');
  await download(ai.url, idxFile);
  const objs = Object.values(JSON.parse(await fsp.readFile(idxFile, 'utf8')).objects);
  n = 0;
  await pool(objs, 16, async o => {
    const h = o.hash.slice(0, 2);
    await download(`https://resources.download.minecraft.net/${h}/${o.hash}`, path.join(root, 'assets', 'objects', h, o.hash));
    if (++n % 40 === 0 || n === objs.length) emit(`Assets ${n}/${objs.length}`, n / objs.length);
  });
  return r;
}

function javaMajor(bin) {
  return new Promise(res => cp.execFile(bin, ['-version'], (e, so, se) => {
    const m = String(se || so).match(/version "(\d+)(?:\.(\d+))?/);
    if (!m) return res(null);
    res(+m[1] === 1 ? +m[2] : +m[1]);
  }));
}
function offlineUuid(name) {
  const h = crypto.createHash('md5').update('OfflinePlayer:' + name).digest();
  h[6] = (h[6] & 0x0f) | 0x30; h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}
function buildArgs(r, v, ram, extraJvm) {
  const flat = a => a.flatMap(x => typeof x === 'string' ? [x] : (ok(x.rules) ? [].concat(x.value) : []));
  const sub = s => s.replace(/\$\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
  let jvm = flat(r.arguments.jvm), game = flat(r.arguments.game);
  if (r.minecraftArguments) game = r.minecraftArguments.split(' ');
  if (!jvm.length) jvm = ['-Djava.library.path=${natives_directory}', '-cp', '${classpath}'];
  return [`-Xmx${ram}M`, '-Xms256M', ...(extraJvm || '').split(/\s+/).filter(Boolean), ...jvm.map(sub), r.mainClass, ...game.map(sub)];
}

async function launch({ root, inst, settings, emit, log }) {
  let id = inst.versionId;
  if (inst.loader === 'fabric' && (!id || !fs.existsSync(path.join(root, 'versions', id, id + '.json')))) {
    emit('Installing Fabric', 0); id = await installFabric(root, inst.mc, inst.loaderVersion); inst.versionId = id;
  }
  id = id || inst.mc;
  const r = await install(root, id, emit);
  const need = r.javaVersion?.majorVersion || 8;
  const bin = settings.javaPath || (process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'java.exe') : 'java');
  const have = await javaMajor(bin);
  if (!have) throw new Error('Java was not found. Install a JDK/JRE (e.g. Temurin from adoptium.net) or set its path in Settings.');
  if (have < need) throw new Error(`Minecraft ${inst.mc} needs Java ${need} or newer, but ${bin} is Java ${have}. Install a newer Java or change the path in Settings.`);
  const gameDir = path.join(root, 'instances', inst.id);
  fs.mkdirSync(gameDir, { recursive: true });
  const cpath = [...collectLibs(r).jars.map(l => path.join(root, 'libraries', l.path)), path.join(root, 'versions', r.jarId, r.jarId + '.jar')].join(path.delimiter);
  const name = settings.username || 'Player';
  const vars = {
    auth_player_name: name, version_name: id, game_directory: gameDir, assets_root: path.join(root, 'assets'),
    assets_index_name: r.assetIndex.id, auth_uuid: offlineUuid(name), auth_access_token: '0', clientid: '0', auth_xuid: '0',
    user_type: 'legacy', version_type: NAME, natives_directory: path.join(root, 'versions', id, 'natives'),
    launcher_name: NAME, launcher_version: VER, classpath: cpath, user_properties: '{}',
  };
  const args = buildArgs(r, vars, inst.ram || settings.ramMb, settings.jvmArgs);
  emit('Starting Minecraft', 1);
  log(`> ${bin} ${args.slice(0, 3).join(' ')} ...`);
  const child = cp.spawn(bin, args, { cwd: gameDir });
  child.stdout.on('data', d => log(String(d).trimEnd()));
  child.stderr.on('data', d => log(String(d).trimEnd()));
  return child;
}

module.exports = { getJson, download, pool, extract, listVersions, installFabric, launch, ok, mavenPath, offlineUuid, buildArgs, UA };
