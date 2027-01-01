const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os'), crypto = require('crypto');
const core = require('./src/core'), mod = require('./src/modrinth');

const ROOT = path.join(app.getPath('appData'), '.magnetclient');
const IDIR = path.join(ROOT, 'instances'), DB = path.join(ROOT, 'launcher.json'), LOG = path.join(ROOT, 'launcher.log');
const DEFAULTS = { username: 'Player', ramMb: 4096, javaPath: '', jvmArgs: '', closeOnLaunch: false, selected: null };
const PRESETS = {
  performance: ['fabric-api', 'sodium', 'lithium', 'ferrite-core', 'immediatelyfast', 'entityculling', 'dynamic-fps', 'modmenu'],
  plus: ['fabric-api', 'sodium', 'lithium', 'ferrite-core', 'immediatelyfast', 'entityculling', 'dynamic-fps', 'modmenu', 'sodium-extra', 'zoomify', 'appleskin'],
};
let db = { settings: { ...DEFAULTS }, instances: [] }, win, running = null, disc = null;

function load() { try { const d = JSON.parse(fs.readFileSync(DB, 'utf8')); db = { settings: { ...DEFAULTS, ...d.settings }, instances: d.instances || [] }; } catch {} }
function save() { fs.mkdirSync(ROOT, { recursive: true }); fs.writeFileSync(DB, JSON.stringify(db, null, 2)); }
function note(line) { try { fs.mkdirSync(ROOT, { recursive: true }); fs.appendFileSync(LOG, `[${new Date().toISOString()}] ${line}\n`); } catch {} }
const send = (ch, d) => win && !win.isDestroyed() && win.webContents.send(ch, d);
const emit = (label, pct) => send('progress', { label, pct });
const log = line => { send('log', line); note(line); };
const inst = id => { const i = db.instances.find(x => x.id === id); if (!i) throw new Error('Instance not found'); return i; };
const modsDir = id => path.join(IDIR, id, 'mods'), mf = id => path.join(IDIR, id, '.magnet-mods.json');
function add(i) { db.instances.push({ ram: null, versionId: null, loaderVersion: null, created: Date.now(), lastPlayed: null, ...i }); db.settings.selected = db.settings.selected || i.id; save(); }
function readMf(id) { try { return JSON.parse(fs.readFileSync(mf(id), 'utf8')); } catch { return {}; } }
function record(id, rs) {
  const m = readMf(id);
  for (const r of rs) if (r.project) m[r.project] = [...new Set([...(m[r.project] || []), r.file])];
  fs.mkdirSync(path.dirname(mf(id)), { recursive: true }); fs.writeFileSync(mf(id), JSON.stringify(m));
}

// Install MagnetClient title-screen resource pack into an instance
function installTitlePack(id) {
  const packZip = path.join(__dirname, 'resourcepack', 'MagnetClient-Title.zip');
  const destDir = path.join(IDIR, id, 'resourcepacks');
  const dest = path.join(destDir, 'MagnetClient-Title.zip');
  if (!fs.existsSync(packZip)) return false;
  fs.mkdirSync(destDir, { recursive: true });
  if (!fs.existsSync(dest)) {
    fs.copyFileSync(packZip, dest);
    note('Installed MagnetClient title pack into ' + id);
  }
  // Also try to enable it in options.txt if it exists
  const opts = path.join(IDIR, id, 'options.txt');
  try {
    let o = fs.existsSync(opts) ? fs.readFileSync(opts, 'utf8') : '';
    if (!o.includes('MagnetClient-Title')) {
      // resourcePacks line
      if (/resourcePacks:/.test(o)) {
        o = o.replace(/resourcePacks:\[([^\]]*)\]/, (m, inner) => {
          const items = inner.split(',').map(s => s.trim()).filter(Boolean);
          items.unshift('"file/MagnetClient-Title.zip"');
          return 'resourcePacks:[' + items.join(',') + ']';
        });
      } else {
        o += '\nresourcePacks:["file/MagnetClient-Title.zip"]\n';
      }
      fs.writeFileSync(opts, o);
    }
  } catch (e) { note('Could not auto-enable resource pack: ' + e.message); }
  return true;
}

function fabricOnly(i) { if (i.loader !== 'fabric') throw new Error('Mods need a Fabric instance. Use "Switch to Fabric" on the instance.'); }

function h(name, fn) {
  ipcMain.handle(name, async (_, a) => {
    try { return await fn(a || {}); }
    catch (e) { note(`ERROR ${name}: ${e.stack || e}`); return { __err: e.message || String(e) }; }
  });
}
h('state', () => ({ ...db, running: !!running, root: ROOT }));
h('versions', () => core.listVersions());
h('settings:save', s => { db.settings = { ...db.settings, ...s }; save(); });
h('instance:create', ({ name, mc, loader }) => {
  if (!name || !mc) throw new Error('Name and Minecraft version are required');
  const id = crypto.randomUUID().slice(0, 8); add({ id, name, mc, loader: loader || 'vanilla' });
  db.settings.selected = id; save(); fs.mkdirSync(path.join(IDIR, id), { recursive: true }); return id;
});
h('instance:update', ({ id, loader, name }) => {
  const i = inst(id);
  if (loader) { i.loader = loader; i.versionId = null; i.loaderVersion = null; }
  if (name) i.name = name;
  save();
});
h('instance:delete', ({ id, files }) => {
  db.instances = db.instances.filter(i => i.id !== id);
  if (db.settings.selected === id) db.settings.selected = db.instances[0]?.id || null;
  if (files) fs.rmSync(path.join(IDIR, id), { recursive: true, force: true });
  save();
});
h('instance:select', ({ id }) => { inst(id); db.settings.selected = id; save(); });
h('instance:folder', ({ id }) => { const d = path.join(IDIR, id); fs.mkdirSync(d, { recursive: true }); return shell.openPath(d); });
h('root:folder', () => { fs.mkdirSync(ROOT, { recursive: true }); return shell.openPath(ROOT); });
h('log:open', () => { note('log opened'); return shell.openPath(LOG); });
h('dialog:java', async () => { const r = await dialog.showOpenDialog(win, { filters: [{ name: 'java.exe', extensions: ['exe'] }], properties: ['openFile'] }); return r.canceled ? null : r.filePaths[0]; });

h('game:launch', async ({ id }) => {
  if (running) throw new Error('Minecraft is already running');
  const i = inst(id); running = true;
  try {
    const child = await core.launch({ root: ROOT, inst: i, settings: db.settings, emit, log });
    running = child; i.lastPlayed = Date.now(); save();
    child.on('exit', code => { running = null; send('exit', code); emit('Ready', 0); if (win) win.restore(); });
    child.on('error', e => { running = null; send('exit', -1); log('Launch error: ' + e.message); });
    if (db.settings.closeOnLaunch && win) win.minimize();
  } catch (e) { running = null; emit('Ready', 0); throw e; }
});
h('game:stop', () => { if (running && running.kill) running.kill(); });

h('discover', async () => disc || (disc = await mod.search({ type: 'modpack', query: '', sort: 'downloads', limit: 8, loader: 'fabric' })));
h('mods:search', a => mod.search(a));
h('mods:install', async ({ projectId, id }) => {
  const i = inst(id); fabricOnly(i);
  emit('Installing mod', 0.4);
  try { const r = await mod.installMod(modsDir(id), projectId, i.mc, 'fabric'); record(id, r); return r; } finally { emit('Ready', 0); }
});
h('mods:list', ({ id }) => {
  const d = modsDir(id), files = fs.existsSync(d) ? fs.readdirSync(d).filter(f => /\.jar(\.disabled)?$/.test(f)) : [], m = readMf(id);
  return { files, ids: Object.keys(m).filter(k => m[k].some(f => files.includes(f) || files.includes(f + '.disabled'))) };
});
h('mods:toggle', ({ id, file }) => { const f = path.join(modsDir(id), path.basename(file)); fs.renameSync(f, f.endsWith('.disabled') ? f.slice(0, -9) : f + '.disabled'); });
h('mods:remove', ({ id, file }) => fs.rmSync(path.join(modsDir(id), path.basename(file)), { force: true }));
h('preset:install', async ({ id, preset }) => {
  const i = inst(id); fabricOnly(i);
  const list = PRESETS[preset]; if (!list) throw new Error('Unknown pack');
  const seen = new Set(), out = { ok: [], failed: [] };
  try {
    for (const [n, slug] of list.entries()) {
      emit(`Installing ${slug}`, n / list.length);
      try { record(id, (await mod.installMod(modsDir(id), slug, i.mc, 'fabric', seen)).filter(r => !r.error)); out.ok.push(slug); }
      catch (e) { out.failed.push(`${slug}: ${e.message}`); }
    }
    const opt = path.join(IDIR, id, 'options.txt'); // sensible defaults, only if the game has not created its own yet
    if (!fs.existsSync(opt)) fs.writeFileSync(opt, 'maxFps:260\nenableVsync:false\nrenderDistance:12\n');
  } finally { emit('Ready', 0); }
  return out;
});
h('pack:install', async ({ projectId }) => {
  const ram = Math.max(2048, Math.min(6144, Math.floor(os.totalmem() / 1048576 * 0.6 / 512) * 512));
  try {
    const p = await mod.installPack(projectId, IDIR, emit);
    add({ id: p.id, name: p.name, mc: p.mc, loader: p.loader, loaderVersion: p.loaderVersion, ram });
    db.settings.selected = p.id; save();
    return { name: p.name, failed: p.failed };
  } finally { emit('Ready', 0); }
});

app.whenReady().then(() => {
  load(); save(); note('MagnetClient started');
  win = new BrowserWindow({
    width: 1180, height: 740, minWidth: 940, minHeight: 620, backgroundColor: '#080a0f',
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#080a0f', symbolColor: '#e8eaee', height: 44 },
    autoHideMenuBar: true, title: 'MagnetClient', icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
});
app.on('window-all-closed', () => app.quit());
