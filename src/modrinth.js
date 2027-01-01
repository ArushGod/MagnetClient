'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { getJson, download, pool, extract } = require('./core');
const API = 'https://api.modrinth.com/v2', enc = encodeURIComponent;
const sum = (f, a) => crypto.createHash(a).update(fs.readFileSync(f)).digest('hex');

// Download from one or more URLs and verify the checksum Modrinth publishes.
async function fetchChecked(urls, dest, hashes) {
  const alg = hashes?.sha512 ? 'sha512' : hashes?.sha1 ? 'sha1' : null, want = alg && hashes[alg];
  if (fs.existsSync(dest)) { if (!alg || sum(dest, alg) === want) return; fs.rmSync(dest, { force: true }); }
  let err;
  for (const u of [].concat(urls)) {
    try {
      await download(u, dest);
      if (alg && sum(dest, alg) !== want) throw new Error('Checksum mismatch for ' + path.basename(dest));
      return;
    } catch (e) { err = e; fs.rmSync(dest, { force: true }); }
  }
  throw err;
}

async function search({ query, type, mc, loader, sort, limit }) {
  const facets = [[`project_type:${type}`], [`categories:${loader || 'fabric'}`]];
  if (type === 'mod') { if (mc) facets.push([`versions:${mc}`]); facets.push(['client_side!=unsupported']); }
  const index = sort || (query ? 'relevance' : 'downloads');
  const r = await getJson(`${API}/search?query=${enc(query || '')}&index=${index}&limit=${limit || 20}&facets=${enc(JSON.stringify(facets))}`);
  return r.hits.map(h => ({ id: h.project_id, title: h.title, desc: h.description, author: h.author, downloads: h.downloads, icon: h.icon_url }));
}

// Installs a mod and its required dependencies. Returns [{project,file}] or [{error}] entries.
async function installMod(dir, id, mc, loader, seen = new Set(), depth = 0) {
  if (seen.has(id) || depth > 5) return [];
  seen.add(id);
  const vs = await getJson(`${API}/project/${enc(id)}/version?game_versions=${enc(JSON.stringify([mc]))}&loaders=${enc(JSON.stringify([loader]))}`);
  if (!vs.length) throw new Error(`"${id}" has no ${loader} build for Minecraft ${mc}`);
  const v = vs.find(x => x.version_type === 'release') || vs[0];
  const f = v.files.find(x => x.primary) || v.files[0];
  await fetchChecked(f.url, path.join(dir, path.basename(f.filename)), f.hashes);
  seen.add(v.project_id);
  const out = [{ project: v.project_id, file: path.basename(f.filename) }];
  for (const d of v.dependencies || []) {
    if (d.dependency_type !== 'required') continue;
    try {
      const pid = d.project_id || (d.version_id ? (await getJson(`${API}/version/${d.version_id}`)).project_id : null);
      if (pid) out.push(...await installMod(dir, pid, mc, loader, seen, depth + 1));
    } catch (e) { out.push({ error: e.message }); }
  }
  return out;
}

async function installPack(id, instancesDir, emit) {
  const vs = await getJson(`${API}/project/${enc(id)}/version`);
  const v = vs.find(x => x.version_type === 'release') || vs[0];
  if (!v) throw new Error('This modpack has no versions');
  const f = v.files.find(x => x.primary) || v.files[0];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'magnet-'));
  let dir;
  try {
    emit('Downloading modpack', 0.05);
    const pack = path.join(tmp, 'pack.mrpack');
    await fetchChecked(f.url, pack, f.hashes);
    extract(pack, path.join(tmp, 'x'));
    const idxFile = path.join(tmp, 'x', 'modrinth.index.json');
    if (!fs.existsSync(idxFile)) throw new Error('This is not a valid Modrinth modpack (modrinth.index.json missing)');
    const idx = JSON.parse(fs.readFileSync(idxFile, 'utf8')), dep = idx.dependencies || {};
    if (dep.forge || dep.neoforge || dep['quilt-loader']) throw new Error('This modpack needs Forge, NeoForge or Quilt, which MagnetClient cannot install yet. Pick a Fabric modpack.');
    if (!dep.minecraft) throw new Error('The modpack does not say which Minecraft version it uses');
    const uid = crypto.randomUUID().slice(0, 8);
    dir = path.join(instancesDir, uid);
    fs.mkdirSync(dir, { recursive: true });
    const files = (idx.files || []).filter(x => x.env?.client !== 'unsupported'), failed = [];
    let n = 0;
    await pool(files, 8, async x => {
      const dest = path.resolve(dir, x.path);
      if (!dest.startsWith(path.resolve(dir) + path.sep)) { failed.push(x.path); return; }
      try { await fetchChecked(x.downloads, dest, x.hashes); } catch { failed.push(x.path); }
      emit(`Modpack files ${++n}/${files.length}`, 0.1 + 0.9 * n / files.length);
    });
    if (files.length && failed.length === files.length) throw new Error('No file in the modpack could be downloaded. Check your connection and try again.');
    for (const o of ['overrides', 'client-overrides']) {
      const s = path.join(tmp, 'x', o);
      if (fs.existsSync(s)) fs.cpSync(s, dir, { recursive: true });
    }
    return { id: uid, name: idx.name || 'Modpack', mc: dep.minecraft, loader: dep['fabric-loader'] ? 'fabric' : 'vanilla', loaderVersion: dep['fabric-loader'] || null, failed: failed.length };
  } catch (e) {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
module.exports = { search, installMod, installPack };
