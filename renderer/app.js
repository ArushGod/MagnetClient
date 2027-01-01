'use strict';
const $ = s => document.querySelector(s), api = window.mc;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { page: 'home', db: null, versions: [], logs: [], busy: false, running: false, tab: 'browse', results: null, mods: [], ids: [], q: '', disc: null, prog: { label: 'Ready', pct: 0 } };

// Sidebar pages with icons (SKlauncher-style)
const PAGES = [
  ['home', '⌂', 'Play'],
  ['instances', '▣', 'Installations'],
  ['mods', '⌘', 'Mods'],
  ['packs', '▦', 'Modpacks'],
  ['settings', '⚙', 'Settings'],
  ['status', 'ⓘ', 'About']
];
const CHIPS = [['Keystrokes', 'keystrokes'], ['FPS and CPS HUD', 'hud'], ['Armor HUD', 'armor status'], ['Minimap', 'minimap'], ['Zoom', 'zoom'], ['Better menus', 'mod menu']];
const inst = () => S.db.instances.find(i => i.id === S.db.settings.selected) || null;
const grad = n => { const h = Math.abs([...String(n)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7)) % 360; return `linear-gradient(135deg,hsl(${h} 65% 42%),hsl(${(h + 55) % 360} 75% 22%))`; };
const lname = i => i.loader === 'fabric' ? 'Fabric' : 'Vanilla';
let tt;
function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = err ? 'err' : ''; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => t.hidden = true, err ? 9000 : 3500); }
async function run(fn, okMsg) { try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { toast(e.message, true); } }
async function refresh() { S.db = await api.call('state'); S.running = S.db.running; }
async function loadMods() { const i = inst(); if (i && i.loader === 'fabric') { const r = await run(() => api.call('mods:list', { id: i.id })); S.mods = r ? r.files : []; S.ids = r ? r.ids : []; } else { S.mods = []; S.ids = []; } }
async function loadDisc() { if (S.discBusy) return; S.discBusy = true; try { S.disc = await api.call('discover'); } catch { S.disc = []; } S.discBusy = false; if (S.page === 'home' || S.page === 'packs') render(); }
async function doSearch(type) { const i = inst(); S.results = await run(() => api.call('mods:search', { query: S.q, type, mc: type === 'mod' && i ? i.mc : '', loader: 'fabric' })) || []; render(); }

api.on('progress', p => { S.prog = p; const l = $('#barlabel'), f = $('#barfill'), sl = $('#splash-label'); if (l) l.textContent = p.label; if (f) f.style.width = Math.round((p.pct || 0) * 100) + '%'; if (sl) sl.textContent = p.label || 'Starting Minecraft...'; });
api.on('log', l => { S.logs.push(l); if (S.logs.length > 400) S.logs.shift(); const c = $('#console'); if (c && c.textContent !== undefined) { c.textContent = S.logs.join('\n'); c.scrollTop = c.scrollHeight; } });
api.on('exit', async c => { S.busy = false; S.logs.push(`Game closed (exit code ${c}).`); await refresh(); render(); });

const packTile = r => `<div class="hub-card">
  <div class="cover" style="--art:${grad(r.title)}">${r.icon ? `<img src="${esc(r.icon)}" alt="">` : ''}</div>
  <div class="body">
    <h3>${esc(r.title)}</h3>
    <p>${esc(r.desc)}</p>
    <div class="hub-meta"><span>${Number(r.downloads).toLocaleString()} downloads</span></div>
    <button class="b sm pri" data-a="pinstall" data-id="${esc(r.id)}" style="margin-top:6px">Install</button>
  </div>
</div>`;

function resultList(list, type) {
  if (!list) return '<div class="empty">Search to see results.</div>';
  if (!list.length) return '<div class="empty">Nothing found. Try another search.</div>';
  return list.map(r => {
    const have = type === 'mod' && S.ids.includes(r.id);
    return `<div class="item">${r.icon ? `<img class="ph" src="${esc(r.icon)}" alt="">` : '<div class="ph"></div>'}
      <div class="t"><b>${esc(r.title)}</b> <span class="mut">by ${esc(r.author)}, ${Number(r.downloads).toLocaleString()} downloads</span>
      <p>${esc(r.desc)}</p></div>
      <button class="b sm ${have ? '' : 'pri'}" ${have ? 'disabled' : ''} data-a="${type === 'mod' ? 'minstall' : 'pinstall'}" data-id="${esc(r.id)}">${have ? 'Installed' : 'Install'}</button></div>`;
  }).join('');
}

const views = {
  home() {
    const i = inst(), list = S.db.instances, name = S.db.settings.username || 'Player';
    const tiles = list.slice(0,4).map(x => `<button class="mc-instance ${x.id === S.db.settings.selected ? 'active' : ''}" data-a="select" data-id="${x.id}">
      <span class="mc-instance-art"><span>${lname(x) === 'Fabric' ? 'F' : 'V'}</span></span>
      <span class="mc-instance-meta"><b>${esc(x.name)}</b><small>${esc(x.mc)} · ${lname(x)}</small></span>
      <span class="mc-instance-arrow">${x.id === S.db.settings.selected ? '●' : '›'}</span>
    </button>`).join('');
    const featured = S.disc === null
      ? '<div class="mc-empty">Loading community modpacks…</div>'
      : S.disc.length ? S.disc.slice(0,2).map(packTile).join('')
      : '<div class="mc-empty">Community content is unavailable right now.</div>';
    return `
      <div class="mc-home">
        <header class="mc-greeting">
          <div><span class="mc-kicker">MAGNETCLIENT / JAVA EDITION</span><h1>Welcome back, ${esc(name)}</h1><p>Pick your setup. Jump straight into the game.</p></div>
          <button class="mc-account-chip" data-a="account"><span class="mc-avatar">${esc(name.slice(0,1).toUpperCase())}</span><span><b>${esc(name)}</b><small>OFFLINE PROFILE</small></span><span class="mc-chevron">⌄</span></button>
        </header>

        <section class="mc-hero">
          <div class="mc-hero-art" aria-hidden="true">
            <svg class="mc-world-scene" viewBox="0 0 1000 520" preserveAspectRatio="xMidYMid slice">
              <defs>
                <linearGradient id="skyGlow" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#183f69"/><stop offset=".55" stop-color="#102b4b"/><stop offset="1" stop-color="#091727"/></linearGradient>
                <radialGradient id="moonGlow"><stop stop-color="#d9f5ff" stop-opacity=".95"/><stop offset=".35" stop-color="#7bcfff" stop-opacity=".55"/><stop offset="1" stop-color="#3e9ee9" stop-opacity="0"/></radialGradient>
                <linearGradient id="grassTop" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#9be58a"/><stop offset="1" stop-color="#398e72"/></linearGradient>
                <linearGradient id="soilSide" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#795e53"/><stop offset="1" stop-color="#302f42"/></linearGradient>
                <linearGradient id="water" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#4cc8e9"/><stop offset="1" stop-color="#17619d"/></linearGradient>
                <filter id="softGlow"><feGaussianBlur stdDeviation="24"/></filter>
              </defs>
              <rect width="1000" height="520" fill="url(#skyGlow)"/>
              <circle cx="735" cy="150" r="190" fill="url(#moonGlow)"/>
              <circle cx="735" cy="150" r="63" fill="#bdeeff" opacity=".88"/>
              <circle cx="735" cy="150" r="55" fill="#d8f6ff"/>
              <g fill="#d6efff" opacity=".75">
                <circle cx="112" cy="92" r="2"/><circle cx="215" cy="162" r="1.6"/><circle cx="340" cy="76" r="2"/>
                <circle cx="472" cy="130" r="1.5"/><circle cx="570" cy="55" r="2"/><circle cx="865" cy="60" r="1.7"/>
                <circle cx="925" cy="236" r="2"/><circle cx="650" cy="230" r="1.4"/><circle cx="305" cy="238" r="1.5"/>
              </g>
              <path d="M0 330 120 230 215 295 340 190 460 310 585 218 700 310 825 205 1000 330V520H0Z" fill="#173a57" opacity=".82"/>
              <path d="M0 375 160 280 270 360 420 260 560 365 710 265 850 360 1000 275V520H0Z" fill="#102b43"/>
              <g opacity=".55" stroke="#7ed7ff" stroke-width="2" fill="none">
                <path d="M0 402H1000M0 438H1000M0 474H1000" stroke-opacity=".14"/>
                <path d="M520 520 680 350M650 520 750 350M790 520 825 350M920 520 900 350" stroke-opacity=".2"/>
              </g>
              <g transform="translate(470 220)">
                <ellipse cx="190" cy="205" rx="280" ry="40" fill="#37aee9" opacity=".22" filter="url(#softGlow)"/>
                <path d="M-40 95 125 20 355 60 420 135 245 215 20 180Z" fill="url(#soilSide)" stroke="#9bd9e8" stroke-opacity=".35" stroke-width="2"/>
                <path d="M-40 95 125 20 355 60 420 135 245 215 20 180Z" fill="none" stroke="#b9e7d5" stroke-opacity=".4" stroke-width="2"/>
                <path d="M-40 95 125 20 355 60 420 135 245 215 20 180Z" fill="url(#grassTop)" opacity=".95"/>
                <path d="M-40 95 125 20 355 60 420 135 245 215 20 180Z" fill="#a7e99b" opacity=".22"/>
                <path d="M20 180 245 215 245 247 20 212Z" fill="#4c3e43"/>
                <path d="M245 215 420 135 420 168 245 247Z" fill="#302f40"/>
                <path d="M80 111 145 80 212 94 145 126Z" fill="#d4f4a6"/>
                <path d="M145 126 212 94 212 129 145 161Z" fill="#477e68"/>
                <path d="M145 126 145 161 80 146 80 111Z" fill="#7cb978"/>
                <path d="M285 100 326 82 365 91 324 111Z" fill="#c3f2a8"/>
                <path d="M324 111 365 91 365 118 324 139Z" fill="#447d6a"/>
                <path d="M324 111 324 139 285 128 285 100Z" fill="#78b879"/>
                <g transform="translate(205 8)">
                  <path d="M0 40V-10" stroke="#694c3e" stroke-width="12"/>
                  <path d="M-34 8 0-35 34 8 0 30Z" fill="#65bd83"/>
                  <path d="M-27-20 0-55 27-20 0 0Z" fill="#8ce0a0"/>
                  <path d="M0 0 27-20 27 8 0 30Z" fill="#367f70"/>
                </g>
                <g transform="translate(65 42) scale(.72)">
                  <path d="M0 40V-10" stroke="#694c3e" stroke-width="12"/>
                  <path d="M-34 8 0-35 34 8 0 30Z" fill="#65bd83"/>
                  <path d="M-27-20 0-55 27-20 0 0Z" fill="#8ce0a0"/>
                  <path d="M0 0 27-20 27 8 0 30Z" fill="#367f70"/>
                </g>
              </g>
              <g transform="translate(830 300)" opacity=".8">
                <path d="M0 40V-18" stroke="#8b654c" stroke-width="10"/>
                <path d="M-28-3 0-42 28-3 0 15Z" fill="#4d9c83"/>
                <path d="M-22-28 0-58 22-28 0-10Z" fill="#80d69a"/>
              </g>
              <path d="M0 490Q240 430 430 475T1000 450V520H0Z" fill="#081725" opacity=".7"/>
            </svg>
            <div class="mc-art-label"><span class="mc-art-live"></span><span>MAGNETCLIENT WORLDS</span><b>THE OVERWORLD</b><small>BUILD · EXPLORE · CREATE</small></div>
            <div class="mc-art-coordinate">X 248&nbsp;&nbsp; Y 72&nbsp;&nbsp; Z -104</div>
          </div>
          <div class="mc-hero-copy">
            <span class="mc-pill"><i></i> READY TO PLAY</span>
            <div class="mc-hero-title">YOUR NEXT<br><em>ADVENTURE</em><br>STARTS HERE.</div>
            <p>${i ? `Currently selected: <b>${esc(i.name)}</b> · Minecraft ${esc(i.mc)} ${lname(i)}` : 'Create a game profile to get started with MagnetClient.'}</p>
            <div class="mc-hero-actions">
              <button class="mc-play-button" data-a="${i ? 'play' : 'newinst'}" ${S.busy ? 'disabled' : ''}><span>▶</span> ${S.running ? 'GAME RUNNING' : S.busy ? 'PREPARING…' : i ? 'PLAY NOW' : 'CREATE PROFILE'}</button>
              <button class="mc-ghost-button" data-a="goto" data-p="instances">MANAGE INSTALLATIONS</button>
            </div>
          </div>
          <div class="mc-hero-version"><span>SELECTED VERSION</span><b>${i ? esc(i.mc) : '—'}</b><small>${i ? lname(i).toUpperCase() : 'NO INSTALLATION'}</small></div>
        </section>

        <section class="mc-section">
          <div class="mc-section-head"><div><span class="mc-kicker">YOUR GAME</span><h2>Installations</h2></div><button class="mc-link" data-a="newinst">＋ NEW INSTALLATION</button></div>
          <div class="mc-install-grid">${tiles || '<div class="mc-empty">No installations yet. Create one to begin.</div>'}
            <button class="mc-add-install" data-a="newinst"><span>＋</span><b>Add installation</b><small>Choose a Minecraft version and loader</small></button>
          </div>
        </section>

        <section class="mc-section mc-discover-section">
          <div class="mc-section-head"><div><span class="mc-kicker">EXPAND YOUR GAME</span><h2>Discover</h2></div><button class="mc-link" data-a="goto" data-p="packs">EXPLORE MODPACKS ↗</button></div>
          <div class="mc-discover-grid">
            <article class="mc-discover-card mc-mods-card"><div class="mc-discover-icon">⌘</div><div><b>Mods & enhancements</b><p>Find performance, utility and visual mods for your Fabric installations.</p><button data-a="goto" data-p="mods">BROWSE MODS →</button></div></article>
            <article class="mc-discover-card mc-packs-card"><div class="mc-discover-icon">▦</div><div><b>Community modpacks</b><p>Discover curated packs and install them as separate game profiles.</p><button data-a="goto" data-p="packs">BROWSE MODPACKS →</button></div></article>
          </div>
          <div class="mc-featured">${featured}</div>
        </section>
        <details class="console-details"><summary>Launcher diagnostics</summary><pre id="console" aria-label="Game log">${esc(S.logs.join('\\n'))}</pre></details>
      </div>`;
  },

  instances() {
    const cards = S.db.instances.map(i => `<div class="card ${i.id === S.db.settings.selected ? 'sel' : ''}">
      <div class="art" style="--art:${grad(i.name)}"></div>
      <div class="cb">
        <h3>${esc(i.name)}</h3>
        <div class="row"><span class="tag">${esc(i.mc)}</span><span class="tag">${lname(i)}</span></div>
        <div class="row">
          <button class="b sm" data-a="select" data-id="${i.id}">${i.id === S.db.settings.selected ? 'Selected' : 'Select'}</button>
          <button class="b sm" data-a="folder" data-id="${i.id}">Folder</button>
          ${i.loader !== 'fabric' ? `<button class="b sm" data-a="tofabric" data-id="${i.id}">Switch to Fabric</button>` : ''}
          <button class="b sm danger" data-a="del" data-id="${i.id}">Delete</button>
        </div>
      </div>
    </div>`).join('');
    return `<h1>Instances</h1><p class="sub">Each instance keeps its own worlds, mods and settings.</p>
      <p style="margin-bottom:16px"><button class="b pri" data-a="newinst">New instance</button></p>
      ${cards ? `<div class="grid">${cards}</div>` : '<div class="empty">No instances yet. Create one to pick a Minecraft version and loader.</div>'}`;
  },

  mods() {
    const i = inst();
    if (!i) return '<h1>Mods</h1><div class="empty">Select or create an instance first.</div>';
    if (i.loader !== 'fabric') return `<h1>Mods</h1><div class="empty">"${esc(i.name)}" is a Vanilla instance and cannot use mods.<p style="margin-top:12px"><button class="b pri" data-a="tofabric" data-id="${i.id}">Switch to Fabric</button></p></div>`;
    const tabs = `<div class="row" style="margin-bottom:14px">
      <button class="b ${S.tab === 'browse' ? 'on' : ''}" data-a="tab" data-t="browse">Browse Modrinth</button>
      <button class="b ${S.tab === 'installed' ? 'on' : ''}" data-a="tab" data-t="installed">Installed (${S.mods.length})</button>
    </div>`;
    let body;
    if (S.tab === 'installed') {
      body = S.mods.length
        ? S.mods.map(f => `<div class="item"><div class="t"><b>${esc(f.replace('.disabled', ''))}</b><p>${f.endsWith('.disabled') ? 'Disabled' : 'Enabled'}</p></div>
            <button class="b sm" data-a="mtoggle" data-f="${esc(f)}">${f.endsWith('.disabled') ? 'Enable' : 'Disable'}</button>
            <button class="b sm danger" data-a="mremove" data-f="${esc(f)}">Remove</button></div>`).join('')
        : '<div class="empty">No mods installed in this instance yet.</div>';
    } else {
      body = `<div class="row" style="margin-bottom:12px">
          <input id="q" type="text" placeholder="Search mods for ${esc(i.mc)}" value="${esc(S.q)}" style="width:320px">
          <button class="b pri" data-a="msearch">Search</button>
        </div>
        <div class="chips">${CHIPS.map(([n, q]) => `<button class="chip ${S.q === q ? 'on' : ''}" data-a="chip" data-q="${esc(q)}">${esc(n)}</button>`).join('')}</div>
        ${resultList(S.results, 'mod')}`;
    }
    return `<h1>Mods</h1><p class="sub">For <b>${esc(i.name)}</b> · Minecraft ${esc(i.mc)} Fabric</p>${tabs}${body}`;
  },

  packs() {
    const disc = S.disc === null
      ? '<div class="empty">Loading popular modpacks...</div>'
      : S.disc.length
        ? `<div class="hub-grid">${S.disc.map(packTile).join('')}</div>`
        : '<div class="empty">Could not load modpacks.</div>';
    return `<h1>Modpacks</h1><p class="sub">Popular Fabric modpacks from Modrinth. Install creates a new instance.</p>
      <div class="row" style="margin-bottom:16px">
        <input id="q" type="text" placeholder="Search modpacks" value="${esc(S.q)}" style="width:280px">
        <button class="b pri" data-a="psearch">Search</button>
      </div>
      ${S.results ? resultList(S.results, 'modpack') : disc}`;
  },

  settings() {
    const s = S.db.settings;
    return `<h1>Settings</h1><p class="sub">Launcher and Java options.</p>
      <label class="f"><span>Player name (offline)</span><input type="text" id="uname" value="${esc(s.username)}" maxlength="16"></label>
      <label class="f"><span>Memory (MB) — <b id="ramv">${s.ramMb}</b></span><input type="range" id="ram" min="1024" max="16384" step="256" value="${s.ramMb}"></label>
      <label class="f"><span>Java path (leave empty for auto)</span>
        <div class="row"><input type="text" id="java" value="${esc(s.javaPath || '')}" style="flex:1"><button class="b sm" data-a="browsejava">Browse</button></div>
      </label>
      <label class="f"><span>JVM arguments</span><input type="text" id="jvm" value="${esc(s.jvmArgs || '')}"></label>
      <label class="f" style="flex-direction:row;align-items:center;gap:10px">
        <input type="checkbox" id="close" ${s.closeOnLaunch ? 'checked' : ''}> <span>Close launcher when game starts</span>
      </label>
      <div class="row" style="margin-top:12px">
        <button class="b" data-a="root">Open data folder</button>
        <button class="b" data-a="openlog">Open launcher log</button>
      </div>`;
  },

  status() {
    const I = ['p-impl', 'Untested'], OK = ['p-ok', 'Confirmed'], P = ['p-ph', 'Placeholder'], N = ['p-no', 'Not available'];
    const rows = [
      ['Launcher window and starting Minecraft', OK],
      ['Instances: create, select, delete, switch to Fabric', I],
      ['Fabric install and launch', I],
      ['Modrinth mod search, install, dependencies, checksum check', I],
      ['Installed mods: enable, disable, remove', I],
      ['Modrinth .mrpack install (Fabric packs)', I],
      ['One-click performance packs', I],
      ['In-game Feather-style HUD and menus (needs mods, cannot be done by a launcher)', ['p-ph', 'Partial']],
      ['Offline username profiles (no password required)', OK],
      ['Forge, NeoForge, Quilt', P],
      ['Automatic Java download', P],
      ['Skins, news, themes, languages', P],
      ['CurseForge, auto-update, crash analysis', N],
      ['Minecraft 1.6 and older', N]
    ];
    return `<h1>Status</h1><p class="sub">Confirmed means it was reported working on a real PC. Untested means the code exists but has not been verified yet.</p>
      <div class="st">${rows.map(r => `<div>${r[0]}</div><span class="pill ${r[1][0]}">${r[1][1]}</span>`).join('')}</div>`;
  },
};

function renderDock() {
  const i = inst(), L = S.db.instances;
  const who = i
    ? `<div class="mc-dock-mark">MC</div><div class="mc-dock-info"><select id="dock-inst" aria-label="Select installation">${L.map(x => `<option value="${x.id}" ${x.id === i.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select><small>Minecraft ${esc(i.mc)} · ${lname(i)}</small></div>`
    : '<div class="mc-dock-mark">MC</div><div class="mc-dock-info"><b>No installation selected</b><small>Create an installation to play</small></div>';
  const btn = !i ? '<button class="mc-dock-play" data-a="newinst">CREATE</button>' : S.running
    ? '<button class="mc-dock-play stop" data-a="stop">STOP GAME</button>'
    : `<button class="mc-dock-play" data-a="play" ${S.busy ? 'disabled' : ''}>${S.busy ? 'PREPARING…' : '▶  PLAY'}</button>`;
  $('#dock').innerHTML = `<div class="mc-dock-left">${who}</div><div class="mc-dock-progress"><span id="barlabel">${esc(S.prog.label)}</span><div class="track"><i id="barfill" style="width:${Math.round((S.prog.pct || 0) * 100)}%"></i></div></div><div class="mc-dock-right">${btn}</div>`;
}

function render() {
  // Sidebar nav with icons
  $('#nav').innerHTML = PAGES.map(([k, icon, title]) =>
    `<button data-page="${k}" class="${S.page === k ? 'on' : ''}" title="${title}"><span class="nav-icon">${icon}</span><span class="nav-label">${title}</span></button>`
  ).join('');
  $('#main').innerHTML = views[S.page]();
  $('#topbar-right').innerHTML = `<button class="account-pill" data-a="account"><span class="account-avatar">MC</span><span><b>${esc(S.db.settings.username || 'Player')}</b><small>OFFLINE MODE</small></span><span class="account-caret">⌄</span></button>`;
  renderDock();
  if ((S.page === 'home' || S.page === 'packs') && S.disc === null) loadDisc();
}

function modal(html) { const m = $('#modal'); m.innerHTML = `<div class="box">${html}</div>`; m.hidden = false; }
const close = () => $('#modal').hidden = true;

function newInstModal() {
  const opts = all => S.versions.filter(v => all || v.type === 'release').map(v => `<option>${esc(v.id)}</option>`).join('');
  modal(`<h1 style="font-size:20px;margin-bottom:14px">New instance</h1>
    <label class="f"><span>Name</span><input type="text" id="n-name" value="My instance"></label>
    <label class="f"><span>Minecraft version</span><select id="n-mc">${opts(false)}</select></label>
    <label class="f"><span><input type="checkbox" id="n-snap"> Show snapshots and old versions</span></label>
    <label class="f"><span>Loader</span>
      <select id="n-loader">
        <option value="fabric">Fabric (mods supported)</option>
        <option value="vanilla">Vanilla</option>
        <option disabled>Forge (not available yet)</option>
        <option disabled>NeoForge (not available yet)</option>
        <option disabled>Quilt (not available yet)</option>
      </select>
    </label>
    <div class="row" style="margin-top:8px"><button class="b pri" data-a="create">Create</button><button class="b" data-a="cancel">Cancel</button></div>`);
}

function summary(title, out) {
  modal(`<h1 style="font-size:20px">${esc(title)}</h1>
    <p>${out.ok.length} installed.${out.failed.length ? ` ${out.failed.length} could not be installed:` : ''}</p>
    ${out.failed.length ? `<ul class="mut">${out.failed.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
    <div style="margin-top:12px"><button class="b pri" data-a="cancel">Done</button></div>`);
}

document.addEventListener('click', async e => {
  const pg = e.target.closest('[data-page]');
  if (pg) { S.page = pg.dataset.page; S.results = null; S.q = ''; S.tab = 'browse'; if (S.page === 'mods') await loadMods(); return render(); }
  const el = e.target.closest('[data-a]'); if (!el) return;
  const a = el.dataset.a, id = el.dataset.id, i = inst();
  if (a === 'cancel') return close();
  if (a === 'account') {
    modal(`<div class="account-modal"><div class="eyebrow gold">PLAYER IDENTITY</div><h1>Choose your profile</h1><p class="sub">Use an offline username for local play. This mode does not use a Minecraft password or authenticate ownership.</p>
      <label class="f"><span>OFFLINE USERNAME</span><input type="text" id="profile-name" maxlength="16" value="${esc(S.db.settings.username || 'Player')}" autocomplete="off"></label>
      <div class="account-note">ⓘ Offline profiles are for offline-mode servers and local testing. Online-mode servers require a valid Microsoft-authenticated Minecraft account.</div>
      <div class="row" style="margin-top:18px"><button class="b pri" data-a="saveprofile">SAVE PROFILE</button><button class="b" data-a="cancel">CANCEL</button></div>
    </div>`); return;
  }
  if (a === 'saveprofile') {
    const username = ($('#profile-name').value || '').replace(/[^\\w]/g, '').slice(0,16);
    if (!username) return toast('Enter a valid username.', true);
    await api.call('settings:save', { username }); await refresh(); close(); render(); toast('Offline profile saved'); return;
  }
  if (a === 'goto') { S.page = el.dataset.p; S.results = null; if (S.page === 'mods') await loadMods(); return render(); }
  if (a === 'newinst') { if (!S.versions.length) await run(async () => S.versions = await api.call('versions')); if (S.versions.length) newInstModal(); return; }
  if (a === 'create') { const r = await run(() => api.call('instance:create', { name: $('#n-name').value.trim(), mc: $('#n-mc').value, loader: $('#n-loader').value }), 'Instance created'); if (r) { close(); await refresh(); await loadMods(); render(); } return; }
  if (a === 'select') { await api.call('instance:select', { id }); await refresh(); await loadMods(); return render(); }
  if (a === 'folder') return run(() => api.call('instance:folder', { id }));
  if (a === 'root') return run(() => api.call('root:folder'));
  if (a === 'openlog') return run(() => api.call('log:open'));
  if (a === 'tofabric') { await run(() => api.call('instance:update', { id, loader: 'fabric' }), 'Switched to Fabric'); await refresh(); await loadMods(); return render(); }
  if (a === 'del') { if (confirm('Delete this instance? Its worlds and mods will be deleted too.')) { await api.call('instance:delete', { id, files: true }); await refresh(); await loadMods(); render(); } return; }
  if (a === 'play') {
    S.busy = true; S.logs = [];
    const sp = $('#splash'); if (sp) { sp.hidden = false; $('#splash-label').textContent = 'Starting Minecraft...'; }
    render();
    await run(() => api.call('game:launch', { id: i.id }));
    await refresh();
    S.busy = false;
    // keep splash briefly then hide (game window is opening)
    setTimeout(() => { if (sp) sp.hidden = true; }, 1200);
    return render();
  }
  if (a === 'stop') return api.call('game:stop');
  if (a === 'tab') { S.tab = el.dataset.t; S.results = null; if (S.tab === 'installed') await loadMods(); return render(); }
  if (a === 'mtoggle' || a === 'mremove') { await run(() => api.call(a === 'mtoggle' ? 'mods:toggle' : 'mods:remove', { id: i.id, file: el.dataset.f })); await loadMods(); return render(); }
  if (a === 'msearch' || a === 'psearch') { S.q = $('#q').value; el.disabled = true; return doSearch(a === 'msearch' ? 'mod' : 'modpack'); }
  if (a === 'chip') { S.q = el.dataset.q; return doSearch('mod'); }
  if (a === 'minstall') {
    el.disabled = true; el.textContent = 'Installing';
    const r = await run(() => api.call('mods:install', { projectId: id, id: i.id }));
    if (r) { const bad = r.filter(x => x.error); toast(bad.length ? `Installed, but ${bad.length} dependency problem(s): ${bad[0].error}` : `Installed ${r.length} file(s)`, bad.length > 0); }
    await loadMods(); return render();
  }
  if (a === 'preset') { const out = await run(() => api.call('preset:install', { id: i.id, preset: el.dataset.p })); if (out) { await loadMods(); summary(el.dataset.p === 'plus' ? 'Performance + extras' : 'Performance pack', out); } return; }
  if (a === 'pinstall') {
    el.disabled = true; el.textContent = 'Installing';
    const r = await run(() => api.call('pack:install', { projectId: id }));
    if (r) { toast(r.failed ? `"${r.name}" added, but ${r.failed} file(s) failed to download` : `"${r.name}" added to your instances`, !!r.failed); await refresh(); await loadMods(); S.page = 'home'; }
    return render();
  }
  if (a === 'browsejava') { const p = await api.call('dialog:java'); if (p) { await api.call('settings:save', { javaPath: p }); await refresh(); render(); } }
});

document.addEventListener('change', async e => {
  if (e.target.id === 'dock-inst') { await api.call('instance:select', { id: e.target.value }); await refresh(); await loadMods(); return render(); }
  const m = { ram: ['ramMb', v => +v.value], java: ['javaPath', v => v.value.trim()], jvm: ['jvmArgs', v => v.value], close: ['closeOnLaunch', v => v.checked], uname: ['username', v => v.value.replace(/[^\w]/g, '').slice(0, 16) || 'Player'] }[e.target.id];
  if (m) { await api.call('settings:save', { [m[0]]: m[1](e.target) }); await refresh(); }
  if (e.target.id === 'n-snap') { const all = e.target.checked; $('#n-mc').innerHTML = S.versions.filter(v => all || v.type === 'release').map(v => `<option>${esc(v.id)}</option>`).join(''); }
});
document.addEventListener('input', e => { if (e.target.id === 'ram') $('#ramv').textContent = e.target.value + ' MB'; });
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'q') document.querySelector('[data-a=msearch],[data-a=psearch]')?.click();
  if (e.key === 'Escape') close();
});

(async () => { await refresh(); await loadMods(); render(); run(async () => S.versions = await api.call('versions')); })();
