/* =========================================================
   CRONACHE DEL TAVOLO — logica dell'applicazione
   ========================================================= */
'use strict';

const STORE_KEY = 'cronache_eroi_v1';
const DRAFT_KEY = 'cronache_bozza_v1';

/* ---------------- utilità ---------------- */
const $ = s => document.querySelector(s);
/* risultato di un dado fisico scritto a mano: intero tra min e max, altrimenti avviso */
const readDie = (sel, max, min = 1) => {
  const el = document.querySelector(sel), v = parseInt(el?.value);
  if (!Number.isInteger(v) || v < min || v > max) { App.toast(`Scrivi il risultato del dado: un numero da ${min} a ${max}`); el?.focus(); return null; }
  return v;
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const modOf = s => Math.floor((s - 10) / 2);
const sgn = n => (n >= 0 ? '+' : '−') + Math.abs(n);
const d = n => 1 + Math.floor(Math.random() * n);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const byId = (arr, id) => arr.find(x => x.id === id);
const abName = id => byId(ABILITIES, id).name;
const abShort = id => byId(ABILITIES, id).short;
const skillName = id => byId(SKILLS, id).name;
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const fmtKg = n => (Math.round(n * 10) / 10).toString().replace('.', ',');
const findWeapon = n => WEAPONS.find(w => w.n.toLowerCase() === String(n).toLowerCase());
const findArmor = n => ARMORS.find(a => a.n.toLowerCase() === String(n).toLowerCase());

/* SVG d20 */
const D20 = (fill = '#ffe9b8') => `<svg viewBox="0 0 64 64" fill="none" stroke="${fill}" stroke-width="2.6" stroke-linejoin="round"><path d="M32 4 58 18v28L32 60 6 46V18Z"/><path d="M32 4 20 24h24ZM20 24 6 18M44 24l14-6M20 24l-14 22M44 24l14 22M20 24l12 22 12-22M32 46v14M32 46 6 46M32 46h26" opacity=".85"/></svg>`;
const DIE_ICON = {
  4: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 2 22 20H2Z"/></svg>',
  6: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="3" width="18" height="18" rx="2"/></svg>',
  8: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 1 22 12 12 23 2 12Z M2 12h20"/></svg>',
  10: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 1 22 10 12 23 2 10Z M2 10l10 4 10-4M12 14v9"/></svg>',
  12: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 1 22 8 19 21H5L2 8Z"/></svg>',
  20: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 1 22 6.5v11L12 23 2 17.5v-11Z M12 1 7.5 9h9Z M7.5 9 12 17l4.5-8"/></svg>',
  100: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="10"/><text x="12" y="16" font-size="9" text-anchor="middle" fill="currentColor" stroke="none">%</text></svg>',
};

/* ---------------- archivio ---------------- */
const Store = {
  key() { return (typeof Cloud !== 'undefined' && Cloud.user) ? STORE_KEY + ':' + Cloud.user.id : STORE_KEY; },
  load() { try { return JSON.parse(localStorage.getItem(this.key())) || []; } catch { return []; } },
  save(list) { localStorage.setItem(this.key(), JSON.stringify(list)); },
};

/* =========================================================
   MOTORE DELLE REGOLE (valori derivati del personaggio)
   ========================================================= */
const R = {
  race: c => byId(RACES, c.race),
  sub: c => { const r = R.race(c); return r && r.subraces.find(s => s.id === c.subrace); },
  cls: c => byId(CLASSES, c.cls),
  bg: c => byId(BACKGROUNDS, c.background),
  score: (c, ab) => (c.base[ab] || 0) + (c.raceBonus?.[ab] || 0) + (c.levelAsi?.[ab] || 0),
  mod: (c, ab) => modOf(R.score(c, ab)),
  prof: c => profBonus(c.level),
  saveProf: (c, ab) => R.cls(c).saves.includes(ab) || (ab === 'sag' && c.cls === 'ladro' && c.level >= 15) || (c.cls === 'monaco' && c.level >= 14),
  save: (c, ab) => R.mod(c, ab) + (R.saveProf(c, ab) ? R.prof(c) : 0),
  skillLevel: (c, sk) => c.expertise?.includes(sk) ? 2 : c.skills?.includes(sk) ? 1 : 0,
  skill: (c, sk) => {
    const s = byId(SKILLS, sk); const lv = R.skillLevel(c, sk);
    let b = R.mod(c, s.ab) + lv * R.prof(c);
    if (lv === 0 && c.cls === 'bardo' && c.level >= 2) b += Math.floor(R.prof(c) / 2);
    return b;
  },
  passive: (c, sk = 'percezione') => 10 + R.skill(c, sk),
  init: c => R.mod(c, 'des') + (c.initBonus || 0) + (c.cls === 'bardo' && c.level >= 2 ? Math.floor(R.prof(c) / 2) : 0),
  equippedArmor: c => c.inventory.find(i => i.equipped && i.kind === 'armor' && findArmor(i.name)?.cat !== 'scudo'),
  equippedShield: c => c.inventory.find(i => i.equipped && i.kind === 'armor' && findArmor(i.name)?.cat === 'scudo'),
  ac: c => {
    const arm = R.equippedArmor(c), sh = R.equippedShield(c), dex = R.mod(c, 'des');
    let ac;
    if (arm) {
      const a = findArmor(arm.name);
      ac = a.ac + Math.min(dex, a.dex) + (c.fightingStyle === 'Difesa' ? 1 : 0);
    } else if (c.cls === 'barbaro') ac = 10 + dex + R.mod(c, 'cos');
    else if (c.cls === 'monaco' && !sh) ac = 10 + dex + R.mod(c, 'sag');
    else if (c.cls === 'stregone' && c.subclass === 'Discendenza Draconica') ac = 13 + dex;
    else ac = 10 + dex;
    if (sh) ac += 2;
    return ac + (c.acBonus || 0);
  },
  acNote: c => {
    const arm = R.equippedArmor(c), sh = R.equippedShield(c);
    if (arm) return arm.name + (sh ? ' + scudo' : '');
    if (c.cls === 'barbaro') return 'Difesa senz’armatura' + (sh ? ' + scudo' : '');
    if (c.cls === 'monaco' && !sh) return 'Difesa senz’armatura';
    return 'Senza armatura' + (sh ? ' + scudo' : '');
  },
  speed: c => {
    const r = R.race(c), s = R.sub(c);
    let sp = s?.speed || r.speed;
    const heavy = R.equippedArmor(c) && findArmor(R.equippedArmor(c).name).cat === 'pesante';
    if (c.cls === 'barbaro' && c.level >= 5 && !heavy) sp += 3;
    if (c.cls === 'monaco' && c.level >= 2 && !R.equippedArmor(c) && !R.equippedShield(c)) sp += [0, 3, 3, 3, 3, 4.5, 4.5, 4.5, 4.5, 6, 6, 6, 6, 7.5, 7.5, 7.5, 7.5, 9, 9, 9][c.level - 1];
    return sp + (c.speedBonus || 0);
  },
  hitDie: c => R.cls(c).hd,
  carry: c => R.score(c, 'for') * 7.5,
  load: c => c.inventory.reduce((t, i) => t + (Number(i.w) || 0) * (Number(i.qty) || 1), 0),
  spellAb: c => R.cls(c).spellAb || (c.subclass === 'Cavaliere Mistico' || c.subclass === 'Mistificatore Arcano' ? 'int' : null),
  spellDC: c => 8 + R.prof(c) + R.mod(c, R.spellAb(c)),
  spellAtk: c => R.prof(c) + R.mod(c, R.spellAb(c)),
  slots: c => {
    const k = R.cls(c).caster;
    if (k === 'full') return FULL_SLOTS[c.level - 1];
    if (k === 'half') return HALF_SLOTS[c.level - 1];
    if (c.subclass === 'Cavaliere Mistico' || c.subclass === 'Mistificatore Arcano') {
      const third = [[], [], [2], [3], [3], [3], [4, 2], [4, 2], [4, 2], [4, 3], [4, 3], [4, 3], [4, 3, 2], [4, 3, 2], [4, 3, 2], [4, 3, 3], [4, 3, 3], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 1]];
      return third[c.level - 1];
    }
    return [];
  },
  isCaster: c => !!R.cls(c).caster || c.subclass === 'Cavaliere Mistico' || c.subclass === 'Mistificatore Arcano' || c.spells?.length > 0,
  maxPrepared: c => {
    const cl = R.cls(c);
    if (cl.spellMode !== 'prepared') return null;
    const lv = cl.caster === 'half' ? Math.floor(c.level / 2) : c.level;
    return Math.max(1, R.mod(c, cl.spellAb) + lv);
  },
  features: c => {
    const cl = R.cls(c), out = [];
    for (let l = 1; l <= c.level; l++) (cl.features[l] || []).forEach(([n, ds]) => out.push({ l, n, d: ds }));
    return out;
  },
  asiLevels: c => R.cls(c).asiLevels || [4, 8, 12, 16, 19],
  resources: c => {
    const cl = R.cls(c), ctx = { mod: ab => R.mod(c, ab) };
    const list = [...cl.resources(c.level, ctx)];
    if (c.race === 'dragonide') list.push({ id: 'soffio', name: 'Arma a Soffio', max: 1, reset: 'breve' });
    if (c.race === 'mezzorco') list.push({ id: 'tenacia', name: 'Tenacia Implacabile', max: 1, reset: 'lungo' });
    if (c.cls === 'warlock') { const p = PACT(c.level); list.push({ id: 'patto', name: `Slot del Patto (${p.level}° livello)`, max: p.count, reset: 'breve', pact: true }); }
    (c.customRes || []).forEach(r => list.push({ ...r, custom: true }));
    return list;
  },
  sneak: c => Math.ceil(c.level / 2),
  martialDie: c => c.level >= 17 ? 10 : c.level >= 11 ? 8 : c.level >= 5 ? 6 : 4,
  rageDmg: c => c.level >= 16 ? 4 : c.level >= 9 ? 3 : 2,
  weaponProf: (c, w) => {
    const cl = R.cls(c), txt = cl.weaponsProf.toLowerCase();
    if (txt.includes('armi semplici') && w.cat === 'semplice') return true;
    if (txt.includes('armi da guerra') && w.cat === 'guerra') return true;
    const plural = w.n.toLowerCase().split(' ')[0];
    if (txt.includes(w.n.toLowerCase()) || txt.includes(plural.slice(0, -1))) return true;
    const r = R.race(c), s = R.sub(c);
    return [...(r.weapons || []), ...(s?.weapons || [])].some(x => x.toLowerCase() === w.n.toLowerCase());
  },
  attacks: c => {
    const out = [], prof = R.prof(c);
    const weapons = c.inventory.filter(i => i.kind === 'weapon');
    const isMonkW = w => c.cls === 'monaco' && (w.n === 'Spada corta' || (w.cat === 'semplice' && !w.dist && !w.p.includes('pes') && !w.p.includes('2m')));
    weapons.forEach(i => {
      const w = findWeapon(i.name); if (!w) return;
      let ab = w.dist ? 'des' : 'for';
      if (w.p.includes('acc') || isMonkW(w)) ab = R.mod(c, 'des') > R.mod(c, 'for') ? 'des' : 'for';
      const m = R.mod(c, ab), isProf = R.weaponProf(c, w);
      let hit = m + (isProf ? prof : 0) + (Number(i.magic) || 0);
      if (c.fightingStyle === 'Tiro' && w.dist) hit += 2;
      let dice = w.dmg;
      if (isMonkW(w)) { const md = R.martialDie(c); const cur = parseInt(w.dmg.split('d')[1]) || 1; if (md > cur) dice = '1d' + md; }
      let dm = m + (Number(i.magic) || 0);
      if (c.fightingStyle === 'Duellare' && !w.dist && !w.p.includes('2m')) dm += 2;
      out.push({ name: i.name, hit, dice, dm, type: w.t, props: w.p.map(p => PROP_NAMES[p]).join(', ') + (w.range ? ` · ${w.range} m` : '') + (w.ver ? ` · versatile ${w.ver}` : ''), equipped: i.equipped, prof: isProf, ver: w.ver });
    });
    // colpo senz'armi
    const ua = c.cls === 'monaco' ? { ab: R.mod(c, 'des') > R.mod(c, 'for') ? 'des' : 'for', dice: '1d' + R.martialDie(c) } : { ab: 'for', dice: '1' };
    out.push({ name: 'Colpo senz’armi', hit: R.mod(c, ua.ab) + prof, dice: ua.dice, dm: R.mod(c, ua.ab), type: 'contundente', props: c.cls === 'monaco' ? 'Arti Marziali' : '', equipped: true, prof: true });
    (c.customAttacks || []).forEach(a => out.push({ ...a, custom: true }));
    return out;
  },
};

/* =========================================================
   STATO APPLICAZIONE
   ========================================================= */
const App = {
  heroes: Store.load(),
  view: 'home',
  currentId: null,
  tab: 'combattimento',
  draft: null,
  tray: { open: false, pool: {}, mod: 0, adv: 'normale', last: null, log: [] },

  save() { Store.save(this.heroes); if (typeof Cloud !== 'undefined' && Cloud.user) Cloud.schedule(); },
  hero() { return this.heroes.find(h => h.id === this.currentId); },
  commit(rerender = true) { this.save(); if (rerender) this.render(); },

  /* navigazione: ogni cambio di schermata entra nella cronologia del browser,
     così funzionano il tasto "indietro" dell'app, quello del telefono e lo swipe su iPhone */
  depth: 0,
  navState() { return { view: this.view, id: this.currentId, party: typeof Party !== 'undefined' ? Party.current : null }; },
  go(view, id, fromHistory = false) {
    const same = this.view === view && (id === undefined || id === this.currentId);
    this.view = view; if (id !== undefined) this.currentId = id;
    if (!fromHistory && !same && !['auth', 'loading'].includes(view)) { history.pushState(this.navState(), ''); this.depth++; }
    window.scrollTo({ top: 0 });
    this.render();
  },
  back() {
    if ($('#modal')) { this.closeModal(); return; }
    if (this.view === 'create' && App.draft?.step > 0) { Creator.prev(); return; }
    if (this.depth > 0) history.back(); else this.go('home');
  },
  onPop(state) {
    // finestra aperta o creazione a metà: "indietro" agisce lì e la pagina resta
    if ($('#modal')) { this.closeModal(); history.pushState(this.navState(), ''); return; }
    if (this.view === 'create' && App.draft?.step > 0) { Creator.prev(); history.pushState(this.navState(), ''); return; }
    this.depth = Math.max(0, this.depth - 1);
    const st = state || { view: 'home' };
    if (['auth', 'loading'].includes(this.view)) return;
    if (st.view === 'party' && st.party && typeof Party !== 'undefined') { Party.open(st.party, true); return; }
    if (st.view === 'sheet' && !this.heroes.some(h => h.id === st.id)) { this.go('home', undefined, true); return; }
    if (st.view === 'create') { App.draft = loadDraft() || newDraft(); }
    this.go(st.view || 'home', st.id, true);
  },

  render() {
    const root = $('#app');
    document.body.dataset.view = this.view;
    if (this.view === 'loading') { root.innerHTML = `<div class="home-hero" style="height:100vh"><div class="bgimg" style="background-image:url('img/bg_taverna.jpg')"></div><div class="home-title"><h1 class="title-deco" style="font-size:48px">Cronache del Tavolo</h1><div class="sub">Apertura del registro…</div></div></div>`; return; }
    if (this.view === 'auth') { root.innerHTML = Auth.render(); return; }
    if (this.view === 'home') root.innerHTML = Home.render();
    else if (this.view === 'create') root.innerHTML = Creator.render();
    else if (this.view === 'sheet') root.innerHTML = Sheet.render();
    else if (this.view === 'party') root.innerHTML = Party.render();
    root.insertAdjacentHTML('beforeend', Dice.render());
    if (this.view === 'home') Home.after();
  },

  toast(msg, kind = '') {
    let w = $('.toast-wrap'); if (!w) { w = document.createElement('div'); w.className = 'toast-wrap'; document.body.appendChild(w); }
    const t = document.createElement('div'); t.className = 'toast parchment plain ' + kind; t.textContent = msg; w.appendChild(t);
    setTimeout(() => t.remove(), 3100);
  },
  floatNum(txt, color, el) {
    const r = (el || document.body).getBoundingClientRect();
    const f = document.createElement('div'); f.className = 'float-num'; f.textContent = txt; f.style.color = color;
    f.style.left = (r.left + r.width / 2 - 30) + 'px'; f.style.top = (r.top + 10) + 'px';
    document.body.appendChild(f); setTimeout(() => f.remove(), 1400);
  },
  modal(html) {
    this.closeModal();
    const bg = document.createElement('div'); bg.className = 'modal-bg'; bg.id = 'modal';
    bg.innerHTML = `<div class="modal parchment corners">${html}</div>`;
    bg.addEventListener('mousedown', e => { if (e.target === bg) this.closeModal(); });
    document.body.appendChild(bg);
  },
  closeModal() { $('#modal')?.remove(); },

  exportAll() {
    const blob = new Blob([JSON.stringify(this.heroes, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'cronache-eroi.json'; a.click();
  },
  exportOne(id) {
    const h = this.heroes.find(x => x.id === id);
    const blob = new Blob([JSON.stringify([h], null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = (h.name || 'eroe').replace(/\W+/g, '_') + '.json'; a.click();
  },
  importFile(input) {
    const f = input.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        let data = JSON.parse(rd.result); if (!Array.isArray(data)) data = [data];
        let n = 0;
        data.forEach(h => { if (h && h.race && h.cls) { if (this.heroes.some(x => x.id === h.id)) h.id = uid(); delete h._cloud; delete h.partyId; this.heroes.push(h); n++; } });
        this.commit(); this.toast(`${n} eroe/i accolti nella taverna`);
      } catch { this.toast('File non valido'); }
    };
    rd.readAsText(f);
  },
  deleteHero(id) {
    const h = this.heroes.find(x => x.id === id);
    this.modal(`<h3>Congedare ${esc(h.name)}?</h3><p>Il personaggio verrà rimosso definitivamente da questo dispositivo. Se vuoi conservarlo, esportalo prima.</p>
      <div class="actions"><button class="btn ink" onclick="App.closeModal()">Annulla</button><button class="btn sm" onclick="App.exportOne('${id}')">Esporta</button><button class="btn primary" onclick="App._del('${id}')">Congeda</button></div>`);
  },
  _del(id) { this.heroes = this.heroes.filter(x => x.id !== id); this.closeModal(); this.go('home'); this.save(); if (typeof Cloud !== 'undefined') Cloud.remove(id); },
};

/* =========================================================
   SCHERMATA INIZIALE
   ========================================================= */
const Home = {
  render() {
    const heroes = App.heroes.map(h => {
      const r = R.race(h), s = R.sub(h), cl = R.cls(h), pct = clamp(h.hp.cur / Math.max(1, h.hp.max) * 100, 0, 100);
      return `<div class="hero-card" onclick="App.go('sheet','${h.id}')">
        <div class="pic" style="background-image:url('${h.portrait || cl.img}')"></div>
        <div class="shade"></div>
        <div class="lvl">${h.level}<small>LIV</small></div>
        <div class="info">
          ${h.player ? `<div class="player">${esc(h.player)}</div>` : ''}
          <h3>${esc(h.name)}</h3>
          ${h.partyId && Cloud.partyName(h.partyId) ? `<div class="player" style="margin:2px 0 0;color:var(--parch-3)">⚑ ${esc(Cloud.partyName(h.partyId))}</div>` : ''}
          <div class="meta">${esc(s && s.id !== 'standard' ? s.name : r.name)} · ${esc(cl.name)}${h.subclass ? ' · ' + esc(h.subclass) : ''}</div>
          <div class="hpmini"><i style="width:${pct}%"></i></div>
        </div>
      </div>`;
    }).join('');
    const draft = loadDraft();
    return `<div class="home">
      <section class="home-hero">
        <div class="bgimg" style="background-image:url('img/bg_falo.jpg')"></div>
        <div class="embers">${Array.from({ length: 28 }, () => `<i style="left:${Math.random() * 100}%;animation-duration:${6 + Math.random() * 8}s;animation-delay:${Math.random() * 8}s;--dx:${(Math.random() * 120 - 60).toFixed(0)}px"></i>`).join('')}</div>
        <div class="home-title">
          <span class="eyebrow">Dungeons &amp; Dragons · 5ª Edizione</span>
          <h1 class="title-deco">Cronache del Tavolo</h1>
          <div class="sub">Forgia il tuo eroe. Tieni traccia del suo destino.</div>
          <div class="actions">
            <button class="btn primary" onclick="Creator.start()">✦ Forgia un nuovo eroe</button>
            ${draft ? `<button class="btn gold" onclick="Creator.resume()">Riprendi la creazione</button>` : ''}
          </div>
        </div>
      </section>
      <div class="account-bar">
        ${Install.button()}
        ${Share.button()}
        ${Cloud.user ? `<span class="cloud-status ${Cloud.status}">${Cloud.statusLabel()}</span><button class="btn ghost sm" onclick="Auth.account()">✦ ${esc(Cloud.user.email)}</button>`
          : Cloud.enabled ? `<span class="cloud-status locale">${Cloud.statusLabel()}</span><button class="btn ghost sm" onclick="localStorage.removeItem(LOCAL_MODE_KEY);App.go('auth')">Accedi</button>` : ''}
      </div>
      <div class="home-body">
        <div class="section-title"><h2>I tuoi eroi</h2><div class="line"></div>
          <label class="btn ghost sm" style="cursor:pointer">Importa<input type="file" accept=".json" hidden onchange="App.importFile(this)"></label>
          ${App.heroes.length ? `<button class="btn ghost sm" onclick="App.exportAll()">Esporta tutti</button>` : ''}
        </div>
        <div class="heroes">
          ${heroes}
          <div class="new-card" onclick="Creator.start()"><div><div class="plus">+</div><div class="lbl">Nuovo avventuriero</div></div></div>
        </div>
        ${Party.section()}
        <div class="section-title"><h2>Prima di partire</h2><div class="line"></div></div>
        <div class="tome-tips">
          <div class="tip parchment plain"><h4 class="rubric rubric-line">I · Crea</h4><p class="drop-cap">Scegli stirpe e vocazione sfogliando le illustrazioni del Manuale, distribuisci i punteggi, scegli background, abilità, equipaggiamento e incantesimi. Ogni passo si aggiorna in tempo reale nel ritratto a destra.</p></div>
          <div class="tip parchment plain"><h4 class="rubric rubric-line">II · Gioca</h4><p class="drop-cap">Durante la sessione la scheda diventa viva: infliggi danni e cure, consuma slot e risorse, segna le condizioni, aggiungi bottino e monete, lancia i dadi con un clic su caratteristiche, abilità e armi.</p></div>
          <div class="tip parchment plain"><h4 class="rubric rubric-line">III · Condividi</h4><p class="drop-cap">Con il tuo account gli eroi si salvano online e li ritrovi su ogni dispositivo. Fonda una compagnia e manda il codice d’invito agli amici: vedrete gli eroi di tutto il gruppo. Esporta e Importa restano per le copie di sicurezza.</p></div>
        </div>
      </div>
    </div>`;
  },
  after() {},
};

/* =========================================================
   CREAZIONE GUIDATA
   ========================================================= */
const STEPS = [
  { id: 'razza', t: 'Stirpe', h: 'Scegli la tua stirpe', p: 'Ogni popolo dei Reami porta con sé doni antichi: sensi acuti, sangue di drago, la fortuna degli halfling o la tenacia dei nani.' },
  { id: 'classe', t: 'Vocazione', h: 'Scegli la tua vocazione', p: 'La classe definisce come affronti il pericolo: con la lama, con la fede, con l’inganno o con il potere arcano.' },
  { id: 'caratt', t: 'Caratteristiche', h: 'Forgia le tue doti', p: 'Sei punteggi descrivono corpo e mente del tuo eroe. Distribuisci i punti, usa la serie standard oppure affida tutto ai dadi.' },
  { id: 'bg', t: 'Background', h: 'Da dove vieni?', p: 'Prima dell’avventura c’era una vita: un tempio, una strada, una nave, una corte. Il passato ti dona abilità e contatti.' },
  { id: 'abil', t: 'Abilità', h: 'Affina le tue abilità', p: 'Scegli in cosa eccelli, quali lingue parli e, se la tua vocazione lo concede, il tuo stile di combattimento.' },
  { id: 'equip', t: 'Equipaggiamento', h: 'Prepara lo zaino', p: 'Nessun eroe parte a mani vuote. Scegli l’armamento iniziale della tua classe; il background aggiunge il resto.' },
  { id: 'magia', t: 'Incantesimi', h: 'I segreti della magia', p: 'Le parole di potere che conosci al primo livello. Scegli con cura: saranno la tua arma e il tuo scudo.' },
  { id: 'ident', t: 'Identità', h: 'Chi sei davvero?', p: 'Un nome, un volto, un carattere. Questo è ciò che rende il tuo eroe indimenticabile al tavolo.' },
  { id: 'fine', t: 'Il Patto', h: 'Il tuo eroe è pronto', p: 'Controlla la scheda completa. Quando sei soddisfatto, sigilla il patto e inizia l’avventura.' },
];

function newDraft() {
  return {
    step: 0, maxStep: 0, race: null, subrace: null, ancestry: null, cls: null,
    method: 'point', base: { for: 8, des: 8, cos: 8, int: 8, sag: 8, car: 8 }, arrayAssign: {}, rolls: [], rollAssign: {},
    asiChoice: [], bg: null, skillsClass: [], skillsExtra: [], expertise: [], langs: [], style: null, feat: null,
    equip: {}, equipSel: {}, cantrips: [], spells: [], raceCantrip: null,
    name: '', player: '', alignment: 'Neutrale Buono', portrait: null, subclass: '',
    traits: { personality: '', ideals: '', bonds: '', flaws: '' },
    look: { eta: '', altezza: '', peso: '', occhi: '', capelli: '', carnagione: '' }, backstory: '',
  };
}
function loadDraft() { try { return JSON.parse(localStorage.getItem(DRAFT_KEY)); } catch { return null; } }
function saveDraft() { localStorage.setItem(DRAFT_KEY, JSON.stringify(App.draft)); }

/* valori derivati della bozza */
const D = {
  race: () => byId(RACES, App.draft.race),
  sub: () => { const r = D.race(); return r && r.subraces.find(s => s.id === App.draft.subrace); },
  cls: () => byId(CLASSES, App.draft.cls),
  bg: () => byId(BACKGROUNDS, App.draft.bg),
  base(ab) {
    const dr = App.draft;
    if (dr.method === 'point') return dr.base[ab];
    if (dr.method === 'array') return dr.arrayAssign[ab] ?? null;
    const i = dr.rollAssign[ab]; return i == null ? null : dr.rolls[i]?.v ?? null;
  },
  raceBonus() {
    const r = D.race(), s = D.sub(), out = {};
    if (!r) return out;
    const add = o => Object.entries(o || {}).forEach(([k, v]) => out[k] = (out[k] || 0) + v);
    if (!(s && s.replaceAsi)) add(r.asi);
    add(s?.asi);
    if (D.asiChoiceCount()) App.draft.asiChoice.forEach(ab => out[ab] = (out[ab] || 0) + 1);
    return out;
  },
  asiChoiceCount() { const r = D.race(), s = D.sub(); return (s?.asiChoice || r?.asiChoice || 0); },
  asiExclude() { return D.race()?.asiExclude || []; },
  score(ab) { const b = D.base(ab); return b == null ? null : b + (D.raceBonus()[ab] || 0); },
  pointsSpent() { return ABILITIES.reduce((t, a) => t + POINT_BUY_COST[App.draft.base[a.id]], 0); },
  fixedSkills() {
    const r = D.race(), bg = D.bg(), out = {};
    (r?.skills || []).forEach(s => out[s] = r.name);
    (bg?.skills || []).forEach(s => out[s] = bg.name);
    return out;
  },
  extraSkillCount() { const r = D.race(), s = D.sub(), bg = D.bg(); const overlap = (r?.skills || []).filter(x => bg?.skills.includes(x)).length; return (r?.skillChoice || 0) + (s?.skillChoice || 0) + overlap; },
  allSkills() { return [...new Set([...Object.keys(D.fixedSkills()), ...App.draft.skillsClass, ...App.draft.skillsExtra])]; },
  fixedLangs() { const r = D.race(); return r ? [...r.languages] : []; },
  extraLangCount() { const r = D.race(), s = D.sub(), bg = D.bg(); return (r?.extraLang || 0) + (s?.extraLang || 0) + (bg?.langs || 0); },
  hasSpells() { const c = D.cls(); return c && c.caster && c.caster !== 'half'; },
  cantripCount() { return D.cls()?.cantrips || 0; },
  spellCount() {
    const c = D.cls(); if (!c) return 0;
    if (c.spellbook) return c.spellbook;
    if (c.spellsKnown) return c.spellsKnown;
    if (c.spellMode === 'prepared') { const s = D.score(c.spellAb); return Math.max(1, (s ? modOf(s) : 0) + 1); }
    return 0;
  },
  hp() { const c = D.cls(); if (!c) return 0; const con = D.score('cos'); return c.hd + (con ? modOf(con) : 0) + (D.sub()?.hpPerLevel || 0); },
};

const Creator = {
  start() { App.draft = newDraft(); saveDraft(); App.go('create'); },
  resume() { App.draft = loadDraft() || newDraft(); App.go('create'); },
  set(k, v, rerender = true) { App.draft[k] = v; saveDraft(); if (rerender) App.render(); },
  goStep(i) {
    if (i > App.draft.maxStep) return;
    App.draft.step = i; saveDraft(); App.render();
    document.querySelector('.creator-main')?.scrollTo(0, 0); window.scrollTo(0, 0);
  },
  next() {
    const dr = App.draft, err = this.validate(dr.step);
    if (err) { App.toast(err); return; }
    if (dr.step === 5) this.syncEquipDefaults();
    dr.step = Math.min(STEPS.length - 1, dr.step + 1);
    dr.maxStep = Math.max(dr.maxStep, dr.step);
    saveDraft(); App.render(); window.scrollTo(0, 0);
  },
  prev() { if (App.draft.step > 0) { App.draft.step--; saveDraft(); App.render(); window.scrollTo(0, 0); } },
  validate(step) {
    const dr = App.draft, r = D.race(), c = D.cls();
    switch (step) {
      case 0:
        if (!r) return 'Scegli una stirpe';
        if (r.subraces.length && !dr.subrace) return 'Scegli una sottorazza';
        if (r.ancestry && !dr.ancestry) return 'Scegli la tua discendenza draconica';
        return null;
      case 1: return c ? null : 'Scegli una vocazione';
      case 2: {
        if (ABILITIES.some(a => D.base(a.id) == null)) return 'Assegna un valore a ogni caratteristica';
        if (dr.method === 'point' && D.pointsSpent() > 27) return 'Hai speso più di 27 punti';
        if (D.asiChoiceCount() && dr.asiChoice.length !== D.asiChoiceCount()) return `Scegli ${D.asiChoiceCount()} caratteristiche da aumentare di +1`;
        return null;
      }
      case 3: return dr.bg ? null : 'Scegli un background';
      case 4: {
        if (dr.skillsClass.length !== c.skillChoose) return `Scegli ${c.skillChoose} abilità di classe`;
        if (dr.skillsExtra.length !== D.extraSkillCount()) return `Scegli ${D.extraSkillCount()} abilità aggiuntive`;
        if (c.expertise && dr.expertise.length !== c.expertise) return `Scegli ${c.expertise} abilità per la Maestria`;
        if (dr.langs.length !== D.extraLangCount()) return `Scegli ${D.extraLangCount()} linguaggi aggiuntivi`;
        if (c.fightingStyle && !dr.style) return 'Scegli uno stile di combattimento';
        if (D.sub()?.feat && !dr.feat) return 'Scegli un talento';
        return null;
      }
      case 6: {
        if (D.sub()?.cantrip && !dr.raceCantrip) return 'Scegli il trucchetto della tua stirpe';
        if (!D.hasSpells()) return null;
        if (dr.cantrips.length !== D.cantripCount()) return `Scegli ${D.cantripCount()} trucchetti`;
        if (dr.spells.length !== D.spellCount()) return `Scegli ${D.spellCount()} incantesimi di 1° livello`;
        return null;
      }
      case 7: return dr.name.trim() ? null : 'Dai un nome al tuo eroe';
    }
    return null;
  },

  render() {
    const dr = App.draft, st = STEPS[dr.step];
    const rail = STEPS.map((s, i) => {
      const cls = i === dr.step ? 'active' : i < dr.step || i <= dr.maxStep ? 'done' : 'locked';
      return `<div class="step-link ${cls}" onclick="Creator.goStep(${i})"><span class="num">${ROMAN[i]}</span><span class="lbl">${s.t}</span></div>`;
    }).join('');
    const body = [this.sRace, this.sClass, this.sAbil, this.sBg, this.sSkills, this.sEquip, this.sSpells, this.sIdent, this.sFinal][dr.step].call(this);
    return `<div class="creator">
      <aside class="creator-rail">
        <div class="brand" onclick="App.go('home')"><span class="eyebrow">Cronache del Tavolo</span><h1 class="title-deco">Forgia dell’Eroe</h1></div>
        ${rail}
      </aside>
      <main class="creator-main">
        <div class="step-head"><span class="eyebrow">Capitolo ${ROMAN[dr.step]} di ${ROMAN[STEPS.length - 1]}</span><h2 class="title-deco">${st.h}</h2><p>${st.p}</p></div>
        ${body}
      </main>
      ${this.preview()}
      <div class="creator-nav">
        <button class="btn ink" onclick="${dr.step === 0 ? "App.go('home')" : 'Creator.prev()'}">← ${dr.step === 0 ? 'Taverna' : 'Indietro'}</button>
        ${dr.step < STEPS.length - 1 ? `<button class="btn primary" onclick="Creator.next()">Avanti →</button>` : `<button class="btn gold" onclick="Creator.finish()">✦ Sigilla il patto</button>`}
      </div>
    </div>`;
  },

  preview() {
    const dr = App.draft, r = D.race(), s = D.sub(), c = D.cls(), bg = D.bg();
    const img = dr.portrait || (c ? c.img : r ? r.img : null);
    const stats = ABILITIES.map(a => { const v = D.score(a.id); return `<div class="pv-stat"><div class="k">${a.short}</div><div class="v">${v ?? '—'}</div><div class="m">${v ? sgn(modOf(v)) : '&nbsp;'}</div></div>`; }).join('');
    return `<aside class="creator-preview">
      <div class="pv-portrait">${img ? `<div class="im" style="background-image:url('${img}')"></div>` : '<div class="empty">?</div>'}</div>
      <div class="pv-name"><h3>${esc(dr.name) || 'Senza nome'}</h3>
        <div class="meta">${r ? esc(s && s.id !== 'standard' ? s.name : r.name) : 'Stirpe ignota'} · ${c ? c.name : 'vocazione ignota'} · 1° livello</div></div>
      <div class="pv-stats">${stats}</div>
      <div class="pv-block">
        ${c ? `<span class="k">Punti ferita</span>${D.hp()} (d${c.hd} dado vita)` : ''}
        ${r ? `<span class="k">Velocità</span>${String(s?.speed || r.speed).replace('.', ',')} m · taglia ${r.size}` : ''}
        ${bg ? `<span class="k">Background</span>${bg.name}` : ''}
        ${D.allSkills().length ? `<span class="k">Abilità</span>${D.allSkills().map(skillName).join(', ')}` : ''}
        ${dr.cantrips.length || dr.spells.length ? `<span class="k">Magia</span>${[...dr.cantrips, ...dr.spells].join(', ')}` : ''}
      </div>
    </aside>`;
  },

  /* ---- I. Stirpe ---- */
  sRace() {
    const dr = App.draft;
    const cards = RACES.map(r => `<div class="choice ${dr.race === r.id ? 'selected' : ''}" onclick="Creator.pickRace('${r.id}')">
      <div class="art" style="background-image:url('${r.img}')"></div>
      <span class="badge">${Object.entries(r.asi).length === 6 ? '+1 a tutto' : Object.entries(r.asi).map(([k, v]) => abShort(k) + ' +' + v).join(' ')}</span>
      <div class="label"><h3>${r.name}</h3><div class="s">${r.tagline}</div></div></div>`).join('');
    const r = D.race();
    let det = '';
    if (r) {
      const subs = r.subraces.length ? `<h4 class="rubric">Sottorazza</h4><div class="sub-choices">${r.subraces.map(s => `<div class="sub-opt ${dr.subrace === s.id ? 'on' : ''}" onclick="Creator.set('subrace','${s.id}')"><div class="t">${s.name}</div><div class="d">${Object.entries(s.asi || {}).map(([k, v]) => abShort(k) + ' +' + v).join(', ') || (s.replaceAsi ? '+1 a due a scelta' : 'Tratti umani')}</div></div>`).join('')}</div>` : '';
      const anc = r.ancestry ? `<h4 class="rubric">Discendenza draconica</h4><div class="sub-choices">${DRAGON_ANCESTRY.map(a => `<div class="sub-opt ${dr.ancestry === a.id ? 'on' : ''}" onclick="Creator.set('ancestry','${a.id}')"><div class="t">Drago ${a.name}</div><div class="d">${a.dmg} · ${a.breath}</div></div>`).join('')}</div>` : '';
      const s = D.sub();
      const traits = [...r.traits, ...(s?.traits || [])];
      det = `<div class="detail parchment corners">
        <div class="portrait"><img src="${r.img}" alt=""></div>
        <div>
          <h3 class="big">${r.name}</h3>
          <div class="pill-row"><span class="pill">Taglia ${r.size}</span><span class="pill">Velocità ${String(s?.speed || r.speed).replace('.', ',')} m</span>${r.darkvision ? `<span class="pill">Scurovisione ${s?.darkvision || r.darkvision} m</span>` : ''}<span class="pill gold">${r.languages.join(', ')}</span></div>
          <p class="lore drop-cap">${r.lore}</p>
          ${subs}${anc}
          <h4 class="rubric rubric-line">Tratti razziali</h4>
          <div class="trait-list">${traits.map(([n, t]) => `<div class="trait"><b>${n}</b>${t}</div>`).join('')}</div>
        </div></div>`;
    }
    return `<div class="choice-grid">${cards}</div>${det}`;
  },
  pickRace(id) {
    const dr = App.draft; if (dr.race === id) return;
    const r = byId(RACES, id);
    dr.race = id; dr.subrace = r.subraces.length === 1 ? r.subraces[0].id : null; dr.ancestry = null; dr.asiChoice = []; dr.skillsExtra = []; dr.langs = []; dr.raceCantrip = null; dr.feat = null;
    saveDraft(); App.render();
    setTimeout(() => document.querySelector('.detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  },

  /* ---- II. Vocazione ---- */
  sClass() {
    const dr = App.draft;
    const cards = CLASSES.map(c => `<div class="choice ${dr.cls === c.id ? 'selected' : ''}" onclick="Creator.pickClass('${c.id}')">
      <div class="art" style="background-image:url('${c.img}')"></div>
      <span class="badge">d${c.hd} · ${c.primary.map(abShort).join('/')}</span>
      <div class="label"><h3>${c.name}</h3><div class="s">${c.tagline}</div></div></div>`).join('');
    const c = D.cls();
    let det = '';
    if (c) {
      const f1 = c.features[1] || [];
      det = `<div class="detail parchment corners">
        <div class="portrait"><img src="${c.img}" alt=""></div>
        <div>
          <h3 class="big">${c.name}</h3>
          <div class="pill-row"><span class="pill">Dado Vita d${c.hd}</span><span class="pill">Caratteristica primaria: ${c.primary.map(abName).join(' e ')}</span><span class="pill">TS: ${c.saves.map(abName).join(', ')}</span>${c.caster ? `<span class="pill gold">Incantatore (${abName(c.spellAb)})</span>` : ''}</div>
          <p class="lore drop-cap">${c.lore}</p>
          <div class="two-col">
            <div><h4 class="rubric rubric-line">Competenze</h4>
              <div class="trait"><b>Armature</b>${c.armor.length ? c.armor.map(a => a === 'scudi' ? 'scudi' : 'armature ' + (a === 'leggera' ? 'leggere' : a === 'media' ? 'medie' : 'pesanti')).join(', ') : 'nessuna'}</div>
              <div class="trait"><b>Armi</b>${c.weaponsProf}</div>
              ${c.tools ? `<div class="trait"><b>Strumenti</b>${c.tools}</div>` : ''}
              <div class="trait"><b>Abilità</b>${c.skillChoose} a scelta tra ${c.skillList.length === 18 ? 'tutte' : c.skillList.map(skillName).join(', ')}</div>
            </div>
            <div><h4 class="rubric rubric-line">Al 1° livello</h4>
              ${f1.map(([n, t]) => `<div class="trait"><b>${n}</b>${t}</div>`).join('')}
              <div class="trait"><b>${c.subclassLabel}</b>al ${c.subclassLevel}° livello: ${c.subclasses.join(', ')}.</div>
            </div>
          </div>
          ${c.subclassLevel === 1 ? `<h4 class="rubric" style="margin-top:14px">${c.subclassLabel}</h4><div class="sub-choices">${c.subclasses.map(sc => `<div class="sub-opt ${dr.subclass === sc ? 'on' : ''}" onclick="Creator.set('subclass','${sc.replace(/'/g, "\\'")}')"><div class="t">${sc}</div></div>`).join('')}</div>` : ''}
        </div></div>`;
    }
    return `<div class="choice-grid">${cards}</div>${det}`;
  },
  pickClass(id) {
    const dr = App.draft; if (dr.cls === id) return;
    dr.cls = id; dr.skillsClass = []; dr.expertise = []; dr.style = null; dr.equip = {}; dr.equipSel = {}; dr.cantrips = []; dr.spells = []; dr.subclass = '';
    saveDraft(); App.render();
    setTimeout(() => document.querySelector('.detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  },

  /* ---- III. Caratteristiche ---- */
  sAbil() {
    const dr = App.draft, c = D.cls(), rb = D.raceBonus();
    const tabs = `<div class="method-tabs">${[['point', 'Acquisto a punti'], ['array', 'Serie standard'], ['roll', 'Tira i dadi']].map(([k, t]) => `<button class="${dr.method === k ? 'on' : ''}" onclick="Creator.set('method','${k}')">${t}</button>`).join('')}</div>`;
    let top = '';
    if (dr.method === 'point') { const left = 27 - D.pointsSpent(); top = `<div class="pool">Punti rimasti <b style="color:${left < 0 ? '#e66' : 'inherit'}">${left}</b> / 27</div>`; }
    if (dr.method === 'array') top = `<div class="pool">Assegna i valori <b>15 · 14 · 13 · 12 · 10 · 8</b></div>`;
    if (dr.method === 'roll') top = `<div class="row" style="margin-bottom:14px"><button class="btn gold" onclick="Creator.rollStats()">${D20('#2a1608').replace('<svg', '<svg width="22" height="22" style="vertical-align:middle;margin-right:6px"')} ${dr.rolls.length ? 'Ritira tutto' : 'Tira 4d6 ×6'}</button><button class="btn ink" onclick="Creator.manualRolls()">✎ Ho tirato io</button><span class="muted small" style="color:var(--parch-3)">Si tirano 4d6 e si scarta il più basso, sei volte.</span></div>
      ${dr.rolls.length ? `<div class="dice-pool">${dr.rolls.map((r, i) => { const used = Object.values(dr.rollAssign).includes(i); return `<div class="rolled ${App._justRolled ? 'anim' : ''} ${used ? 'used' : ''}"><div class="v">${r.v}</div><div class="dd">${r.manual ? 'a mano' : r.dice.map((x, j) => j === r.drop ? `<s>${x}</s>` : x).join(' ')}</div></div>`; }).join('')}</div>` : ''}`;
    const cards = ABILITIES.map(a => {
      const base = D.base(a.id), bonus = rb[a.id] || 0, tot = base == null ? null : base + bonus;
      let ctrl = '';
      if (dr.method === 'point') ctrl = `<div class="ctrl"><button class="btn round ink" onclick="Creator.pb('${a.id}',-1)" ${base <= 8 ? 'disabled' : ''}>−</button><button class="btn round ink" onclick="Creator.pb('${a.id}',1)" ${base >= 15 ? 'disabled' : ''}>+</button></div>`;
      if (dr.method === 'array') { const used = Object.entries(dr.arrayAssign).filter(([k]) => k !== a.id).map(([, v]) => v); ctrl = `<select onchange="Creator.assignArr('${a.id}',this.value)"><option value="">—</option>${STANDARD_ARRAY.map((v, i) => { const taken = used.filter(x => x === v).length >= STANDARD_ARRAY.filter(x => x === v).length; return `<option value="${v}" ${dr.arrayAssign[a.id] === v ? 'selected' : ''} ${taken ? 'disabled' : ''}>${v}</option>`; }).join('')}</select>`; }
      if (dr.method === 'roll') { const used = Object.entries(dr.rollAssign).filter(([k]) => k !== a.id).map(([, v]) => v); ctrl = `<select onchange="Creator.assignRoll('${a.id}',this.value)" ${dr.rolls.length ? '' : 'disabled'}><option value="">—</option>${dr.rolls.map((r, i) => `<option value="${i}" ${dr.rollAssign[a.id] === i ? 'selected' : ''} ${used.includes(i) ? 'disabled' : ''}>${r.v}</option>`).join('')}</select>`; }
      const prim = c?.primary.includes(a.id);
      return `<div class="abil-card parchment plain ${prim ? 'primary' : ''}">${prim ? '<span class="star" title="Caratteristica primaria della classe">★</span>' : ''}
        <div class="nm">${a.name}</div><div class="ds">${a.desc}</div>
        <div class="score">${tot ?? '—'}</div>
        <div class="bonus">${bonus ? `${base ?? '—'} ${bonus > 0 ? '+' : ''}${bonus} stirpe` : '&nbsp;'}</div>
        <div class="mod">${tot != null ? sgn(modOf(tot)) : '—'}</div>${ctrl}</div>`;
    }).join('');
    let choice = '';
    const n = D.asiChoiceCount();
    if (n) {
      const ex = D.asiExclude();
      choice = `<div class="parchment plain" style="padding:18px 22px;margin-top:22px"><h4 class="rubric rubric-line">Dono della stirpe: +1 a ${n} caratteristiche a scelta</h4><div class="sub-choices">${ABILITIES.filter(a => !ex.includes(a.id)).map(a => `<div class="sub-opt ${dr.asiChoice.includes(a.id) ? 'on' : ''}" onclick="Creator.toggleAsi('${a.id}')"><div class="t">${a.name}</div></div>`).join('')}</div></div>`;
    }
    const tip = c ? `<p style="margin-top:20px;color:var(--parch-3);font-style:italic">Consiglio: come ${c.name.toLowerCase()} punta su ${c.primary.map(abName).join(' e ')} (★), poi su Costituzione per i punti ferita.</p>` : '';
    return tabs + top + `<div class="abil-grid">${cards}</div>` + choice + tip;
  },
  pb(ab, delta) { const b = App.draft.base; const nv = clamp(b[ab] + delta, 8, 15); const tmp = { ...b, [ab]: nv }; if (ABILITIES.reduce((t, a) => t + POINT_BUY_COST[tmp[a.id]], 0) > 27) { App.toast('Punti insufficienti'); return; } b[ab] = nv; saveDraft(); App.render(); },
  assignArr(ab, v) { App.draft.arrayAssign[ab] = v === '' ? null : Number(v); saveDraft(); App.render(); },
  assignRoll(ab, v) { App.draft.rollAssign[ab] = v === '' ? null : Number(v); saveDraft(); App.render(); },
  manualRolls() {
    const cur = App.draft.rolls || [];
    App.modal(`<h3>✎ I tuoi tiri</h3><p class="drop-cap">Tira <b>4d6</b> sei volte con i dadi veri: per ogni tiro scarta il dado più basso e somma gli altri tre. Scrivi qui i sei totali (da 3 a 18), poi li assegnerai alle caratteristiche.</p>
      <div class="manual-rolls">${[0, 1, 2, 3, 4, 5].map(i => `<div class="field"><label>Tiro ${i + 1}</label><input type="number" inputmode="numeric" min="3" max="18" id="mr${i}" value="${cur[i]?.v ?? ''}"></div>`).join('')}</div>
      <div class="actions"><button class="btn ink" onclick="App.closeModal()">Annulla</button><button class="btn gold" onclick="Creator.saveManualRolls()">Usa questi valori</button></div>`);
    setTimeout(() => $('#mr0')?.focus(), 50);
  },
  saveManualRolls() {
    const vals = [];
    for (let i = 0; i < 6; i++) { const v = readDie('#mr' + i, 18, 3); if (v == null) return; vals.push(v); }
    App.draft.rolls = vals.map(v => ({ v, dice: [], drop: -1, manual: true }));
    App.draft.rollAssign = {}; saveDraft(); App.closeModal(); App.render();
  },
  rollStats() {
    App.draft.rolls = Array.from({ length: 6 }, () => { const dice = [d(6), d(6), d(6), d(6)]; const min = Math.min(...dice); const drop = dice.indexOf(min); return { dice, drop, v: dice.reduce((a, b) => a + b) - min }; });
    App.draft.rollAssign = {}; saveDraft(); App._justRolled = true; App.render(); App._justRolled = false;
  },
  toggleAsi(ab) {
    const a = App.draft.asiChoice, n = D.asiChoiceCount();
    if (a.includes(ab)) a.splice(a.indexOf(ab), 1); else { if (a.length >= n) a.shift(); a.push(ab); }
    saveDraft(); App.render();
  },

  /* ---- IV. Background ---- */
  sBg() {
    const dr = App.draft, b = D.bg();
    const list = BACKGROUNDS.map(x => `<div class="sub-opt ${dr.bg === x.id ? 'on' : ''}" onclick="Creator.pickBg('${x.id}')" style="min-width:200px"><div class="t">${x.name}</div><div class="d">${x.skills.map(skillName).join(', ')}</div></div>`).join('');
    let det = '';
    if (b) det = `<div class="detail parchment corners" style="grid-template-columns:1fr">
      <div><h3 class="big">${b.name}</h3>
        <div class="pill-row">${b.skills.map(s => `<span class="pill">${skillName(s)}</span>`).join('')}${b.tools ? `<span class="pill ink">${b.tools}</span>` : ''}${b.langs ? `<span class="pill gold">+${b.langs} linguaggi</span>` : ''}<span class="pill gold">${b.gold} mo</span></div>
        <div class="two-col">
          <div><h4 class="rubric rubric-line">Privilegio: ${b.feature[0]}</h4><p class="drop-cap">${b.feature[1]}</p>
            <h4 class="rubric rubric-line">Equipaggiamento</h4><p>${b.equipment.join(', ')}, borsa con ${b.gold} mo.</p></div>
          <div><h4 class="rubric rubric-line">Spunti di personalità</h4>
            <div class="trait"><b>Tratto</b>${b.traits[0]}</div><div class="trait"><b>Ideale</b>${b.ideals[0]}</div><div class="trait"><b>Legame</b>${b.bonds[0]}</div><div class="trait"><b>Difetto</b>${b.flaws[0]}</div>
            <p class="small muted">Li potrai personalizzare al capitolo «Identità».</p></div>
        </div></div></div>`;
    return `<div class="sub-choices" style="gap:14px">${list}</div>${det}`;
  },
  pickBg(id) {
    const dr = App.draft; dr.bg = id; const b = byId(BACKGROUNDS, id);
    dr.skillsClass = dr.skillsClass.filter(s => !b.skills.includes(s)); dr.skillsExtra = dr.skillsExtra.filter(s => !b.skills.includes(s)); dr.langs = [];
    dr.traits = { personality: b.traits[0], ideals: b.ideals[0], bonds: b.bonds[0], flaws: b.flaws[0] };
    saveDraft(); App.render();
  },

  /* ---- V. Abilità, lingue, stile ---- */
  sSkills() {
    const dr = App.draft, c = D.cls(), fixed = D.fixedSkills(), extraN = D.extraSkillCount();
    const opt = (s, kind) => {
      const isFixed = fixed[s.id], inClass = dr.skillsClass.includes(s.id), inExtra = dr.skillsExtra.includes(s.id);
      let cls = '', src = '';
      if (isFixed) { cls = 'fixed'; src = isFixed; }
      else if (kind === 'class') { cls = inClass ? 'on' : inExtra ? 'disabled' : (!c.skillList.includes(s.id) ? 'disabled' : ''); if (inExtra) src = 'stirpe'; }
      else { cls = inExtra ? 'on' : inClass ? 'disabled' : ''; if (inClass) src = 'classe'; }
      return `<div class="skill-opt ${cls}" onclick="Creator.toggleSkill('${kind}','${s.id}')"><span class="gem"></span><span>${s.name}${src ? ` <span class="src">· ${src}</span>` : ''}</span><span class="ab">${abShort(s.ab)}</span></div>`;
    };
    let html = `<div class="parchment plain" style="padding:22px 26px"><h4 class="rubric rubric-line">Abilità di classe — scegline ${c.skillChoose} <span class="muted small">(${dr.skillsClass.length}/${c.skillChoose})</span></h4>
      <div class="skill-grid">${SKILLS.map(s => opt(s, 'class')).join('')}</div></div>`;
    if (extraN) html += `<div class="parchment plain" style="padding:22px 26px;margin-top:20px"><h4 class="rubric rubric-line">Abilità aggiuntive (stirpe o sovrapposizioni) — scegline ${extraN} <span class="muted small">(${dr.skillsExtra.length}/${extraN})</span></h4><div class="skill-grid">${SKILLS.map(s => opt(s, 'extra')).join('')}</div></div>`;
    if (c.expertise) {
      const pool = D.allSkills();
      html += `<div class="parchment plain" style="padding:22px 26px;margin-top:20px"><h4 class="rubric rubric-line">Maestria — raddoppia la competenza in ${c.expertise} abilità <span class="muted small">(${dr.expertise.length}/${c.expertise})</span></h4>
        <div class="sub-choices">${pool.map(s => `<div class="sub-opt ${dr.expertise.includes(s) ? 'on' : ''}" onclick="Creator.toggleExp('${s}')"><div class="t">${skillName(s)}</div></div>`).join('')}</div></div>`;
    }
    const ln = D.extraLangCount();
    html += `<div class="parchment plain" style="padding:22px 26px;margin-top:20px"><h4 class="rubric rubric-line">Linguaggi</h4>
      <p>Conosci già: <b>${D.fixedLangs().join(', ')}</b>${ln ? `. Scegline altri ${ln} <span class="muted small">(${dr.langs.length}/${ln})</span>:` : '.'}</p>
      ${ln ? `<div class="sub-choices">${LANGUAGES.filter(l => !D.fixedLangs().includes(l)).map(l => `<div class="sub-opt ${dr.langs.includes(l) ? 'on' : ''}" style="min-width:130px" onclick="Creator.toggleLang('${l.replace(/'/g, "\\'")}')"><div class="t">${l}</div></div>`).join('')}</div>` : ''}</div>`;
    if (c.fightingStyle) html += `<div class="parchment plain" style="padding:22px 26px;margin-top:20px"><h4 class="rubric rubric-line">Stile di combattimento</h4><div class="sub-choices">${FIGHTING_STYLES.map(([n, t]) => `<div class="sub-opt ${dr.style === n ? 'on' : ''}" style="max-width:300px" onclick="Creator.set('style','${n}')"><div class="t">${n}</div><div class="d">${t}</div></div>`).join('')}</div></div>`;
    if (D.sub()?.feat) html += `<div class="parchment plain" style="padding:22px 26px;margin-top:20px"><h4 class="rubric rubric-line">Talento dell’umano variante</h4><div class="sub-choices">${FEATS.map(f => `<div class="sub-opt ${dr.feat === f ? 'on' : ''}" style="min-width:150px" onclick="Creator.set('feat','${f.replace(/'/g, "\\'")}')"><div class="t">${f}</div></div>`).join('')}</div></div>`;
    return html;
  },
  toggleSkill(kind, id) {
    const dr = App.draft, c = D.cls();
    if (D.fixedSkills()[id]) return;
    if (kind === 'class') {
      if (!c.skillList.includes(id) || dr.skillsExtra.includes(id)) return;
      const a = dr.skillsClass; if (a.includes(id)) a.splice(a.indexOf(id), 1); else { if (a.length >= c.skillChoose) { App.toast(`Massimo ${c.skillChoose} abilità di classe`); return; } a.push(id); }
    } else {
      if (dr.skillsClass.includes(id)) return;
      const a = dr.skillsExtra, n = D.extraSkillCount(); if (a.includes(id)) a.splice(a.indexOf(id), 1); else { if (a.length >= n) a.shift(); a.push(id); }
    }
    dr.expertise = dr.expertise.filter(s => D.allSkills().includes(s));
    saveDraft(); App.render();
  },
  toggleExp(id) { const a = App.draft.expertise, n = D.cls().expertise; if (a.includes(id)) a.splice(a.indexOf(id), 1); else { if (a.length >= n) a.shift(); a.push(id); } saveDraft(); App.render(); },
  toggleLang(l) { const a = App.draft.langs, n = D.extraLangCount(); if (a.includes(l)) a.splice(a.indexOf(l), 1); else { if (a.length >= n) a.shift(); a.push(l); } saveDraft(); App.render(); },

  /* ---- VI. Equipaggiamento ---- */
  weaponFilter(label) {
    const l = label.toLowerCase();
    return WEAPONS.filter(w => (l.includes('semplice') ? w.cat === 'semplice' : l.includes('guerra') ? w.cat === 'guerra' : true) && (l.includes('mischia') ? !w.dist : true));
  },
  sEquip() {
    const dr = App.draft, c = D.cls(), bg = D.bg();
    const groups = c.equipment.map((g, gi) => {
      const sel = dr.equip[gi] ?? 0;
      return `<div class="eq-group"><div class="opts">${g.map((o, oi) => `
        ${oi ? '<span class="or" style="align-self:center;font-family:var(--f-head);color:var(--gold)">oppure</span>' : ''}
        <div class="eq-opt ${sel === oi ? 'on' : ''}" onclick="Creator.pickEq(${gi},${oi},event)">
          ${o.map((it, ii) => it.includes('a scelta') ? `<div><span class="or">${it}</span><select onclick="event.stopPropagation()" onchange="Creator.eqSel('${gi}-${oi}-${ii}',this.value)">${this.weaponFilter(it).map(w => `<option ${dr.equipSel[`${gi}-${oi}-${ii}`] === w.n ? 'selected' : ''}>${w.n}</option>`).join('')}</select></div>` : `<div><b>${it}</b>${PACKS[it] ? `<div class="small muted">${PACKS[it].slice(0, 5).join(', ')}…</div>` : ''}${findWeapon(it) ? `<div class="small muted">${findWeapon(it).dmg} ${findWeapon(it).t}</div>` : ''}${findArmor(it) ? `<div class="small muted">CA ${findArmor(it).cat === 'scudo' ? '+2' : findArmor(it).ac}</div>` : ''}</div>`).join('')}
        </div>`).join('')}</div></div>`;
    }).join('');
    return `<div class="parchment plain" style="padding:22px 26px"><h4 class="rubric rubric-line">Equipaggiamento del ${c.name.toLowerCase()}</h4>${groups}</div>
      <div class="parchment plain" style="padding:22px 26px;margin-top:20px"><h4 class="rubric rubric-line">Dal tuo passato (${bg.name})</h4><p>${bg.equipment.join(' · ')}</p><p><span class="coin mo" style="display:inline-grid;vertical-align:middle;margin-right:8px">MO</span><b>${bg.gold}</b> monete d’oro</p></div>`;
  },
  pickEq(gi, oi) { App.draft.equip[gi] = oi; saveDraft(); App.render(); },
  eqSel(key, v) { App.draft.equipSel[key] = v; const [gi, oi] = key.split('-').map(Number); App.draft.equip[gi] = oi; saveDraft(); App.render(); },
  syncEquipDefaults() { const c = D.cls(); c.equipment.forEach((g, gi) => { if (App.draft.equip[gi] == null) App.draft.equip[gi] = 0; }); },
  buildInventory() {
    const dr = App.draft, c = D.cls(), bg = D.bg(), inv = [];
    const push = name => {
      let qty = 1; const m = name.match(/^(.*?)\s*×\s*(\d+)$/); if (m) { name = m[1]; qty = Number(m[2]); }
      if (PACKS[name]) { PACKS[name].forEach(push); return; }
      const w = findWeapon(name), a = findArmor(name);
      const ex = inv.find(i => i.name === name); if (ex) { ex.qty += qty; return; }
      inv.push({ id: uid(), name, qty, kind: w ? 'weapon' : a ? 'armor' : 'item', w: w ? w.w : a ? a.w : itemWeight(name), equipped: !!(w || a), notes: '' });
    };
    c.equipment.forEach((g, gi) => {
      const oi = dr.equip[gi] ?? 0;
      g[oi].forEach((it, ii) => { if (it.includes('a scelta')) push(dr.equipSel[`${gi}-${oi}-${ii}`] || this.weaponFilter(it)[0].n); else push(it); });
    });
    bg.equipment.forEach(push);
    // solo un'armatura indossata
    let armorOn = false; inv.forEach(i => { if (i.kind === 'armor' && findArmor(i.name).cat !== 'scudo') { if (armorOn) i.equipped = false; armorOn = true; } });
    return inv;
  },

  /* ---- VII. Incantesimi ---- */
  sSpells() {
    const dr = App.draft, c = D.cls(), s = D.sub();
    let html = '';
    if (s?.cantrip) {
      html += `<div class="parchment plain" style="padding:22px 26px;margin-bottom:20px"><h4 class="rubric rubric-line">Trucchetto della stirpe (${s.name})</h4><div class="spell-grid">${SPELLS.filter(x => x.l === 0 && x.c.includes(s.cantrip)).map(x => `<div class="spell-opt ${dr.raceCantrip === x.n ? 'on' : ''}" onclick="Creator.set('raceCantrip','${x.n.replace(/'/g, "\\'")}')"><div class="n">${x.n}</div><div class="sc">${x.s}</div><div class="d">${x.d}</div></div>`).join('')}</div></div>`;
    }
    if (!D.hasSpells()) {
      const msg = c.caster === 'half' ? `Il ${c.name.toLowerCase()} impara a lanciare incantesimi a partire dal 2° livello. Per ora affidati al tuo acciaio!` : `Il ${c.name.toLowerCase()} non lancia incantesimi: il suo potere è altrove. ${['guerriero', 'ladro'].includes(c.id) ? 'Al 3° livello alcuni archetipi (Cavaliere Mistico, Mistificatore Arcano) aprono le porte della magia.' : ''}`;
      return html + `<div class="parchment corners" style="padding:40px;text-align:center"><div style="font-size:60px;opacity:.5">⚔</div><p class="lore" style="max-width:560px;margin:10px auto;font-size:1.15em">${msg}</p></div>`;
    }
    const list = lv => SPELLS.filter(x => x.l === lv && x.c.includes(c.id));
    const card = (x, arr, max, key) => { const on = arr.includes(x.n), lock = !on && arr.length >= max; return `<div class="spell-opt ${on ? 'on' : ''} ${lock ? 'locked' : ''}" onclick="Creator.toggleSpell('${key}','${x.n.replace(/'/g, "\\'")}')"><div class="n">${x.n}</div><div class="sc">${x.s}</div><div class="d">${x.d}</div></div>`; };
    const cn = D.cantripCount(), sn = D.spellCount();
    const lbl = c.spellbook ? 'Incantesimi nel libro' : c.spellMode === 'prepared' ? 'Incantesimi preparati' : 'Incantesimi conosciuti';
    html += `<div class="spell-stats"><div class="box"><div class="k">TRUCCHETTI</div><div class="v">${dr.cantrips.length}/${cn}</div></div><div class="box"><div class="k">${lbl.toUpperCase()}</div><div class="v">${dr.spells.length}/${sn}</div></div><div class="box"><div class="k">SLOT DI 1° LIVELLO</div><div class="v">${c.caster === 'pact' ? 1 : 2}</div></div><div class="box"><div class="k">CARATTERISTICA</div><div class="v" style="font-size:1.2em">${abName(c.spellAb)}</div></div></div>`;
    html += `<div class="parchment plain" style="padding:22px 26px"><h4 class="rubric rubric-line">Trucchetti — scegline ${cn}</h4><div class="spell-grid">${list(0).map(x => card(x, dr.cantrips, cn, 'cantrips')).join('')}</div></div>`;
    html += `<div class="parchment plain" style="padding:22px 26px;margin-top:20px"><h4 class="rubric rubric-line">${lbl} di 1° livello — scegline ${sn}</h4>${c.spellMode === 'prepared' && !c.spellbook ? '<p class="small muted">Come chierico o druido conosci tutta la lista: ogni giorno scegli quali preparare. Potrai cambiarli dalla scheda dopo un riposo lungo.</p>' : ''}<div class="spell-grid">${list(1).map(x => card(x, dr.spells, sn, 'spells')).join('')}</div></div>`;
    return html;
  },
  toggleSpell(key, n) {
    const a = App.draft[key], max = key === 'cantrips' ? D.cantripCount() : D.spellCount();
    if (a.includes(n)) a.splice(a.indexOf(n), 1); else { if (a.length >= max) return; a.push(n); }
    saveDraft(); App.render();
  },

  /* ---- VIII. Identità ---- */
  sIdent() {
    const dr = App.draft, bg = D.bg(), c = D.cls();
    const field = (k, label, ph = '') => `<div class="field"><label>${label}</label><input type="text" value="${esc(dr[k])}" placeholder="${ph}" oninput="Creator.setq('${k}',this.value)"></div>`;
    const look = Object.entries({ eta: 'Età', altezza: 'Altezza', peso: 'Peso', occhi: 'Occhi', capelli: 'Capelli', carnagione: 'Carnagione' }).map(([k, l]) => `<div class="field"><label>${l}</label><input type="text" value="${esc(dr.look[k])}" oninput="Creator.setLook('${k}',this.value)"></div>`).join('');
    const tsel = (k, label, opts) => `<div class="field"><label>${label}</label><textarea oninput="Creator.setTrait('${k}',this.value)">${esc(dr.traits[k])}</textarea>
      <div class="row" style="gap:6px;margin-top:4px">${opts.map(o => `<button class="btn xs ghost" style="color:var(--crimson);box-shadow:inset 0 0 0 1px rgba(123,31,22,.4)" onclick="Creator.setTrait('${k}',this.dataset.v,true)" data-v="${esc(o)}">${esc(o.slice(0, 34))}…</button>`).join('')}</div></div>`;
    const pics = [...new Set([c.img, D.race().img, ...PORTRAITS])];
    return `<div class="parchment corners" style="padding:30px 34px">
      <div class="two-col">
        <div>
          ${field('name', 'Nome dell’eroe', 'es. Thorin Scudodiquercia')}
          <div style="height:14px"></div>${field('player', 'Nome del giocatore', 'chi lo interpreta')}
          <div style="height:14px"></div>
          <div class="field"><label>Allineamento</label><select onchange="Creator.set('alignment',this.value)">${ALIGNMENTS.map(a => `<option ${dr.alignment === a ? 'selected' : ''}>${a}</option>`).join('')}</select></div>
          ${c.subclassLevel === 1 ? `<div style="height:14px"></div><div class="field"><label>${c.subclassLabel}</label><select onchange="Creator.set('subclass',this.value)"><option value="">—</option>${c.subclasses.map(s => `<option ${dr.subclass === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>` : ''}
          <h4 class="rubric rubric-line" style="margin-top:22px">Aspetto</h4>
          <div class="three-col" style="gap:12px">${look}</div>
        </div>
        <div>
          <h4 class="rubric rubric-line">Ritratto</h4>
          <div class="portrait-pick">
            ${pics.map(p => `<div class="pp ${dr.portrait === p || (!dr.portrait && p === c.img) ? 'on' : ''}" style="background-image:url('${p}')" onclick="Creator.set('portrait','${p}')"></div>`).join('')}
            ${dr.portrait && dr.portrait.startsWith('data:') ? `<div class="pp on" style="background-image:url('${dr.portrait}')"></div>` : ''}
            <label class="pp upload">Carica<br>immagine<input type="file" accept="image/*" hidden onchange="Creator.upload(this)"></label>
          </div>
        </div>
      </div>
      <div class="divider"><span>✦ ✦ ✦</span></div>
      <h4 class="rubric rubric-line">Personalità</h4>
      <div class="two-col">
        ${tsel('personality', 'Tratti caratteriali', bg.traits)}
        ${tsel('ideals', 'Ideali', bg.ideals)}
        ${tsel('bonds', 'Legami', bg.bonds)}
        ${tsel('flaws', 'Difetti', bg.flaws)}
      </div>
      <div class="field" style="margin-top:18px"><label>Storia</label><textarea style="min-height:120px" oninput="Creator.setq('backstory',this.value)" placeholder="Da dove viene il tuo eroe? Cosa lo spinge all’avventura?">${esc(dr.backstory)}</textarea></div>
    </div>`;
  },
  setq(k, v) { App.draft[k] = v; saveDraft(); if (k === 'name') { const h = document.querySelector('.pv-name h3'); if (h) h.textContent = v || 'Senza nome'; } },
  setLook(k, v) { App.draft.look[k] = v; saveDraft(); },
  setTrait(k, v, rerender) { App.draft.traits[k] = v; saveDraft(); if (rerender) App.render(); },
  upload(input) { resizeImage(input.files[0], url => { App.draft.portrait = url; saveDraft(); App.render(); }); },

  /* ---- IX. Riepilogo ---- */
  sFinal() {
    const ch = this.build(true);
    return `<div class="parchment corners summary-sheet">${Sheet.summary(ch)}</div>`;
  },

  build(preview = false) {
    const dr = App.draft, c = D.cls(), r = D.race(), s = D.sub(), bg = D.bg();
    const base = {}; ABILITIES.forEach(a => base[a.id] = D.base(a.id));
    const ch = {
      id: uid(), created: Date.now(), name: dr.name.trim() || 'Senza nome', player: dr.player, race: dr.race, subrace: dr.subrace, ancestry: dr.ancestry,
      cls: dr.cls, subclass: dr.subclass, level: 1, xp: 0, background: dr.bg, alignment: dr.alignment,
      base, raceBonus: D.raceBonus(), levelAsi: {},
      skills: D.allSkills(), expertise: [...dr.expertise], languages: [...D.fixedLangs(), ...dr.langs],
      fightingStyle: dr.style, feats: dr.feat ? [dr.feat] : [],
      hp: { max: 0, cur: 0, temp: 0 }, hdUsed: 0, death: { s: 0, f: 0 }, inspiration: false, conditions: [], exhaustion: 0,
      inventory: preview ? [] : this.buildInventory(),
      coins: { mr: 0, ma: 0, me: 0, mo: bg.gold, mp: 0 },
      spells: [
        ...(dr.raceCantrip ? [{ n: dr.raceCantrip, l: 0, prepared: true, race: true }] : []),
        ...(r.id === 'gnomo' && s?.id === 'foreste' ? [{ n: 'Illusione Minore', l: 0, prepared: true, race: true }] : []),
        ...(r.id === 'tiefling' ? [{ n: 'Taumaturgia', l: 0, prepared: true, race: true }] : []),
        ...(s?.id === 'drow' ? [{ n: 'Luci Danzanti', l: 0, prepared: true, race: true }] : []),
        ...dr.cantrips.map(n => ({ n, l: 0, prepared: true })),
        ...dr.spells.map((n, i) => ({ n, l: 1, prepared: !c.spellbook || i < Math.max(1, modOf(D.score('int')) + 1) })),
      ],
      slotsUsed: [0, 0, 0, 0, 0, 0, 0, 0, 0], res: {},
      traits: { ...dr.traits }, look: { ...dr.look }, backstory: dr.backstory, notes: '', journal: [],
      portrait: dr.portrait || c.img, acBonus: 0, speedBonus: 0, initBonus: 0, customAttacks: [], customRes: [], customFeatures: [],
      allies: '', treasure: '',
    };
    if (preview) ch.inventory = this.buildInventory();
    ch.hp.max = c.hd + R.mod(ch, 'cos') + (s?.hpPerLevel || 0); ch.hp.cur = ch.hp.max;
    return ch;
  },
  finish() {
    for (let i = 0; i < STEPS.length - 1; i++) { const e = this.validate(i); if (e) { App.toast(e); App.draft.step = i; saveDraft(); App.render(); return; } }
    const ch = this.build();
    App.heroes.push(ch); App.save(); localStorage.removeItem(DRAFT_KEY); App.draft = null;
    App.tab = 'combattimento'; App.go('sheet', ch.id);
    App.toast(`${ch.name} si unisce alla compagnia!`);
  },
};

function itemWeight(n) {
  const t = { 'Zaino': 2.5, 'Giaciglio': 3.5, 'Razioni': 1, 'Otre': 2.5, 'Corda di canapa 15 m': 5, 'Corda di seta 15 m': 2.5, 'Piede di porco': 2.5, 'Martello': 1.5,
    'Libro di studio': 2.5, 'Libro degli incantesimi': 1.5, 'Libro di preghiere': 2.5, 'Coperta': 1.5, 'Coperta invernale': 1.5, 'Abiti comuni': 1.5, 'Abiti pregiati': 3, 'Abiti da viaggiatore': 2,
    'Paramenti': 2, 'Costume': 2, 'Pentola di ferro': 5, 'Pala': 2.5, 'Lanterna schermabile': 1, 'Lampada': 0.5, 'Forziere': 12.5, 'Gavetta': 0.5, 'Sfere metalliche': 0.001,
    'Torcia': 0.5, 'Chiodi da rocciatore': 0.125, 'Chiodi': 0.125, 'Frecce': 0.05, 'Quadrelli': 0.075, 'Rampino': 2, 'Catena 3 m': 5, 'Kit del guaritore': 1.5, 'Liuto': 1, 'Bastone': 2 };
  const base = String(n).replace(/\s*\(.*\)$/, '');
  return t[base] ?? (/pozion|ampoll|fiala|boccett/i.test(n) ? 0.5 : /pergamen|lettera|mappa|pennino|anello|simbolo|insegna/i.test(n) ? 0 : 0.5);
}
function resizeImage(file, cb) {
  if (!file) return;
  const rd = new FileReader();
  rd.onload = () => { const img = new Image(); img.onload = () => { const m = 520, sc = Math.min(1, m / Math.max(img.width, img.height)); const cv = document.createElement('canvas'); cv.width = img.width * sc; cv.height = img.height * sc; cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); cb(cv.toDataURL('image/jpeg', .82)); }; img.src = rd.result; };
  rd.readAsDataURL(file);
}

/* =========================================================
   SCHEDA DINAMICA
   ========================================================= */
const Sheet = {
  /* riepilogo statico (usato anche nell'ultimo passo della creazione) */
  summary(c) {
    const r = R.race(c), s = R.sub(c), cl = R.cls(c), bg = R.bg(c);
    const abil = ABILITIES.map(a => `<div class="ab-box" style="cursor:default"><div class="k">${a.short}</div><div class="m">${sgn(R.mod(c, a.id))}</div><div class="s">${R.score(c, a.id)}</div></div>`).join('');
    const skills = SKILLS.map(sk => `<div class="prof-row" style="cursor:default"><span class="dot ${R.skillLevel(c, sk.id) === 2 ? 'e' : R.skillLevel(c, sk.id) ? 'p' : ''}"></span><span class="val">${sgn(R.skill(c, sk.id))}</span><span>${sk.name}</span><span class="ab">${abShort(sk.ab)}</span></div>`).join('');
    return `<div class="summary-grid">
      <div>
        <div class="detail portrait" style="margin:0;display:block;padding:0"><img src="${c.portrait}" alt=""></div>
        <h3 class="title-deco" style="font-size:2em;margin-top:14px;filter:none;-webkit-text-fill-color:var(--crimson)">${esc(c.name)}</h3>
        <p style="font-family:var(--f-fell);margin:4px 0">${esc(s && s.id !== 'standard' ? s.name : r.name)} · ${cl.name} 1° · ${bg.name}</p>
        <p class="small muted">${esc(c.alignment)}${c.player ? ' · giocato da ' + esc(c.player) : ''}</p>
        <div class="defense" style="margin-top:16px">
          <div class="shield-wrap"><div class="shield-stat"><div class="k">CA</div><div class="v">${R.ac(c)}</div></div></div>
          <div class="shield-wrap"><div class="shield-stat"><div class="k">PF</div><div class="v">${c.hp.max}</div></div></div>
          <div class="shield-wrap"><div class="shield-stat"><div class="k">Iniz.</div><div class="v">${sgn(R.init(c))}</div></div></div>
        </div>
      </div>
      <div>
        <div class="stats-layout" style="grid-template-columns:100px 1fr 1fr;gap:20px">
          <div class="ab-col">${abil}</div>
          <div class="list-box"><h4 class="rubric rubric-line">Abilità</h4>${skills}</div>
          <div>
            <h4 class="rubric rubric-line">Tiri salvezza</h4>
            ${ABILITIES.map(a => `<div class="prof-row" style="cursor:default"><span class="dot ${R.saveProf(c, a.id) ? 'p' : ''}"></span><span class="val">${sgn(R.save(c, a.id))}</span><span>${a.name}</span></div>`).join('')}
            <h4 class="rubric rubric-line" style="margin-top:16px">Equipaggiamento</h4>
            <p class="small">${c.inventory.map(i => i.name + (i.qty > 1 ? ' ×' + i.qty : '')).join(', ')}; ${c.coins.mo} mo.</p>
            ${c.spells.length ? `<h4 class="rubric rubric-line" style="margin-top:16px">Incantesimi</h4><p class="small">${c.spells.map(x => x.n).join(', ')}</p>` : ''}
            <h4 class="rubric rubric-line" style="margin-top:16px">Linguaggi</h4><p class="small">${c.languages.join(', ')}</p>
          </div>
        </div>
      </div>
    </div>`;
  },

  render() {
    const c = App.hero(); if (!c) { App.view = 'home'; return Home.render(); }
    const r = R.race(c), s = R.sub(c), cl = R.cls(c), bg = R.bg(c);
    const next = XP_TABLE[c.level] ?? null, prev = XP_TABLE[c.level - 1];
    const xpPct = next ? clamp((c.xp - prev) / (next - prev) * 100, 0, 100) : 100;
    const canLevel = next != null && c.xp >= next;
    const tabs = [['combattimento', 'Combattimento'], ['caratteristiche', 'Caratteristiche'], ...(R.isCaster(c) ? [['magia', 'Incantesimi']] : []), ['inventario', 'Inventario'], ['privilegi', 'Privilegi'], ['personaggio', 'Personaggio'], ['diario', 'Diario']];
    if (!tabs.some(t => t[0] === App.tab)) App.tab = 'combattimento';
    return `
    <div class="topbar">
      <button class="back-btn" onclick="App.back()" aria-label="Indietro">‹</button>
      <h1 class="title-deco brand" onclick="App.go('home')">Cronache del Tavolo</h1>
      <div class="grow"></div>
      ${Cloud.user ? `<span class="cloud-status ${Cloud.status}">${Cloud.statusLabel()}</span>` : ''}
      <div class="tb-actions">
        ${c.partyId && Cloud.partyName(c.partyId) ? `<button class="btn ghost sm" onclick="Party.open('${c.partyId}')">⚑ ${esc(Cloud.partyName(c.partyId))}</button>` : ''}
        <button class="btn ghost sm" onclick="Sheet.shortRest()">☾ <span class="wide">Riposo </span>breve</button>
        <button class="btn ghost sm" onclick="Sheet.longRest()">✶ <span class="wide">Riposo </span>lungo</button>
        <button class="btn ghost sm" onclick="App.exportOne('${c.id}')">Esporta</button>
        <button class="btn ghost sm wide-only" onclick="App.go('home')">Taverna</button>
      </div>
    </div>
    <div class="sheet-wrap">
      <section class="sheet-banner">
        <div class="bg" style="background-image:url('${c.portrait}')"></div>
        <div class="medallion" style="background-image:url('${c.portrait}')" onclick="Sheet.changePortrait()" title="Cambia ritratto"></div>
        <div>
          <span class="eyebrow">${c.player ? 'Giocato da ' + esc(c.player) : 'Avventuriero'}</span>
          <h1 class="title-deco">${esc(c.name)}</h1>
          <div class="meta">${esc(s && s.id !== 'standard' ? s.name : r.name)} · ${cl.name}${c.subclass ? ' (' + esc(c.subclass) + ')' : ''} · ${bg.name}</div>
          <div class="tags"><span class="tag">${esc(c.alignment)}</span><span class="tag">Competenza ${sgn(R.prof(c))}</span>${c.ancestry ? `<span class="tag">Drago ${byId(DRAGON_ANCESTRY, c.ancestry).name}</span>` : ''}${c.conditions.map(id => `<span class="tag" style="border-color:var(--blood);color:#ff9a80">${byId(CONDITIONS, id).name}</span>`).join('')}${c.exhaustion ? `<span class="tag" style="border-color:var(--blood);color:#ff9a80">Indebolimento ${c.exhaustion}</span>` : ''}</div>
          <div class="xpbar"><div class="track"><div class="fill" style="width:${xpPct}%"></div></div>
            <div class="lbls"><span>PE ${c.xp.toLocaleString('it-IT')}</span><span>${next ? 'Prossimo livello: ' + next.toLocaleString('it-IT') : 'Livello massimo'}</span></div></div>
          <div class="row" style="margin-top:10px;gap:8px">
            <input class="inkinput" type="number" id="xpadd" placeholder="+ PE" style="width:100px;background:rgba(0,0,0,.4);color:var(--parch);border-bottom-color:var(--gold)">
            <button class="btn sm" onclick="Sheet.addXp()">Aggiungi PE</button>
            ${canLevel ? `<button class="btn gold sm" onclick="Sheet.levelUp()">✦ Sali di livello!</button>` : `<button class="btn ghost sm" onclick="Sheet.levelUp()" title="Il master ha deciso di farvi salire di livello">Sali di livello</button>`}
          </div>
        </div>
        <div class="banner-level"><div class="big"><b>${c.level}</b><small>LIVELLO</small></div></div>
      </section>

      ${this.vitals(c)}

      <nav class="sheet-tabs">${tabs.map(([k, t]) => `<button class="${App.tab === k ? 'on' : ''}" onclick="Sheet.tab('${k}')">${t}</button>`).join('')}</nav>
      <div class="tab-body parchment">${this['t_' + App.tab](c)}</div>
    </div>`;
  },
  tab(k) { App.tab = k; App.render(); },
  mutate(fn, rerender = true) { const c = App.hero(); fn(c); App.commit(rerender); },

  /* ---- vitali ---- */
  vitals(c) {
    const pct = clamp(c.hp.cur / c.hp.max * 100, 0, 100), tmpPct = clamp(c.hp.temp / c.hp.max * 100, 0, 100 - pct);
    const st = pct <= 25 ? 'low' : pct <= 55 ? 'mid' : '';
    const dying = c.hp.cur <= 0;
    return `<div class="vitals">
      <div class="hp-panel parchment corners" id="hp-panel">
        <div class="hp-head">
          <div><div class="rubric">Punti Ferita</div><div class="num">${c.hp.cur}<small> / ${c.hp.max}</small>${c.hp.temp ? ` <small style="color:var(--azure)">+${c.hp.temp} temp</small>` : ''}</div></div>
          <div class="center"><div class="rubric small">Dadi Vita</div><div style="font-family:var(--f-num);font-size:1.4em">${c.level - c.hdUsed}<span class="muted small">/${c.level}</span> d${R.hitDie(c)}</div></div>
        </div>
        <div class="hp-bar"><div class="ghost" style="width:${pct}%"></div><div class="fill ${st}" style="width:${pct}%"></div><div class="temp" style="left:${pct}%;width:${tmpPct}%"></div><div class="txt">${dying ? 'A TERRA — tiri salvezza contro morte' : st === 'low' ? 'In grave pericolo' : st === 'mid' ? 'Ferito' : 'In forze'}</div></div>
        <div class="hp-controls">
          <input type="number" id="hpval" value="" placeholder="0" min="0" onkeydown="if(event.key==='Enter')Sheet.hp('dmg')">
          <button class="btn dmg" onclick="Sheet.hp('dmg')">⚔ Danno</button>
          <button class="btn heal" onclick="Sheet.hp('heal')">✚ Cura</button>
          <button class="btn tmp" onclick="Sheet.hp('temp')">◈ PF temporanei</button>
          <div class="grow"></div>
          <button class="btn ink sm" onclick="Sheet.editMaxHp()">PF massimi</button>
        </div>
        ${dying || c.death.s || c.death.f ? `<div class="death">
          <div class="grp"><span>SUCCESSI</span>${[1, 2, 3].map(i => `<div class="pip ok ${c.death.s >= i ? 'on' : ''}" onclick="Sheet.death('s',${i})"></div>`).join('')}</div>
          <div class="grp"><span>FALLIMENTI</span>${[1, 2, 3].map(i => `<div class="pip ko ${c.death.f >= i ? 'on' : ''}" onclick="Sheet.death('f',${i})"></div>`).join('')}</div>
          <button class="btn sm" onclick="Sheet.deathRoll()">Tira TS contro morte</button>
          <div class="manual-die"><label>✎ Ho tirato io il d20:</label><input type="number" inputmode="numeric" min="1" max="20" id="death-man" placeholder="1–20"><button class="btn sm" onclick="const v = readDie('#death-man', 20); if (v != null) Sheet.deathRoll(v)">Segna</button></div>
        </div>` : ''}
      </div>
      <div class="quick-box parchment corners">
        <div class="defense">
          <div class="shield-wrap" title="${R.acNote(c)}"><div class="shield-stat"><div class="k">Classe Armatura</div><div class="v">${R.ac(c)}</div><div class="s">${R.acNote(c)}</div></div></div>
          <div class="shield-wrap" style="cursor:pointer" onclick="Dice.roll('Iniziativa','1d20${R.init(c) >= 0 ? '+' : ''}${R.init(c)}',true)"><div class="shield-stat"><div class="k">Iniziativa</div><div class="v">${sgn(R.init(c))}</div><div class="s">clic per tirare</div></div></div>
          <div class="shield-wrap"><div class="shield-stat"><div class="k">Velocità</div><div class="v">${String(R.speed(c)).replace('.', ',')}</div><div class="s">metri</div></div></div>
        </div>
        <div class="row" style="margin-top:14px;justify-content:space-between">
          <div class="inspiration" onclick="Sheet.mutate(c=>c.inspiration=!c.inspiration)"><div class="insp-star ${c.inspiration ? 'on' : ''}">★</div><div><div class="rubric">Ispirazione</div><div class="small muted">${c.inspiration ? 'Pronta all’uso' : 'Non disponibile'}</div></div></div>
          <div class="center"><div class="rubric">Percezione passiva</div><div style="font-family:var(--f-num);font-size:1.6em">${R.passive(c)}</div></div>
        </div>
      </div>
    </div>`;
  },
  hp(kind) {
    const el = $('#hpval'); const v = Math.abs(parseInt(el.value)); if (!v) { el.focus(); return; }
    const c = App.hero(); const panel = $('#hp-panel');
    if (kind === 'dmg') {
      let rem = v; if (c.hp.temp) { const t = Math.min(c.hp.temp, rem); c.hp.temp -= t; rem -= t; }
      const before = c.hp.cur;
      c.hp.cur = Math.max(0, c.hp.cur - rem);
      if (before === 0 && rem > 0) c.death.f = Math.min(3, c.death.f + 1);
      if (rem - before >= c.hp.max) App.toast('Danno massiccio: morte istantanea!');
      App.floatNum('−' + v, '#ff5a3c', panel); panel.classList.add('shake');
    } else if (kind === 'heal') {
      c.hp.cur = Math.min(c.hp.max, c.hp.cur + v); c.death = { s: 0, f: 0 };
      App.floatNum('+' + v, '#7fe08a', panel);
    } else { c.hp.temp = Math.max(c.hp.temp, v); App.floatNum('◈' + v, '#8fb8ff', panel); }
    setTimeout(() => App.commit(), 380);
  },
  editMaxHp() {
    const c = App.hero();
    App.modal(`<h3>Punti ferita massimi</h3><p>Modifica manualmente i PF massimi (ad esempio per un talento come Robusto o un oggetto magico).</p>
      <div class="field"><label>PF massimi</label><input type="number" id="mhp" value="${c.hp.max}"></div>
      <div class="actions"><button class="btn ink" onclick="App.closeModal()">Annulla</button><button class="btn primary" onclick="Sheet.mutate(c=>{c.hp.max=Math.max(1,parseInt($('#mhp').value)||1);c.hp.cur=Math.min(c.hp.cur,c.hp.max)});App.closeModal()">Salva</button></div>`);
  },
  death(k, i) { this.mutate(c => { c.death[k] = c.death[k] === i ? i - 1 : i; if (c.death.s >= 3) { App.toast('Stabilizzato!'); } if (c.death.f >= 3) App.toast('L’eroe è caduto…'); }); },
  deathRoll(manual) {
    const v = manual ?? d(20); const c = App.hero();
    if (v === 20) { c.hp.cur = 1; c.death = { s: 0, f: 0 }; App.toast('20 naturale! Torni in piedi con 1 PF'); }
    else if (v === 1) c.death.f = Math.min(3, c.death.f + 2);
    else if (v >= 10) c.death.s = Math.min(3, c.death.s + 1);
    else c.death.f = Math.min(3, c.death.f + 1);
    if (manual == null) Dice.show('TS contro morte', v, `d20 → ${v}${v >= 10 ? ' · successo' : ' · fallimento'}`, v === 20, v === 1);
    else if (v !== 20) App.toast(`TS contro morte: ${v} · ${v === 1 ? 'due fallimenti' : v >= 10 ? 'successo' : 'fallimento'}`);
    App.commit();
  },
  addXp() { const v = parseInt($('#xpadd').value); if (!v) return; this.mutate(c => { c.xp = Math.max(0, c.xp + v); }); App.toast(`+${v} punti esperienza`); },
  changePortrait() {
    const c = App.hero();
    App.modal(`<h3>Cambia ritratto</h3><div class="portrait-pick">${PORTRAITS.map(p => `<div class="pp ${c.portrait === p ? 'on' : ''}" style="background-image:url('${p}')" onclick="Sheet.mutate(c=>c.portrait='${p}');App.closeModal()"></div>`).join('')}<label class="pp upload">Carica<br>immagine<input type="file" accept="image/*" hidden onchange="resizeImage(this.files[0],u=>{Sheet.mutate(c=>c.portrait=u);App.closeModal()})"></label></div><div class="actions"><button class="btn ink" onclick="App.closeModal()">Chiudi</button></div>`);
  },

  /* ---- riposi ---- */
  shortRest() {
    const c = App.hero(), left = c.level - c.hdUsed;
    App.modal(`<h3>☾ Riposo breve</h3><p class="drop-cap">Un’ora di sosta: bende, una pipa, un sorso d’acqua. Puoi spendere Dadi Vita per recuperare punti ferita (d${R.hitDie(c)} ${sgn(R.mod(c, 'cos'))} ciascuno).</p>
      <p>Dadi Vita disponibili: <b>${left}</b> · PF attuali <b id="sr-hp">${c.hp.cur}</b> / ${c.hp.max}</p>
      <div class="row"><button class="btn heal" ${left ? '' : 'disabled'} id="sr-btn" onclick="Sheet.spendHd()">Tira e spendi un Dado Vita</button><span id="sr-log" class="muted"></span></div>
      <div class="manual-die"><label>✎ Ho tirato io il d${R.hitDie(c)}:</label><input type="number" inputmode="numeric" min="1" max="${R.hitDie(c)}" id="sr-man" placeholder="1–${R.hitDie(c)}"><button class="btn heal sm" id="sr-man-btn" ${left ? '' : 'disabled'} onclick="Sheet.spendHd(true)">Spendi</button></div>
      <p class="small muted" style="margin-top:14px">Terminando il riposo si ricaricano le risorse «per riposo breve»${c.cls === 'warlock' ? ' e gli slot del patto' : ''}.</p>
      <div class="actions"><button class="btn ink" onclick="App.closeModal()">Annulla</button><button class="btn primary" onclick="Sheet.endShortRest()">Termina il riposo</button></div>`);
  },
  spendHd(manual = false) {
    const c = App.hero(); if (c.hdUsed >= c.level) return;
    const roll = manual ? readDie('#sr-man', R.hitDie(c)) : d(R.hitDie(c)); if (roll == null) return;
    const gain = Math.max(1, roll + R.mod(c, 'cos'));
    c.hdUsed++; c.hp.cur = Math.min(c.hp.max, c.hp.cur + gain); App.save();
    $('#sr-hp').textContent = c.hp.cur; $('#sr-log').textContent = `d${R.hitDie(c)} → ${roll}${manual ? ' (tuo)' : ''}, +${gain} PF`;
    if (manual) $('#sr-man').value = '';
    if (c.hdUsed >= c.level) { $('#sr-btn').disabled = true; $('#sr-man-btn').disabled = true; }
  },
  endShortRest() {
    this.mutate(c => { R.resources(c).forEach(r => { if (r.reset === 'breve') c.res[r.id] = 0; }); });
    App.closeModal(); App.toast('Il gruppo riprende il cammino');
  },
  longRest() {
    App.modal(`<h3>✶ Riposo lungo</h3><p class="drop-cap">Otto ore di sonno al riparo. Al risveglio recuperi tutti i punti ferita, metà dei Dadi Vita spesi, tutti gli slot incantesimo e le risorse. L’indebolimento diminuisce di un grado.</p>
      <div class="actions"><button class="btn ink" onclick="App.closeModal()">Annulla</button><button class="btn primary" onclick="Sheet.doLongRest()">Riposa fino all’alba</button></div>`);
  },
  doLongRest() {
    this.mutate(c => {
      c.hp.cur = c.hp.max; c.hp.temp = 0; c.death = { s: 0, f: 0 };
      c.hdUsed = Math.max(0, c.hdUsed - Math.max(1, Math.floor(c.level / 2)));
      c.slotsUsed = [0, 0, 0, 0, 0, 0, 0, 0, 0]; c.res = {};
      if (c.exhaustion) c.exhaustion--;
    });
    App.closeModal(); App.toast('Un nuovo giorno sorge sulla compagnia');
  },

  /* ---- TAB: Combattimento ---- */
  t_combattimento(c) {
    const atks = R.attacks(c);
    const rows = atks.map((a, i) => `<tr style="${a.equipped ? '' : 'opacity:.55'}">
      <td><div class="nm">${esc(a.name)}</div><div class="props">${esc(a.props || '')}${a.prof ? '' : ' · <span style="color:var(--blood)">non competente</span>'}</div></td>
      <td><button class="roll-chip" onclick="Dice.roll('${esc(a.name).replace(/'/g, '’')} — attacco','1d20${a.hit >= 0 ? '+' : ''}${a.hit}',true)">${D20().replace('<svg', '<svg width="16" height="16"')} ${sgn(a.hit)}</button></td>
      <td><button class="roll-chip dmg" onclick="Dice.roll('${esc(a.name).replace(/'/g, '’')} — danni','${a.dice}${a.dm ? (a.dm > 0 ? '+' : '') + a.dm : ''}')">${a.dice}${a.dm ? ' ' + sgn(a.dm) : ''}</button> <span class="small muted">${a.type}</span>
        ${a.ver ? `<button class="roll-chip dmg" style="margin-left:6px" title="A due mani" onclick="Dice.roll('${esc(a.name).replace(/'/g, '’')} — due mani','${a.ver}${a.dm ? (a.dm > 0 ? '+' : '') + a.dm : ''}')">2M ${a.ver}</button>` : ''}</td>
      <td>${a.custom ? `<button class="iconbtn" onclick="Sheet.mutate(c=>c.customAttacks=c.customAttacks.filter(x=>x.name!=='${esc(a.name).replace(/'/g, "\\'")}'))">✕</button>` : ''}</td></tr>`).join('');
    const extras = [];
    if (c.cls === 'ladro') extras.push(`<button class="roll-chip dmg" onclick="Dice.roll('Attacco furtivo','${R.sneak(c)}d6')">Attacco furtivo ${R.sneak(c)}d6</button>`);
    if (c.cls === 'barbaro') extras.push(`<span class="pill">Danni d’ira +${R.rageDmg(c)}</span>`);
    if (c.cls === 'monaco') extras.push(`<span class="pill">Arti marziali d${R.martialDie(c)}</span>`);
    if (c.race === 'dragonide') { const a = byId(DRAGON_ANCESTRY, c.ancestry); const n = c.level >= 16 ? 5 : c.level >= 11 ? 4 : c.level >= 6 ? 3 : 2; extras.push(`<button class="roll-chip dmg" onclick="Dice.roll('Soffio (${a?.dmg})','${n}d6')">Soffio ${n}d6 ${a?.dmg || ''} · CD ${8 + R.mod(c, 'cos') + R.prof(c)}</button>`); }
    if (c.cls === 'paladino' && c.level >= 2) extras.push(`<button class="roll-chip dmg" onclick="Dice.roll('Punizione divina','2d8')">Punizione divina 2d8</button>`);
    if (c.cls === 'guerriero') extras.push(`<button class="roll-chip" onclick="Dice.roll('Recuperare energie','1d10+${c.level}')">Recuperare energie 1d10+${c.level}</button>`);

    const res = R.resources(c);
    const resHtml = res.map(r => {
      const used = c.res[r.id] || 0, left = r.max - used;
      if (r.max > 12) return `<div class="res-card"><div class="t">${esc(r.name)}</div><div class="r">Si ricarica con riposo ${r.reset}</div><div class="counter"><button class="btn round ink" onclick="Sheet.res('${r.id}',1)">−</button><span class="v">${r.max >= 99 ? '∞' : left}</span><button class="btn round ink" onclick="Sheet.res('${r.id}',-1)">+</button><span class="muted small">/ ${r.max >= 99 ? '∞' : r.max}</span></div></div>`;
      return `<div class="res-card"><div class="t">${esc(r.name)}${r.custom ? ` <button class="iconbtn" onclick="Sheet.mutate(c=>c.customRes=c.customRes.filter(x=>x.id!=='${r.id}'))">✕</button>` : ''}</div><div class="r">Si ricarica con riposo ${r.reset}</div><div class="tokens">${Array.from({ length: r.max }, (_, i) => `<div class="token ${i >= left ? 'spent' : ''}" onclick="Sheet.resTok('${r.id}',${i})"></div>`).join('')}</div></div>`;
    }).join('');

    return `<div class="two-col" style="grid-template-columns:1.5fr 1fr">
      <div>
        <h3 class="rubric rubric-line" style="font-size:1.3em">Attacchi</h3>
        <table class="atk-table"><thead><tr><th>Arma</th><th>Colpire</th><th>Danni</th><th></th></tr></thead><tbody>${rows}</tbody></table>
        <div class="row" style="margin-top:12px">${extras.join('')}</div>
        <div class="row" style="margin-top:14px"><button class="btn sm ink" onclick="Sheet.addAttack()">+ Attacco personalizzato</button><span class="small muted">Le armi si aggiungono dall’Inventario.</span></div>
        <h3 class="rubric rubric-line" style="font-size:1.3em;margin-top:28px">Risorse</h3>
        <div class="res-grid">${resHtml || '<p class="muted">Nessuna risorsa speciale a questo livello.</p>'}</div>
        <button class="btn sm ink" style="margin-top:12px" onclick="Sheet.addRes()">+ Risorsa personalizzata</button>
      </div>
      <div>
        <h3 class="rubric rubric-line" style="font-size:1.3em">Condizioni</h3>
        <div class="cond-grid">${CONDITIONS.map(k => `<span class="cond ${c.conditions.includes(k.id) ? 'on' : ''}" title="${esc(k.desc)}" onclick="Sheet.cond('${k.id}')">${k.name}</span>`).join('')}</div>
        ${c.conditions.length ? `<div style="margin-top:12px">${c.conditions.map(id => { const k = byId(CONDITIONS, id); return `<div class="feature"><div class="t">${k.name}</div><div class="d">${k.desc}</div></div>`; }).join('')}</div>` : ''}
        <h3 class="rubric rubric-line" style="font-size:1.3em;margin-top:24px">Indebolimento</h3>
        <div class="tokens">${[1, 2, 3, 4, 5, 6].map(i => `<div class="token ${c.exhaustion >= i ? '' : 'spent'}" style="${c.exhaustion >= i ? 'background:radial-gradient(circle at 35% 30%,#e06a4a,#7b1f16)' : ''}" onclick="Sheet.mutate(c=>c.exhaustion=c.exhaustion===${i}?${i - 1}:${i})"></div>`).join('')}</div>
        <p class="small" style="margin-top:6px"><i>${c.exhaustion ? `Grado ${c.exhaustion}: ${EXHAUSTION.slice(1, c.exhaustion + 1).join('; ')}` : 'Nessun indebolimento'}</i></p>
        <h3 class="rubric rubric-line" style="font-size:1.3em;margin-top:24px">Tiri salvezza</h3>
        ${ABILITIES.map(a => `<div class="prof-row" onclick="Dice.roll('TS ${a.name}','1d20${R.save(c, a.id) >= 0 ? '+' : ''}${R.save(c, a.id)}',true)"><span class="dot ${R.saveProf(c, a.id) ? 'p' : ''}"></span><span class="val">${sgn(R.save(c, a.id))}</span><span>${a.name}</span><span class="ab d20">tira</span></div>`).join('')}
      </div>
    </div>`;
  },
  res(id, delta) { this.mutate(c => { const r = R.resources(c).find(x => x.id === id); c.res[id] = clamp((c.res[id] || 0) + delta, 0, r.max); }); },
  resTok(id, i) { this.mutate(c => { const r = R.resources(c).find(x => x.id === id); const left = r.max - (c.res[id] || 0); c.res[id] = i < left ? r.max - i : r.max - i - 1; }); },
  cond(id) { this.mutate(c => { c.conditions = c.conditions.includes(id) ? c.conditions.filter(x => x !== id) : [...c.conditions, id]; }); },
  addAttack() {
    App.modal(`<h3>Nuovo attacco</h3><div class="two-col" style="gap:14px">
      <div class="field"><label>Nome</label><input type="text" id="na-n" placeholder="es. Morso del lupo"></div>
      <div class="field"><label>Bonus per colpire</label><input type="number" id="na-h" value="${R.prof(App.hero()) + R.mod(App.hero(), 'for')}"></div>
      <div class="field"><label>Dadi di danno</label><input type="text" id="na-d" value="1d6"></div>
      <div class="field"><label>Bonus ai danni</label><input type="number" id="na-m" value="0"></div>
      <div class="field"><label>Tipo di danno</label><input type="text" id="na-t" value="tagliente"></div>
      <div class="field"><label>Note</label><input type="text" id="na-p" placeholder="portata, gittata…"></div></div>
      <div class="actions"><button class="btn ink" onclick="App.closeModal()">Annulla</button><button class="btn primary" onclick="Sheet.saveAttack()">Aggiungi</button></div>`);
  },
  saveAttack() {
    const a = { name: $('#na-n').value || 'Attacco', hit: parseInt($('#na-h').value) || 0, dice: $('#na-d').value || '1d4', dm: parseInt($('#na-m').value) || 0, type: $('#na-t').value, props: $('#na-p').value, equipped: true, prof: true };
    this.mutate(c => { c.customAttacks = [...(c.customAttacks || []), a]; }); App.closeModal();
  },
  addRes() {
    App.modal(`<h3>Nuova risorsa</h3><p>Per qualsiasi cosa da contare: cariche di una bacchetta, frecce speciali, usi di un talento…</p><div class="two-col" style="gap:14px">
      <div class="field"><label>Nome</label><input type="text" id="nr-n" placeholder="es. Bacchetta dei dardi"></div>
      <div class="field"><label>Massimo</label><input type="number" id="nr-m" value="3"></div>
      <div class="field"><label>Si ricarica con</label><select id="nr-r"><option value="breve">Riposo breve</option><option value="lungo" selected>Riposo lungo</option><option value="mai">Mai (manuale)</option></select></div></div>
      <div class="actions"><button class="btn ink" onclick="App.closeModal()">Annulla</button><button class="btn primary" onclick="Sheet.mutate(c=>c.customRes=[...(c.customRes||[]),{id:'c'+Date.now(),name:$('#nr-n').value||'Risorsa',max:clamp(parseInt($('#nr-m').value)||1,1,999),reset:$('#nr-r').value}]);App.closeModal()">Aggiungi</button></div>`);
  },

  /* ---- TAB: Caratteristiche ---- */
  t_caratteristiche(c) {
    const abil = ABILITIES.map(a => `<div class="ab-box" title="Clic per una prova di ${a.name}" onclick="Dice.roll('Prova di ${a.name}','1d20${R.mod(c, a.id) >= 0 ? '+' : ''}${R.mod(c, a.id)}',true)"><div class="k">${a.name.toUpperCase()}</div><div class="m">${sgn(R.mod(c, a.id))}</div><div class="s">${R.score(c, a.id)}</div></div>`).join('');
    const skills = SKILLS.map(sk => { const v = R.skill(c, sk.id), lv = R.skillLevel(c, sk.id); return `<div class="prof-row" onclick="Dice.roll('${sk.name}','1d20${v >= 0 ? '+' : ''}${v}',true)"><span class="dot ${lv === 2 ? 'e' : lv ? 'p' : ''}"></span><span class="val">${sgn(v)}</span><span>${sk.name}</span><span class="ab">${abShort(sk.ab)}</span><span class="d20 small">tira</span></div>`; }).join('');
    const cl = R.cls(c);
    return `<div class="stats-layout">
      <div class="ab-col">${abil}</div>
      <div class="list-box"><h3 class="rubric rubric-line" style="font-size:1.2em">Abilità</h3>${skills}
        <div class="passive"><span>Percezione passiva</span><b>${R.passive(c)}</b></div>
        <div class="passive" style="margin-top:6px"><span>Intuizione passiva</span><b>${R.passive(c, 'intuizione')}</b></div>
        <div class="passive" style="margin-top:6px"><span>Indagare passivo</span><b>${R.passive(c, 'indagare')}</b></div>
        <p class="small muted" style="margin-top:10px">◆ competente · <span style="color:var(--gold-dark)">◆</span> maestria — clic su un’abilità per tirare il d20.</p>
        <button class="btn sm ink" onclick="Sheet.editProfs()">Modifica competenze</button>
      </div>
      <div>
        <h3 class="rubric rubric-line" style="font-size:1.2em">Competenze &amp; linguaggi</h3>
        <div class="feature"><div class="t">Armature</div><div class="d">${[...cl.armor.map(a => a === 'scudi' ? 'scudi' : a), ...(R.sub(c)?.armor || [])].join(', ') || 'nessuna'}</div></div>
        <div class="feature"><div class="t">Armi</div><div class="d">${cl.weaponsProf}${R.race(c).weapons ? '; ' + R.race(c).weapons.join(', ') : ''}${R.sub(c)?.weapons ? '; ' + R.sub(c).weapons.join(', ') : ''}</div></div>
        ${cl.tools || R.bg(c).tools ? `<div class="feature"><div class="t">Strumenti</div><div class="d">${[cl.tools, R.bg(c).tools].filter(Boolean).join('; ')}</div></div>` : ''}
        <div class="feature"><div class="t">Linguaggi</div><div class="d">${c.languages.join(', ')}</div></div>
        <h3 class="rubric rubric-line" style="font-size:1.2em;margin-top:20px">Modificatori manuali</h3>
        <div class="three-col" style="gap:10px">
          <div class="field"><label>CA extra</label><input type="number" value="${c.acBonus || 0}" onchange="Sheet.mutate(c=>c.acBonus=parseInt(this.value)||0)"></div>
          <div class="field"><label>Velocità extra</label><input type="number" step="1.5" value="${c.speedBonus || 0}" onchange="Sheet.mutate(c=>c.speedBonus=parseFloat(this.value)||0)"></div>
          <div class="field"><label>Iniziativa extra</label><input type="number" value="${c.initBonus || 0}" onchange="Sheet.mutate(c=>c.initBonus=parseInt(this.value)||0)"></div>
        </div>
        <button class="btn sm ink" style="margin-top:14px" onclick="Sheet.editScores()">Correggi punteggi</button>
      </div>
    </div>`;
  },
  editProfs() {
    const c = App.hero();
    App.modal(`<h3>Competenze nelle abilità</h3><p class="small">Un clic: competente. Due clic: maestria. Tre: nessuna.</p>
      <div class="skill-grid" style="grid-template-columns:1fr 1fr">${SKILLS.map(s => { const lv = R.skillLevel(c, s.id); return `<div class="skill-opt ${lv ? 'on' : ''}" onclick="Sheet.cycleProf('${s.id}')"><span class="gem" style="${lv === 2 ? 'background:var(--gold)' : ''}"></span>${s.name}<span class="ab">${lv === 2 ? 'maestria' : ''}</span></div>`; }).join('')}</div>
      <div class="field" style="margin-top:14px"><label>Linguaggi (separati da virgola)</label><input type="text" id="langs" value="${esc(c.languages.join(', '))}"></div>
      <div class="actions"><button class="btn primary" onclick="Sheet.mutate(c=>c.languages=$('#langs').value.split(',').map(s=>s.trim()).filter(Boolean));App.closeModal()">Fatto</button></div>`);
  },
  cycleProf(id) {
    const c = App.hero(), lv = R.skillLevel(c, id);
    if (lv === 0) c.skills.push(id); else if (lv === 1) c.expertise.push(id); else { c.skills = c.skills.filter(x => x !== id); c.expertise = c.expertise.filter(x => x !== id); }
    App.save(); this.editProfs();
  },
  editScores() {
    const c = App.hero();
    App.modal(`<h3>Punteggi di caratteristica</h3><p class="small">Valori totali (base + stirpe + aumenti). Utile per oggetti magici o correzioni del master.</p>
      <div class="three-col" style="gap:12px">${ABILITIES.map(a => `<div class="field"><label>${a.name}</label><input type="number" id="sc-${a.id}" value="${R.score(c, a.id)}"></div>`).join('')}</div>
      <div class="actions"><button class="btn ink" onclick="App.closeModal()">Annulla</button><button class="btn primary" onclick="Sheet.saveScores()">Salva</button></div>`);
  },
  saveScores() {
    this.mutate(c => ABILITIES.forEach(a => { const v = parseInt($('#sc-' + a.id).value); if (v) c.levelAsi[a.id] = v - (c.base[a.id] + (c.raceBonus[a.id] || 0)); }));
    App.closeModal();
  },

  /* ---- TAB: Incantesimi ---- */
  t_magia(c) {
    const cl = R.cls(c), ab = R.spellAb(c) || 'int';
    const slots = R.slots(c) || [];
    const slotRows = slots.map((n, i) => `<div class="slot-row"><span class="lv">${i + 1}°</span>${Array.from({ length: n }, (_, j) => `<span class="slot ${j < (c.slotsUsed[i] || 0) ? 'used' : ''}" onclick="Sheet.slot(${i},${j})"></span>`).join('')}<span class="grow"></span><span class="small muted">${n - (c.slotsUsed[i] || 0)} / ${n}</span></div>`).join('');
    let pact = '';
    if (cl.caster === 'pact') { const p = PACT(c.level), used = c.res.patto || 0; pact = `<div class="slot-row"><span class="lv">${p.level}°</span>${Array.from({ length: p.count }, (_, j) => `<span class="slot ${j < used ? 'used' : ''}" style="background:radial-gradient(circle at 35% 30%,#e3b7ff,#7a3da8 55%,#3a1858)" onclick="Sheet.resTok('patto',${p.count - 1 - j})"></span>`).join('')}<span class="grow"></span><span class="small muted">Slot del patto · riposo breve</span></div>`; }
    const maxP = R.maxPrepared(c), prepCount = c.spells.filter(s => s.l > 0 && s.prepared).length;
    const byLv = {}; c.spells.forEach((s, i) => (byLv[s.l] = byLv[s.l] || []).push({ ...s, i }));
    const list = Object.keys(byLv).sort((a, b) => a - b).map(l => `<h4 class="rubric rubric-line" style="margin-top:16px">${l == 0 ? 'Trucchetti' : l + '° livello'}</h4>` + byLv[l].map(s => {
      const info = SPELLS.find(x => x.n === s.n);
      return `<div class="spell-line"><div class="lvbadge ${s.l == 0 ? 'c' : ''}">${s.l == 0 ? '✦' : s.l}</div><div class="grow"><div class="n">${esc(s.n)} ${info ? `<span class="small muted" style="font-family:var(--f-body);font-weight:400">· ${info.s}</span>` : ''}${s.race ? ' <span class="pill gold" style="font-size:.6em">stirpe</span>' : ''}</div><div class="d">${esc(info?.d || s.d || '')}</div></div>
        ${s.l > 0 && cl.spellMode === 'prepared' ? `<button class="prep ${s.prepared ? 'on' : ''}" onclick="Sheet.prep(${s.i})">${s.prepared ? 'Preparato' : 'Prepara'}</button>` : ''}
        ${s.l > 0 ? `<button class="btn xs" onclick="Sheet.cast(${s.i})">Lancia</button>` : ''}
        <button class="iconbtn" onclick="Sheet.mutate(c=>c.spells.splice(${s.i},1))" title="Rimuovi">✕</button></div>`;
    }).join('')).join('');
    const maxLv = cl.caster === 'pact' ? PACT(c.level).level : slots.length;
    const avail = SPELLS.filter(x => (x.c.includes(c.cls) || (!cl.caster && x.c.includes('mago'))) && x.l <= Math.max(maxLv, 0) && !c.spells.some(s => s.n === x.n));
    return `<div class="spell-stats">
        <div class="box"><div class="k">CARATTERISTICA</div><div class="v" style="font-size:1.2em">${abName(ab)}</div></div>
        <div class="box"><div class="k">CD TIRO SALVEZZA</div><div class="v">${R.spellDC(c)}</div></div>
        <div class="box" style="cursor:pointer" onclick="Dice.roll('Attacco con incantesimo','1d20+${R.spellAtk(c)}',true)"><div class="k">BONUS ATTACCO</div><div class="v">${sgn(R.spellAtk(c))}</div></div>
        ${maxP ? `<div class="box"><div class="k">PREPARATI</div><div class="v" style="color:${prepCount > maxP ? 'var(--blood)' : 'inherit'}">${prepCount} / ${maxP}</div></div>` : ''}
      </div>
      <div class="two-col" style="grid-template-columns:1fr 1.6fr">
        <div><h3 class="rubric rubric-line" style="font-size:1.2em">Slot incantesimo</h3>${slotRows}${pact}${!slotRows && !pact ? '<p class="muted">Nessuno slot a questo livello.</p>' : ''}
          <p class="small muted" style="margin-top:8px">Clic su un cristallo per consumarlo o ripristinarlo. Il riposo lungo li ricarica tutti.</p>
          <h3 class="rubric rubric-line" style="font-size:1.2em;margin-top:22px">Impara un incantesimo</h3>
          <div class="add-row"><select id="sp-add"><option value="">— dalla lista ${cl.caster ? 'del ' + cl.name.toLowerCase() : ''} —</option>${avail.map(x => `<option>${x.n}</option>`).join('')}</select><button class="btn sm" onclick="Sheet.learn()">Aggiungi</button></div>
          <div class="add-row"><input type="text" id="sp-cust" class="inkinput" placeholder="Altro incantesimo (dal Manuale)"><input type="number" id="sp-lv" class="inkinput" value="1" min="0" max="9" style="max-width:70px;min-width:60px"><button class="btn sm ink" onclick="Sheet.learnCustom()">+</button></div>
        </div>
        <div><h3 class="rubric rubric-line" style="font-size:1.2em">Grimorio</h3>${list || '<p class="muted">Nessun incantesimo conosciuto.</p>'}</div>
      </div>`;
  },
  slot(i, j) { this.mutate(c => { const u = c.slotsUsed[i] || 0; c.slotsUsed[i] = j < u ? j : j + 1; }); },
  prep(i) { this.mutate(c => c.spells[i].prepared = !c.spells[i].prepared); },
  learn() { const n = $('#sp-add').value; if (!n) return; const x = SPELLS.find(s => s.n === n); this.mutate(c => c.spells.push({ n, l: x.l, prepared: true })); },
  learnCustom() { const n = $('#sp-cust').value.trim(); if (!n) return; this.mutate(c => c.spells.push({ n, l: clamp(parseInt($('#sp-lv').value) || 0, 0, 9), prepared: true })); },
  cast(i) {
    const c = App.hero(), s = c.spells[i], cl = R.cls(c);
    if (cl.caster === 'pact') {
      const p = PACT(c.level); if ((c.res.patto || 0) >= p.count) { App.toast('Nessuno slot del patto rimasto'); return; }
      c.res.patto = (c.res.patto || 0) + 1; App.commit(); App.toast(`${s.n} lanciato con uno slot di ${p.level}° livello`); return;
    }
    const slots = R.slots(c);
    const opts = slots.map((n, k) => ({ lv: k + 1, left: n - (c.slotsUsed[k] || 0) })).filter(o => o.lv >= s.l && o.left > 0);
    if (!opts.length) { App.toast('Nessuno slot disponibile!'); return; }
    App.modal(`<h3>Lancia ${esc(s.n)}</h3><p>Con quale slot?</p><div class="row">${opts.map(o => `<button class="btn ${o.lv === s.l ? 'primary' : 'ink'}" onclick="Sheet.spend(${o.lv - 1},'${esc(s.n).replace(/'/g, "\\'")}')">${o.lv}° livello <span class="small">(${o.left})</span></button>`).join('')}</div><div class="actions"><button class="btn ink" onclick="App.closeModal()">Annulla</button></div>`);
  },
  spend(k, n) { this.mutate(c => c.slotsUsed[k] = (c.slotsUsed[k] || 0) + 1); App.closeModal(); App.toast(`✦ ${n} (slot di ${k + 1}° livello)`); },

  /* ---- TAB: Inventario ---- */
  t_inventario(c) {
    const load = R.load(c), cap = R.carry(c), pct = clamp(load / cap * 100, 0, 100);
    const ico = i => i.kind === 'weapon' ? '⚔' : i.kind === 'armor' ? '⛨' : /pozion/i.test(i.name) ? '⚗' : /pergamen|libro|mappa|lettera/i.test(i.name) ? '📜' : /anello|amulet|gemma/i.test(i.name) ? '◈' : '❖';
    const items = c.inventory.map(i => {
      const w = findWeapon(i.name), a = findArmor(i.name);
      const sub = w ? `${w.dmg} ${w.t}${w.p.length ? ' · ' + w.p.map(p => PROP_NAMES[p]).join(', ') : ''}` : a ? (a.cat === 'scudo' ? '+2 CA' : `CA ${a.ac}${a.dex === 99 ? ' + Des' : a.dex ? ' + Des (max 2)' : ''}${a.str ? ' · For ' + a.str : ''}${a.stealth ? ' · svantaggio Furtività' : ''}`) : '';
      return `<div class="inv-item ${i.equipped ? 'eq' : ''}">
        <div class="ico" title="${i.kind !== 'item' ? (i.equipped ? 'Equipaggiato — clic per riporre' : 'Clic per equipaggiare') : ''}" style="cursor:${i.kind !== 'item' ? 'pointer' : 'default'}" onclick="Sheet.equip('${i.id}')">${ico(i)}</div>
        <div class="nm">${esc(i.name)}${i.magic ? ` <span class="pill gold" style="font-size:.6em">+${i.magic}</span>` : ''}<small>${esc(sub)}${i.notes ? ' · ' + esc(i.notes) : ''}${i.w ? ` · ${fmtKg(i.w)} kg` : ''}</small></div>
        <div class="qty"><button class="iconbtn" onclick="Sheet.qty('${i.id}',-1)">−</button><b>${i.qty}</b><button class="iconbtn" onclick="Sheet.qty('${i.id}',1)">+</button></div>
        <button class="iconbtn" title="Modifica" onclick="Sheet.editItem('${i.id}')">✎</button>
        <button class="iconbtn" title="Rimuovi" onclick="Sheet.mutate(c=>c.inventory=c.inventory.filter(x=>x.id!=='${i.id}'))">✕</button></div>`;
    }).join('');
    const coins = [['mp', 'Platino'], ['mo', 'Oro'], ['me', 'Electrum'], ['ma', 'Argento'], ['mr', 'Rame']].map(([k, n]) => `<div class="coin-row"><span class="coin ${k}">${k.toUpperCase()}</span><span>${n}</span><input type="number" value="${c.coins[k]}" onchange="Sheet.mutate(c=>c.coins.${k}=Math.max(0,parseInt(this.value)||0))"></div>`).join('');
    const totalGold = c.coins.mp * 10 + c.coins.mo + c.coins.me * .5 + c.coins.ma * .1 + c.coins.mr * .01;
    return `<div class="inv-layout">
      <div>
        <h3 class="rubric rubric-line" style="font-size:1.2em">Zaino &amp; equipaggiamento</h3>
        <div class="add-row">
          <input class="inkinput" type="text" id="it-n" list="it-list" placeholder="Aggiungi oggetto, arma o armatura…" onkeydown="if(event.key==='Enter')Sheet.addItem()">
          <datalist id="it-list">${[...WEAPONS.map(w => w.n), ...ARMORS.map(a => a.n), ...COMMON_ITEMS].map(n => `<option value="${esc(n)}">`).join('')}</datalist>
          <input class="inkinput" type="number" id="it-q" value="1" min="1" style="max-width:70px;min-width:60px">
          <button class="btn sm" onclick="Sheet.addItem()">Aggiungi</button>
        </div>
        ${items || '<p class="muted">Lo zaino è vuoto.</p>'}
        <p class="small muted" style="margin-top:10px">Clic sull’icona di armi e armature per equipaggiarle: CA e attacchi si aggiornano da soli.</p>
      </div>
      <div>
        <h3 class="rubric rubric-line" style="font-size:1.2em">Borsa</h3>
        <div class="coins">${coins}</div>
        <p class="small" style="text-align:right;margin-top:6px">Valore totale ≈ <b>${(Math.round(totalGold * 100) / 100).toLocaleString('it-IT')}</b> mo</p>
        <div class="row" style="gap:6px"><input class="inkinput" type="number" id="coin-d" placeholder="± mo" style="width:90px"><button class="btn xs" onclick="Sheet.mutate(c=>c.coins.mo=Math.max(0,c.coins.mo+(parseInt($('#coin-d').value)||0)))">Applica oro</button></div>
        <div class="weight-bar"><div class="row" style="justify-content:space-between"><span class="rubric small">Carico</span><span class="small">${fmtKg(load)} / ${fmtKg(cap)} kg</span></div>
          <div class="track"><div class="fill" style="width:${pct}%;background-position:${pct}% 0"></div></div></div>
        <h3 class="rubric rubric-line" style="font-size:1.2em;margin-top:22px">Tesori</h3>
        <textarea style="width:100%" placeholder="Gemme, opere d’arte, oggetti di valore…" onchange="Sheet.mutate(c=>c.treasure=this.value,false)">${esc(c.treasure || '')}</textarea>
      </div>
    </div>`;
  },
  equip(id) {
    this.mutate(c => {
      const i = c.inventory.find(x => x.id === id); if (i.kind === 'item') return;
      const a = findArmor(i.name);
      if (!i.equipped && a) c.inventory.forEach(x => { if (x.kind === 'armor' && x.equipped && (findArmor(x.name).cat === 'scudo') === (a.cat === 'scudo')) x.equipped = false; });
      i.equipped = !i.equipped;
      if (a && i.equipped && a.str && R.score(c, 'for') < a.str) App.toast(`Forza ${a.str} richiesta: velocità −3 m`);
    });
  },
  qty(id, dlt) { this.mutate(c => { const i = c.inventory.find(x => x.id === id); i.qty = Math.max(0, i.qty + dlt); if (!i.qty) c.inventory = c.inventory.filter(x => x !== i); }); },
  addItem() {
    const n = $('#it-n').value.trim(); if (!n) return; const q = Math.max(1, parseInt($('#it-q').value) || 1);
    const w = findWeapon(n), a = findArmor(n);
    this.mutate(c => { const ex = c.inventory.find(i => i.name.toLowerCase() === n.toLowerCase()); if (ex) ex.qty += q; else c.inventory.push({ id: uid(), name: w?.n || a?.n || n, qty: q, kind: w ? 'weapon' : a ? 'armor' : 'item', w: w ? w.w : a ? a.w : itemWeight(n), equipped: false, notes: '' }); });
    App.toast(`${n} aggiunto allo zaino`);
  },
  editItem(id) {
    const i = App.hero().inventory.find(x => x.id === id);
    App.modal(`<h3>${esc(i.name)}</h3><div class="two-col" style="gap:14px">
      <div class="field"><label>Nome</label><input type="text" id="ei-n" value="${esc(i.name)}"></div>
      <div class="field"><label>Peso (kg, cad.)</label><input type="number" step="0.1" id="ei-w" value="${i.w}"></div>
      <div class="field"><label>Bonus magico (+1, +2…)</label><input type="number" id="ei-m" value="${i.magic || 0}"></div>
      <div class="field"><label>Note</label><input type="text" id="ei-o" value="${esc(i.notes)}"></div></div>
      <div class="actions"><button class="btn ink" onclick="App.closeModal()">Annulla</button><button class="btn primary" onclick="Sheet.saveItem('${id}')">Salva</button></div>`);
  },
  saveItem(id) { this.mutate(c => { const i = c.inventory.find(x => x.id === id); i.name = $('#ei-n').value; i.w = parseFloat($('#ei-w').value) || 0; i.magic = parseInt($('#ei-m').value) || 0; i.notes = $('#ei-o').value; }); App.closeModal(); },

  /* ---- TAB: Privilegi ---- */
  t_privilegi(c) {
    const r = R.race(c), s = R.sub(c), bg = R.bg(c), cl = R.cls(c);
    const feats = R.features(c).map(f => `<div class="feature"><div class="t">${f.n}<small>${f.l}° livello</small></div>${f.d ? `<div class="d">${f.d}</div>` : ''}</div>`).join('');
    const rt = [...r.traits, ...(s?.traits || [])].map(([n, t]) => `<div class="feature"><div class="t">${n}</div><div class="d">${t}</div></div>`).join('');
    const custom = (c.customFeatures || []).map((f, i) => `<div class="feature"><div class="t">${esc(f.n)} <button class="iconbtn" onclick="Sheet.mutate(c=>c.customFeatures.splice(${i},1))">✕</button></div><div class="d">${esc(f.d)}</div></div>`).join('');
    return `<div class="two-col">
      <div><h3 class="rubric rubric-line" style="font-size:1.2em">Privilegi di classe — ${cl.name}</h3>
        ${c.subclass ? `<div class="feature"><div class="t">${cl.subclassLabel}: ${esc(c.subclass)}</div><div class="d">Consulta il Manuale del Giocatore per i dettagli della sottoclasse.</div></div>` : c.level >= cl.subclassLevel ? `<div class="feature"><div class="t">${cl.subclassLabel}</div><div class="d"><select onchange="Sheet.mutate(c=>c.subclass=this.value)"><option value="">— scegli —</option>${cl.subclasses.map(x => `<option>${x}</option>`).join('')}</select></div></div>` : ''}
        ${c.fightingStyle ? `<div class="feature"><div class="t">Stile: ${c.fightingStyle}</div><div class="d">${FIGHTING_STYLES.find(f => f[0] === c.fightingStyle)?.[1] || ''}</div></div>` : ''}
        ${feats}
      </div>
      <div><h3 class="rubric rubric-line" style="font-size:1.2em">Tratti della stirpe — ${s && s.id !== 'standard' ? s.name : r.name}</h3>${rt}
        ${c.ancestry ? `<div class="feature"><div class="t">Drago ${byId(DRAGON_ANCESTRY, c.ancestry).name}</div><div class="d">Danni da ${byId(DRAGON_ANCESTRY, c.ancestry).dmg}; soffio: ${byId(DRAGON_ANCESTRY, c.ancestry).breath}.</div></div>` : ''}
        <h3 class="rubric rubric-line" style="font-size:1.2em;margin-top:20px">Background — ${bg.name}</h3>
        <div class="feature"><div class="t">${bg.feature[0]}</div><div class="d">${bg.feature[1]}</div></div>
        <h3 class="rubric rubric-line" style="font-size:1.2em;margin-top:20px">Talenti &amp; altro</h3>
        ${(c.feats || []).map(f => `<div class="feature"><div class="t">Talento: ${esc(f)}</div></div>`).join('')}
        ${custom}
        <div class="add-row"><input class="inkinput" id="cf-n" placeholder="Nome (es. dono del patrono)"><input class="inkinput" id="cf-d" placeholder="Descrizione"><button class="btn sm" onclick="Sheet.mutate(c=>(c.customFeatures=c.customFeatures||[]).push({n:$('#cf-n').value||'Privilegio',d:$('#cf-d').value}))">+</button></div>
      </div></div>`;
  },

  /* ---- TAB: Personaggio ---- */
  t_personaggio(c) {
    const f = (k, l) => `<div class="field"><label>${l}</label><textarea onchange="Sheet.mutate(c=>c.traits.${k}=this.value,false)">${esc(c.traits[k])}</textarea></div>`;
    const look = Object.entries({ eta: 'Età', altezza: 'Altezza', peso: 'Peso', occhi: 'Occhi', capelli: 'Capelli', carnagione: 'Carnagione' }).map(([k, l]) => `<div class="field"><label>${l}</label><input type="text" value="${esc(c.look[k])}" onchange="Sheet.mutate(c=>c.look.${k}=this.value,false)"></div>`).join('');
    return `<div class="two-col">
      <div>
        <div class="two-col" style="gap:14px">
          <div class="field"><label>Nome</label><input type="text" value="${esc(c.name)}" onchange="Sheet.mutate(c=>c.name=this.value)"></div>
          <div class="field"><label>Giocatore</label><input type="text" value="${esc(c.player)}" onchange="Sheet.mutate(c=>c.player=this.value)"></div>
          <div class="field"><label>Allineamento</label><select onchange="Sheet.mutate(c=>c.alignment=this.value)">${ALIGNMENTS.map(a => `<option ${c.alignment === a ? 'selected' : ''}>${a}</option>`).join('')}</select></div>
          <div class="field"><label>Punti esperienza</label><input type="number" value="${c.xp}" onchange="Sheet.mutate(c=>c.xp=Math.max(0,parseInt(this.value)||0))"></div>
          ${Cloud.user ? `<div class="field"><label>Compagnia</label><select onchange="Sheet.mutate(c=>c.partyId=this.value||null)"><option value="">— nessuna —</option>${Cloud.parties.map(p => `<option value="${p.id}" ${c.partyId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>` : ''}
        </div>
        <h3 class="rubric rubric-line" style="font-size:1.2em;margin-top:20px">Aspetto</h3>
        <div class="three-col" style="gap:12px">${look}</div>
        <h3 class="rubric rubric-line" style="font-size:1.2em;margin-top:20px">Storia</h3>
        <textarea style="width:100%;min-height:180px" onchange="Sheet.mutate(c=>c.backstory=this.value,false)">${esc(c.backstory)}</textarea>
        <h3 class="rubric rubric-line" style="font-size:1.2em;margin-top:20px">Alleati &amp; organizzazioni</h3>
        <textarea style="width:100%" onchange="Sheet.mutate(c=>c.allies=this.value,false)">${esc(c.allies || '')}</textarea>
      </div>
      <div>
        <h3 class="rubric rubric-line" style="font-size:1.2em">Personalità</h3>
        <div style="display:grid;gap:14px">${f('personality', 'Tratti caratteriali')}${f('ideals', 'Ideali')}${f('bonds', 'Legami')}${f('flaws', 'Difetti')}</div>
        <div class="divider"><span>✦</span></div>
        <div class="row"><button class="btn sm ink" onclick="window.print()">Stampa scheda</button><button class="btn sm primary" onclick="App.deleteHero('${c.id}')">Congeda l’eroe</button></div>
      </div></div>`;
  },

  /* ---- TAB: Diario ---- */
  t_diario(c) {
    const j = (c.journal || []).slice().reverse().map((e, k) => { const idx = c.journal.length - 1 - k; return `<div class="journal-entry"><div class="row"><span class="when">${new Date(e.t).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span><span class="grow"></span><button class="iconbtn" onclick="Sheet.mutate(c=>c.journal.splice(${idx},1))">✕</button></div><div class="txt">${esc(e.txt)}</div></div>`; }).join('');
    return `<div class="two-col" style="grid-template-columns:1.4fr 1fr">
      <div><h3 class="rubric rubric-line" style="font-size:1.2em">Cronaca delle sessioni</h3>
        <textarea id="jr" style="width:100%;min-height:110px" placeholder="Cosa è successo oggi? Chi avete incontrato? Quali indizi avete raccolto?"></textarea>
        <button class="btn sm" style="margin-top:8px" onclick="Sheet.addJournal()">Scrivi nella cronaca</button>
        ${j || '<p class="muted" style="margin-top:14px">Le pagine sono ancora bianche…</p>'}
      </div>
      <div><h3 class="rubric rubric-line" style="font-size:1.2em">Appunti rapidi</h3>
        <textarea style="width:100%;min-height:320px" placeholder="PNG, luoghi, missioni, enigmi…" onchange="Sheet.mutate(c=>c.notes=this.value,false)">${esc(c.notes)}</textarea></div>
    </div>`;
  },
  addJournal() { const t = $('#jr').value.trim(); if (!t) return; this.mutate(c => (c.journal = c.journal || []).push({ t: Date.now(), txt: t })); },

  /* ---- Salire di livello ---- */
  levelUp() {
    const c = App.hero(); if (c.level >= 20) { App.toast('Hai raggiunto l’apice del potere'); return; }
    const nl = c.level + 1, cl = R.cls(c), hd = cl.hd, avg = Math.floor(hd / 2) + 1, con = R.mod(c, 'cos'), extra = R.sub(c)?.hpPerLevel || 0;
    const feats = (cl.features[nl] || []);
    const asi = R.asiLevels(c).includes(nl);
    const sub = nl === cl.subclassLevel && !c.subclass;
    App._lv = { hp: null, asi: {}, mode: 'asi', feat: '', sub: '' };
    const spellNote = cl.caster ? `<div class="feature"><div class="t">Magia</div><div class="d">${cl.spellMode === 'known' ? 'Puoi imparare nuovi incantesimi (e sostituirne uno) dalla scheda Incantesimi.' : 'Puoi preparare più incantesimi; gli slot si aggiornano automaticamente.'}${cl.cantrips && [4, 10].includes(nl) ? ' Impari un nuovo trucchetto.' : ''}</div></div>` : '';
    App.modal(`<div class="levelup-burst"><div class="eyebrow" style="color:var(--gold-dark)">${esc(c.name)} raggiunge il</div><div class="n">${nl}° livello</div></div>
      <h4 class="rubric rubric-line">Punti ferita</h4>
      <div class="row"><button class="btn ink" id="lv-avg" onclick="Sheet.lvHp(${avg})">Media: ${avg} ${sgn(con + extra)}</button><button class="btn gold" onclick="Sheet.lvHp(Math.max(1,${'d(' + hd + ')'}),true)">Tira d${hd}</button><span id="lv-hp" style="font-family:var(--f-num);font-size:1.4em"></span></div>
      <div class="manual-die"><label>✎ Ho tirato io il d${hd}:</label><input type="number" inputmode="numeric" min="1" max="${hd}" id="lv-man" placeholder="1–${hd}"><button class="btn gold sm" onclick="const v = readDie('#lv-man', ${hd}); if (v != null) Sheet.lvHp(v, 'mano')">Usa</button></div>
      ${feats.length ? `<h4 class="rubric rubric-line" style="margin-top:18px">Nuovi privilegi</h4>${feats.map(([n, t]) => `<div class="feature"><div class="t">${n}</div>${t ? `<div class="d">${t}</div>` : ''}</div>`).join('')}` : ''}
      ${spellNote}
      ${sub ? `<h4 class="rubric rubric-line" style="margin-top:18px">${cl.subclassLabel}</h4><select id="lv-sub" style="width:100%">${cl.subclasses.map(x => `<option>${x}</option>`).join('')}</select>` : ''}
      ${asi ? `<h4 class="rubric rubric-line" style="margin-top:18px">Aumento dei punteggi di caratteristica</h4>
        <p class="small">+2 a una caratteristica o +1 a due (massimo 20), oppure un talento.</p>
        <div class="sub-choices" id="lv-asi">${ABILITIES.map(a => `<div class="sub-opt" data-ab="${a.id}" onclick="Sheet.lvAsi('${a.id}')"><div class="t">${a.name}</div><div class="d">${R.score(c, a.id)} <span class="lvadd"></span></div></div>`).join('')}</div>
        <div class="field"><label>…oppure un talento</label><select id="lv-feat" onchange="App._lv.feat=this.value"><option value="">—</option>${FEATS.map(f => `<option>${f}</option>`).join('')}</select></div>` : ''}
      <div class="actions"><button class="btn ink" onclick="App.closeModal()">Annulla</button><button class="btn gold" onclick="Sheet.confirmLevel()">✦ Conferma</button></div>`);
  },
  lvHp(v, rolled) {
    const c = App.hero(), con = R.mod(c, 'cos') + (R.sub(c)?.hpPerLevel || 0);
    App._lv.hp = Math.max(1, v + con);
    $('#lv-hp').textContent = `${rolled ? (rolled === 'mano' ? '✎ ' : '🎲 ') + v + ' → ' : ''}+${App._lv.hp} PF`;
  },
  lvAsi(ab) {
    const L = App._lv, tot = Object.values(L.asi).reduce((a, b) => a + b, 0);
    if (tot >= 2) { L.asi = {}; }
    if ((L.asi[ab] || 0) < 2 && Object.values(L.asi).reduce((a, b) => a + b, 0) < 2) L.asi[ab] = (L.asi[ab] || 0) + 1;
    document.querySelectorAll('#lv-asi .sub-opt').forEach(el => { const v = L.asi[el.dataset.ab] || 0; el.classList.toggle('on', v > 0); el.querySelector('.lvadd').textContent = v ? '+' + v : ''; });
  },
  confirmLevel() {
    const c = App.hero(), L = App._lv, cl = R.cls(c);
    if (L.hp == null) { App.toast('Scegli come aumentare i punti ferita'); return; }
    const asiLv = R.asiLevels(c).includes(c.level + 1);
    if (asiLv && !L.feat && Object.values(L.asi).reduce((a, b) => a + b, 0) < 2) { App.toast('Assegna l’aumento di caratteristica o scegli un talento'); return; }
    const oldCon = R.mod(c, 'cos');
    c.level++; c.hp.max += L.hp; c.hp.cur += L.hp;
    if (asiLv) { if (L.feat) c.feats = [...(c.feats || []), L.feat]; else Object.entries(L.asi).forEach(([ab, v]) => { c.levelAsi[ab] = (c.levelAsi[ab] || 0) + v; if (R.score(c, ab) > 20) c.levelAsi[ab] -= R.score(c, ab) - 20; }); }
    const dCon = R.mod(c, 'cos') - oldCon; if (dCon) { c.hp.max += dCon * c.level; c.hp.cur += dCon * c.level; }
    if ($('#lv-sub')) c.subclass = $('#lv-sub').value;
    if (c.cls === 'guerriero' && c.level === 3 && c.subclass === 'Cavaliere Mistico') App.toast('Ora puoi apprendere incantesimi da mago!');
    App.closeModal(); App.commit();
    App.toast(`✦ ${c.name} è ora di ${c.level}° livello!`);
  },
};

/* =========================================================
   VASSOIO DEI DADI
   ========================================================= */
const Dice = {
  render() {
    const t = App.tray;
    const pool = Object.entries(t.pool).filter(([, n]) => n).map(([k, n]) => `${n}d${k}`).join(' + ');
    return `<button class="dice-fab" onclick="Dice.toggle()" title="Vassoio dei dadi">${D20()}</button>
      ${t.open ? `<div class="dice-tray parchment corners">
        <div class="row" style="justify-content:space-between"><h3 class="rubric" style="font-size:1.2em">Vassoio dei dadi</h3><button class="iconbtn" onclick="Dice.toggle()">✕</button></div>
        <div class="roll-result ${t.last?.anim ? 'rolling' : ''}" id="roll-res">${t.last ? `<div class="label">${esc(t.last.label)}</div><div class="total ${t.last.crit ? 'crit' : ''} ${t.last.fumble ? 'fumble' : ''}">${t.last.total}</div><div class="detail2">${esc(t.last.detail)}</div>${t.last.crit ? '<div class="rubric">Colpo critico!</div>' : t.last.fumble ? '<div class="rubric" style="color:#333">Fallimento critico…</div>' : ''}` : '<div class="label" style="padding-top:30px">Scegli i dadi e lancia</div>'}</div>
        <div class="dice-row">${[4, 6, 8, 10, 12, 20, 100].map(n => `<button class="die-btn" onclick="Dice.add(${n})" oncontextmenu="event.preventDefault();Dice.add(${n},-1)">${DIE_ICON[n]}d${n}${t.pool[n] ? `<span class="cnt">${t.pool[n]}</span>` : ''}</button>`).join('')}<button class="die-btn" onclick="Dice.clear()" style="font-size:.7em">AZZERA</button></div>
        <div class="row" style="gap:8px"><span class="rubric small">Mod.</span><button class="btn round ink" onclick="Dice.mod(-1)">−</button><b style="min-width:30px;text-align:center;font-family:var(--f-head)">${sgn(t.mod)}</b><button class="btn round ink" onclick="Dice.mod(1)">+</button></div>
        <div class="adv-toggle" style="margin-top:10px" title="Si applica ai tiri di d20">${['svantaggio', 'normale', 'vantaggio'].map(a => `<button class="${t.adv === a ? 'on' : ''}" onclick="Dice.adv('${a}')">${a}</button>`).join('')}</div>
        <button class="btn primary" style="width:100%;margin-top:12px" onclick="Dice.rollPool()" ${pool ? '' : 'disabled'}>Lancia ${pool}${pool && t.mod ? ' ' + sgn(t.mod) : ''}</button>
        <div class="roll-log">${t.log.map(l => `<div><span>${esc(l.label)}</span><b>${l.total}</b></div>`).join('')}</div>
      </div>` : ''}`;
  },
  toggle() { App.tray.open = !App.tray.open; if (App.tray.last) App.tray.last.anim = false; App.render(); },
  add(n, dl = 1) { App.tray.pool[n] = Math.max(0, (App.tray.pool[n] || 0) + dl); App.tray.last && (App.tray.last.anim = false); App.render(); },
  clear() { App.tray.pool = {}; App.tray.mod = 0; App.render(); },
  mod(dl) { App.tray.mod += dl; App.render(); },
  adv(a) { App.tray.adv = a; App.render(); },
  rollPool() {
    const t = App.tray, parts = [], rolls = [];
    let total = 0, crit = false, fumble = false;
    Object.entries(t.pool).forEach(([k, n]) => {
      for (let i = 0; i < n; i++) {
        if (k === '20' && t.adv !== 'normale' && n === 1) {
          const a = d(20), b = d(20), v = t.adv === 'vantaggio' ? Math.max(a, b) : Math.min(a, b);
          rolls.push(`d20[${a},${b}]→${v}`); total += v; crit = v === 20; fumble = v === 1;
        } else { const v = d(Number(k)); rolls.push(`d${k}:${v}`); total += v; if (k === '20' && n === 1) { crit = v === 20; fumble = v === 1; } }
      }
      parts.push(`${n}d${k}`);
    });
    total += t.mod;
    this.show(parts.join('+') + (t.mod ? sgn(t.mod) : ''), total, rolls.join(' · ') + (t.mod ? ` ${sgn(t.mod)}` : ''), crit, fumble);
  },
  /* lancio da espressione, es. "1d20+5" */
  roll(label, expr, isD20 = false) {
    const m = String(expr).replace(/\s/g, '').match(/^(\d*)d(\d+)([+-]\d+)?$/) || String(expr).match(/^(\d+)([+-]\d+)?$/);
    let total = 0, detail = '', crit = false, fumble = false;
    const ex = String(expr).replace(/\s/g, '').match(/^(\d*)d(\d+)([+-]\d+)?$/);
    if (ex) {
      const n = Number(ex[1] || 1), f = Number(ex[2]), mod = Number(ex[3] || 0);
      if (isD20 && App.tray.adv !== 'normale') {
        const a = d(20), b = d(20), v = App.tray.adv === 'vantaggio' ? Math.max(a, b) : Math.min(a, b);
        total = v + mod; detail = `${App.tray.adv}: [${a}, ${b}] → ${v} ${mod ? sgn(mod) : ''}`; crit = v === 20; fumble = v === 1;
      } else {
        const rs = Array.from({ length: n }, () => d(f)); total = rs.reduce((a, b) => a + b, 0) + mod;
        detail = `${n}d${f} [${rs.join(', ')}] ${mod ? sgn(mod) : ''}`;
        if (isD20) { crit = rs[0] === 20; fumble = rs[0] === 1; }
      }
    } else if (m) { total = Number(m[1]) + Number(m[2] || 0); detail = 'valore fisso'; }
    App.tray.open = true;
    this.show(label, total, detail, crit, fumble);
  },
  show(label, total, detail, crit, fumble) {
    const t = App.tray;
    t.last = { label, total, detail, crit, fumble, anim: true };
    t.log.unshift({ label, total }); t.log = t.log.slice(0, 30);
    t.open = true;
    App.render();
  },
};

/* avvio */
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if ($('#modal')) App.closeModal(); else if (App.tray.open) Dice.toggle(); } });
history.replaceState({ view: 'home' }, '');
window.addEventListener('popstate', e => App.onPop(e.state));
(async () => {
  const cloudOn = await Cloud.init();
  if (cloudOn) { App.view = 'loading'; App.render(); } // poi decide onAuthStateChange
  else App.render();
})();
