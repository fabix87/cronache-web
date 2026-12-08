/* =========================================================
   CRONACHE DEL TAVOLO — account, salvataggio online, compagnie
   ========================================================= */
'use strict';

const LOCAL_MODE_KEY = 'cronache_solo_locale';

const Cloud = {
  sb: null, user: null, enabled: false, status: 'locale',
  parties: [], synced: new Map(), timer: null, partyTimer: null, partyCache: {},

  /* ---------------- avvio ---------------- */
  async init() {
    const cfg = window.CRONACHE_CONFIG || {};
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return false;
    if (!window.supabase) { App.toast('Impossibile raggiungere il servizio cloud: modalità locale'); return false; }
    this.enabled = true;
    this.sb = window.supabase.createClient(cfg.supabaseUrl.trim(), cfg.supabaseAnonKey.trim(), {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: 'cronache_auth', detectSessionInUrl: true },
    });
    this.sb.auth.onAuthStateChange((ev, session) => {
      if (ev === 'PASSWORD_RECOVERY') setTimeout(() => Auth.recoveryModal(), 0);
      const u = session?.user || null;
      if ((u?.id || null) !== (this.user?.id || null) || ev === 'INITIAL_SESSION') {
        this.user = u;
        setTimeout(() => this.onUser(ev), 0); // mai chiamare supabase dentro il callback
      }
    });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.user) this.pull(true); });
    window.addEventListener('online', () => { if (this.user) { this.flush(); this.pull(true); } });
    window.addEventListener('offline', () => { if (this.user) this.setStatus('offline'); });
    return true;
  },

  async onUser(ev) {
    if (this.user) {
      localStorage.removeItem(LOCAL_MODE_KEY);
      App.heroes = Store.load();
      this.synced = new Map();
      if (['auth', 'loading'].includes(App.view)) App.view = 'home';
      App.render();
      Art.ensure();
      await this.pull();
      await this.loadParties();
      this.offerMigration();
      App.render();
    } else {
      this.parties = [];
      App.heroes = Store.load();
      if (localStorage.getItem(LOCAL_MODE_KEY)) { if (['auth', 'loading'].includes(App.view)) App.view = 'home'; }
      else App.view = 'auth';
      App.render();
    }
  },

  /* errore dovuto alla mancanza di rete (non va mostrato come guasto) */
  errMsg(error) { return this.isOffline(error) ? 'Serve la connessione per questa azione' : 'Errore: ' + error.message; },
  isOffline(error) { return !navigator.onLine || /failed to fetch|networkerror|load failed|network request failed/i.test(error?.message || ''); },

  setStatus(s) {
    this.status = s;
    document.querySelectorAll('.cloud-status').forEach(el => { el.className = 'cloud-status ' + s; el.innerHTML = this.statusLabel(); });
  },
  statusLabel() {
    return { locale: '◇ Solo su questo dispositivo', sync: '☁ Salvataggio…', ok: '☁ Salvato online', offline: '⌁ Senza rete — salvo al ritorno', err: '⚠ Non salvato online — riprovo' }[this.status] || '';
  },

  /* ---------------- sincronizzazione eroi ---------------- */
  async pull(quiet) {
    if (!this.user) return;
    await this.removePending();
    const { data, error } = await this.sb.from('heroes').select('id,data,updated_at').eq('owner', this.user.id);
    if (error) {
      if (this.isOffline(error)) { this.setStatus('offline'); return; }
      this.setStatus('err'); if (!quiet) App.toast('Errore nel caricare gli eroi: ' + error.message); return;
    }
    const local = new Map(App.heroes.map(h => [h.id, h]));
    const merged = [];
    const deleting = JSON.parse(localStorage.getItem('cronache_da_cancellare:' + this.user.id) || '[]');
    data.forEach(row => {
      if (deleting.includes(row.id)) return;
      const l = local.get(row.id), r = row.data;
      const pick = l && (l._updated || 0) > (r._updated || 0) ? l : r;
      merged.push(pick);
      this.synced.set(row.id, JSON.stringify(r));
      local.delete(row.id);
    });
    // eroi creati offline e mai caricati (quelli già sincronizzati e assenti online sono stati cancellati altrove)
    local.forEach(h => { if (!h._cloud) merged.push(h); });
    merged.sort((a, b) => (a.created || 0) - (b.created || 0));
    const changed = JSON.stringify(merged) !== JSON.stringify(App.heroes);
    App.heroes = merged; Store.save(App.heroes);
    if (changed && quiet && !document.querySelector('#modal') && !document.activeElement?.matches('input,textarea,select')) App.render();
    this.schedule(0);
  },

  schedule(delay = 900) {
    if (!this.user) { this.setStatus('locale'); return; }
    clearTimeout(this.timer);
    this.setStatus('sync');
    this.timer = setTimeout(() => this.flush(), delay);
  },

  async flush() {
    if (!this.user) return;
    const rows = [];
    App.heroes.forEach(h => {
      const { _updated, ...rest } = h;
      const js = JSON.stringify(rest);
      const prev = this.synced.get(h.id);
      if (prev) { const { _updated: pu, ...prevRest } = JSON.parse(prev); if (JSON.stringify(prevRest) === js) return; }
      h._updated = Date.now(); h._cloud = true;
      rows.push({ id: h.id, owner: this.user.id, party_id: h.partyId || null, data: h, updated_at: new Date().toISOString() });
    });
    if (!rows.length) { this.setStatus(navigator.onLine ? 'ok' : 'offline'); return; }
    Store.save(App.heroes);
    const { error } = await this.sb.from('heroes').upsert(rows);
    if (error) {
      this.setStatus(this.isOffline(error) ? 'offline' : 'err');
      if (/party|policy|row-level/i.test(error.message)) App.toast('Non fai parte di quella compagnia');
      clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 15000);
      return;
    }
    rows.forEach(r => this.synced.set(r.id, JSON.stringify(r.data)));
    this.setStatus('ok');
  },

  async remove(id) {
    if (!this.user) return;
    const { error } = await this.sb.from('heroes').delete().eq('id', id).eq('owner', this.user.id);
    this.synced.delete(id);
    if (!error) return;
    if (!this.isOffline(error)) { App.toast('Errore nel cancellare online: ' + error.message); return; }
    // senza rete: la cancellazione si ripete appena torna la connessione
    const key = 'cronache_da_cancellare:' + this.user.id;
    const pending = JSON.parse(localStorage.getItem(key) || '[]');
    if (!pending.includes(id)) pending.push(id);
    localStorage.setItem(key, JSON.stringify(pending));
  },

  async removePending() {
    const key = 'cronache_da_cancellare:' + this.user.id;
    const pending = JSON.parse(localStorage.getItem(key) || '[]');
    if (!pending.length) return;
    const { error } = await this.sb.from('heroes').delete().in('id', pending).eq('owner', this.user.id);
    if (!error) localStorage.removeItem(key);
  },

  /* eroi creati prima di avere un account */
  offerMigration() {
    let localOnly = [];
    try { localOnly = JSON.parse(localStorage.getItem(STORE_KEY)) || []; } catch { }
    localOnly = localOnly.filter(h => !App.heroes.some(x => x.id === h.id));
    const flag = 'cronache_migrazione_' + this.user.id;
    if (!localOnly.length || localStorage.getItem(flag)) return;
    App.modal(`<h3>Eroi su questo dispositivo</h3>
      <p class="drop-cap">Hai ${localOnly.length} ${localOnly.length === 1 ? 'eroe creato' : 'eroi creati'} prima di accedere: <b>${localOnly.map(h => esc(h.name)).join(', ')}</b>. Vuoi portarli nel tuo account, così li ritrovi su ogni dispositivo?</p>
      <div class="actions"><button class="btn ink" onclick="localStorage.setItem('${flag}','1');App.closeModal()">No, lasciali qui</button>
      <button class="btn gold" onclick="Cloud.migrate('${flag}')">Portali nel mio account</button></div>`);
  },
  migrate(flag) {
    let localOnly = []; try { localOnly = JSON.parse(localStorage.getItem(STORE_KEY)) || []; } catch { }
    localOnly.filter(h => !App.heroes.some(x => x.id === h.id)).forEach(h => { delete h.partyId; delete h._cloud; App.heroes.push(h); });
    localStorage.setItem(flag, '1');
    App.closeModal(); App.commit(); App.toast('Eroi caricati nel tuo account');
  },

  /* ---------------- compagnie ---------------- */
  async loadParties() {
    if (!this.user) return;
    const key = 'cronache_compagnie:' + this.user.id;
    const { data, error } = await this.sb.from('parties').select('id,name,code,owner,created_at').order('created_at');
    if (!error) {
      this.parties = data; localStorage.setItem(key, JSON.stringify(data));
      const ids = new Set(data.map(p => p.id));
      const orphan = App.heroes.filter(h => h.partyId && !ids.has(h.partyId));
      if (orphan.length) { orphan.forEach(h => { h.partyId = null; }); App.save(); }
      return;
    }
    try { this.parties = JSON.parse(localStorage.getItem(key)) || []; } catch { this.parties = []; }
  },
  async createParty(name) {
    const { data, error } = await this.sb.rpc('create_party', { p_name: name });
    if (error) { App.toast(this.errMsg(error)); return null; }
    await this.loadParties(); return data;
  },
  async joinParty(code) {
    const { data, error } = await this.sb.rpc('join_party', { p_code: code });
    if (error) { App.toast(/non valido/i.test(error.message) ? 'Codice non valido' : this.errMsg(error)); return null; }
    await this.loadParties(); return data;
  },
  async leaveParty(id) {
    App.heroes.forEach(h => { if (h.partyId === id) h.partyId = null; });
    await this.flush();
    const { error } = await this.sb.from('party_members').delete().eq('party_id', id).eq('user_id', this.user.id);
    if (error) { App.toast(this.errMsg(error)); return; }
    await this.loadParties();
  },
  async deleteParty(id) {
    const { data, error } = await this.sb.from('parties').delete().eq('id', id).eq('owner', this.user.id).select('id');
    if (error) { App.toast(this.errMsg(error)); return false; }
    if (!data?.length) { App.toast('Solo il fondatore può eliminare la compagnia'); return false; }
    App.heroes.forEach(h => { if (h.partyId === id) h.partyId = null; });
    App.save(); await this.loadParties(); return true;
  },
  async disbandParty(id) {
    const { data, error } = await this.sb.rpc('disband_party', { p_id: id });
    if (error) { App.toast(this.errMsg(error)); return null; }
    App.heroes.forEach(h => { if (h.partyId === id) h.partyId = null; });
    App.save(); await this.loadParties(); return data;
  },
  async partyHeroes(id) {
    const { data, error } = await this.sb.from('heroes').select('id,owner,data,updated_at').eq('party_id', id);
    const key = 'cronache_compagnia:' + id;
    if (error) {
      if (!this.isOffline(error)) App.toast(this.errMsg(error));
      if (this.partyCache[id]) return this.partyCache[id];
      try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; }
    }
    this.partyCache[id] = data;
    try { localStorage.setItem(key, JSON.stringify(data)); } catch { }
    return data;
  },
  partyName(id) { return this.parties.find(p => p.id === id)?.name; },
};

/* =========================================================
   SCHERMATA DI ACCESSO
   ========================================================= */
const Auth = {
  mode: 'login', busy: false, msg: '',
  render() {
    const m = this.mode;
    return `<div class="home auth-screen">
      <section class="home-hero" style="height:100vh;min-height:640px">
        <div class="bgimg" style="background-image:url('img/bg_taverna.jpg')"></div>
        <div class="embers">${Array.from({ length: 22 }, () => `<i style="left:${Math.random() * 100}%;animation-duration:${6 + Math.random() * 8}s;animation-delay:${Math.random() * 8}s;--dx:${(Math.random() * 120 - 60).toFixed(0)}px"></i>`).join('')}</div>
        <div class="auth-wrap">
          <div class="center" style="margin-bottom:22px"><img class="auth-emblem" src="icon-192.png" alt=""><span class="eyebrow">Dungeons &amp; Dragons · 5ª Edizione</span><h1 class="title-deco" style="font-size:clamp(34px,5vw,60px)">Cronache del Tavolo</h1></div>
          <div class="auth-card parchment corners">
            <div class="seal">✦</div>
            <h2 class="rubric center" style="font-size:1.5em">${m === 'login' ? 'Il Registro della Gilda' : m === 'signup' ? 'Iscriviti alla Gilda' : 'Recupera la parola d’ordine'}</h2>
            <p class="center small muted" style="margin:4px 0 18px;font-style:italic">${m === 'login' ? 'Accedi per ritrovare i tuoi eroi e le tue compagnie su ogni dispositivo.' : m === 'signup' ? 'Crea il tuo sigillo personale: email e password.' : 'Ti invieremo un’email con il link per sceglierne una nuova.'}</p>
            <form onsubmit="event.preventDefault();Auth.submit()">
              <div class="field"><label>Email</label><input type="email" id="au-email" autocomplete="email" required></div>
              ${m !== 'reset' ? `<div class="field" style="margin-top:12px"><label>Password</label><input type="password" id="au-pass" autocomplete="${m === 'signup' ? 'new-password' : 'current-password'}" minlength="6" required></div>` : ''}
              ${m === 'signup' ? `<div class="field" style="margin-top:12px"><label>Ripeti la password</label><input type="password" id="au-pass2" autocomplete="new-password" minlength="6" required></div>` : ''}
              ${this.msg ? `<p class="auth-msg">${esc(this.msg)}</p>` : ''}
              <button class="btn primary" style="width:100%;margin-top:18px" ${this.busy ? 'disabled' : ''}>${this.busy ? '…' : m === 'login' ? 'Entra' : m === 'signup' ? 'Crea l’account' : 'Invia il link'}</button>
            </form>
            <div class="auth-links">
              ${m === 'login' ? `<a href="#" onclick="Auth.go('signup');return false">Non hai un account? Iscriviti</a><a href="#" onclick="Auth.go('reset');return false">Password dimenticata?</a>`
                : `<a href="#" onclick="Auth.go('login');return false">← Torna all’accesso</a>`}
            </div>
            <div class="divider"><span>oppure</span></div>
            <button class="btn ghost sm" style="width:100%;color:var(--crimson);box-shadow:inset 0 0 0 1px rgba(123,31,22,.4)" onclick="Auth.local()">Continua senza account (solo su questo dispositivo)</button>
            <div class="center" style="margin-top:12px">${Install.button()}</div>
          </div>
        </div>
      </section>
    </div>`;
  },
  go(m) { this.mode = m; this.msg = ''; App.render(); },
  local() { localStorage.setItem(LOCAL_MODE_KEY, '1'); App.heroes = Store.load(); App.go('home'); },
  err(e) {
    const m = e?.message || String(e);
    if (/invalid login/i.test(m)) return 'Email o password errati.';
    if (/already registered|already exists/i.test(m)) return 'Esiste già un account con questa email.';
    if (/not confirmed/i.test(m)) return 'Devi prima confermare l’email: controlla la posta (anche lo spam).';
    if (/at least 6|password should/i.test(m)) return 'La password deve avere almeno 6 caratteri.';
    if (/rate limit|too many/i.test(m)) return 'Troppi tentativi: riprova tra qualche minuto.';
    if (/fetch|network/i.test(m)) return 'Connessione assente: riprova.';
    return m;
  },
  async submit() {
    const email = $('#au-email').value.trim(), pass = $('#au-pass')?.value, pass2 = $('#au-pass2')?.value;
    if (this.mode === 'signup' && pass !== pass2) { this.msg = 'Le due password non coincidono.'; App.render(); $('#au-email').value = email; return; }
    this.busy = true; this.msg = ''; App.render(); $('#au-email').value = email;
    let res;
    try {
      if (this.mode === 'login') res = await Cloud.sb.auth.signInWithPassword({ email, password: pass });
      else if (this.mode === 'signup') res = await Cloud.sb.auth.signUp({ email, password: pass, options: { emailRedirectTo: location.href.split('#')[0] } });
      else res = await Cloud.sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split('#')[0] });
    } catch (e) { res = { error: e }; }
    this.busy = false;
    if (res.error) this.msg = this.err(res.error);
    else if (this.mode === 'signup' && !res.data.session) this.msg = 'Account creato! Ti abbiamo inviato un’email di conferma: aprila, poi torna qui ad accedere.';
    else if (this.mode === 'reset') this.msg = 'Se l’email è registrata, riceverai a breve il link.';
    else { this.msg = ''; return; } // l'accesso viene gestito da onAuthStateChange
    if (App.view === 'auth') { App.render(); const el = $('#au-email'); if (el) el.value = email; }
  },
  recoveryModal() {
    App.modal(`<h3>Nuova password</h3><p>Scegli la nuova parola d’ordine per il tuo account.</p>
      <div class="field"><label>Nuova password</label><input type="password" id="np" minlength="6" autocomplete="new-password"></div>
      <div class="actions"><button class="btn primary" onclick="Auth.setPassword()">Salva</button></div>`);
  },
  async setPassword() {
    const { error } = await Cloud.sb.auth.updateUser({ password: $('#np').value });
    if (error) { App.toast(this.err(error)); return; }
    App.closeModal(); App.toast('Password aggiornata');
  },
  async logout() {
    await Cloud.flush();
    await Cloud.sb.auth.signOut();
    await Art.clear();
    App.currentId = null; App.toast('Arrivederci, avventuriero');
  },
  account() {
    App.modal(`<h3>Il tuo account</h3>
      <p>Collegato come <b>${esc(Cloud.user.email)}</b>.</p>
      <p class="small muted">I tuoi eroi sono salvati online e su questo dispositivo. Le modifiche fatte senza connessione vengono inviate appena torna la rete.</p>
      <div class="field" style="margin-top:12px"><label>Cambia password</label><input type="password" id="np" minlength="6" autocomplete="new-password" placeholder="nuova password"></div>
      <div class="actions"><button class="btn ink" onclick="App.closeModal()">Chiudi</button><button class="btn sm" onclick="Auth.setPassword()">Salva password</button><button class="btn primary" onclick="App.closeModal();Auth.logout()">Esci</button></div>`);
  },
};

/* =========================================================
   COMPAGNIE
   ========================================================= */
const Party = {
  current: null, heroes: [],
  section() {
    if (!Cloud.enabled) return '';
    if (!Cloud.user) return `<div class="section-title"><h2>Le Compagnie</h2><div class="line"></div></div>
      <div class="parchment plain tip"><p class="drop-cap">Accedi con il tuo account per fondare una compagnia con i tuoi amici: ognuno vedrà gli eroi degli altri, con punti ferita e condizioni aggiornati durante la sessione.</p><button class="btn primary sm" onclick="localStorage.removeItem('${LOCAL_MODE_KEY}');App.go('auth')">Accedi o iscriviti</button></div>`;
    const cards = Cloud.parties.map(p => {
      const mine = App.heroes.filter(h => h.partyId === p.id);
      return `<div class="party-card parchment plain" onclick="Party.open('${p.id}')">
        <div class="banner-flag">⚑</div>
        <h3 class="rubric" style="font-size:1.3em">${esc(p.name)}</h3>
        <div class="small muted">Codice d’invito <b class="code">${esc(p.code)}</b>${p.owner === Cloud.user.id ? ' · fondatore' : ''}</div>
        <div class="small" style="margin-top:8px">${mine.length ? 'I tuoi eroi: ' + mine.map(h => esc(h.name)).join(', ') : '<i>Nessun tuo eroe in questa compagnia</i>'}</div>
      </div>`;
    }).join('');
    return `<div class="section-title"><h2>Le Compagnie</h2><div class="line"></div>
        <button class="btn ghost sm" onclick="Party.joinModal()">Unisciti con un codice</button>
        <button class="btn ghost sm" onclick="Party.createModal()">Fonda una compagnia</button></div>
      <div class="parties">${cards || `<div class="parchment plain tip"><p class="drop-cap">Nessuna compagnia, per ora. Fondane una e condividi il codice d’invito con gli amici, oppure unisciti alla loro con il codice che ti hanno dato.</p></div>`}</div>`;
  },
  createModal() {
    App.modal(`<h3>Fonda una compagnia</h3><p>Dai un nome al gruppo: riceverai un codice da condividere con gli altri giocatori.</p>
      <div class="field"><label>Nome della compagnia</label><input type="text" id="pn" maxlength="80" placeholder="es. I Lupi di Phandalin"></div>
      <div class="actions"><button class="btn ink" onclick="App.closeModal()">Annulla</button><button class="btn gold" onclick="Party.create()">Fonda</button></div>`);
    setTimeout(() => $('#pn')?.focus(), 50);
  },
  async create() {
    const n = $('#pn').value.trim(); if (!n) return;
    const p = await Cloud.createParty(n); if (!p) return;
    App.closeModal(); App.toast(`Compagnia fondata! Codice: ${p.code}`); this.open(p.id);
  },
  joinModal() {
    App.modal(`<h3>Unisciti a una compagnia</h3><p>Inserisci il codice d’invito di 6 caratteri che ti ha dato un compagno di gioco.</p>
      <div class="field"><label>Codice</label><input type="text" id="pc" maxlength="6" style="text-transform:uppercase;letter-spacing:.3em;font-size:1.4em;text-align:center"></div>
      <div class="actions"><button class="btn ink" onclick="App.closeModal()">Annulla</button><button class="btn gold" onclick="Party.join()">Unisciti</button></div>`);
    setTimeout(() => $('#pc')?.focus(), 50);
  },
  async join() {
    const c = $('#pc').value.trim(); if (c.length < 6) return;
    const p = await Cloud.joinParty(c); if (!p) return;
    App.closeModal(); App.toast(`Benvenuto in ${p.name}!`); this.open(p.id);
  },
  async open(id, fromHistory = false) {
    const changed = this.current !== id;
    this.current = id; this.heroes = Cloud.partyCache[id] || [];
    if (changed && App.view === 'party' && !fromHistory) App.view = 'home'; // da una compagnia all'altra: nuova voce in cronologia
    App.go('party', undefined, fromHistory);
    await this.refresh();
    clearInterval(Cloud.partyTimer);
    Cloud.partyTimer = setInterval(() => { if (App.view === 'party' && !document.hidden) this.refresh(true); else if (App.view !== 'party') clearInterval(Cloud.partyTimer); }, 10000);
  },
  async refresh(quiet) {
    await Cloud.flush();
    this.heroes = await Cloud.partyHeroes(this.current);
    if (App.view === 'party' && !(quiet && document.querySelector('#modal'))) App.render();
  },
  render() {
    const p = Cloud.parties.find(x => x.id === this.current);
    if (!p) { App.view = 'home'; return Home.render(); }
    const isOwner = p.owner === Cloud.user.id;
    const cards = this.heroes.map(row => {
      const h = row.data, mine = row.owner === Cloud.user.id;
      const r = R.race(h), s = R.sub(h), cl = R.cls(h); if (!r || !cl) return '';
      const pct = clamp(h.hp.cur / Math.max(1, h.hp.max) * 100, 0, 100), st = pct <= 25 ? 'low' : pct <= 55 ? 'mid' : '';
      return `<div class="pm-card parchment plain ${mine ? 'mine' : ''}" onclick="${mine ? `App.go('sheet','${h.id}')` : `Party.peek('${h.id}')`}">
        <div class="pm-pic" style="background-image:url('${h.portrait || cl.img}')"></div>
        <div class="pm-body">
          ${h.player ? `<div class="eyebrow" style="color:var(--gold-dark)">${esc(h.player)}${mine ? ' · tu' : ''}</div>` : ''}
          <h3 class="rubric" style="font-size:1.25em">${esc(h.name)}</h3>
          <div class="small" style="font-style:italic">${esc(s && s.id !== 'standard' ? s.name : r.name)} · ${cl.name} ${h.level}°</div>
          <div class="hp-bar" style="height:20px;margin-top:10px"><div class="fill ${st}" style="width:${pct}%"></div><div class="txt" style="font-size:.75em">${h.hp.cur} / ${h.hp.max} PF${h.hp.temp ? ' +' + h.hp.temp : ''}</div></div>
          <div class="pm-stats"><span><b>${R.ac(h)}</b>CA</span><span><b>${sgn(R.init(h))}</b>Iniz.</span><span><b>${R.passive(h)}</b>Perc.</span><span><b>${String(R.speed(h)).replace('.', ',')}</b>m</span></div>
          ${h.conditions?.length || h.exhaustion ? `<div class="active-conds">${h.conditions.map(id => `<span class="cond on">${byId(CONDITIONS, id).name}</span>`).join('')}${h.exhaustion ? `<span class="cond on">Indebolimento ${h.exhaustion}</span>` : ''}</div>` : ''}
          ${h.hp.cur <= 0 ? '<div class="rubric small" style="color:var(--blood);margin-top:6px">☠ A terra</div>' : ''}
        </div></div>`;
    }).join('');
    const mineAvail = App.heroes.filter(h => h.partyId !== p.id);
    return `
    <div class="topbar">
      <button class="back-btn" onclick="App.back()" aria-label="Indietro">‹</button>
      <h1 class="title-deco brand" onclick="App.go('home')">Cronache del Tavolo</h1>
      <div class="grow"></div>
      <span class="cloud-status ${Cloud.status}">${Cloud.statusLabel()}</span>
      <div class="tb-actions">
        <button class="btn ghost sm" onclick="Party.refresh()">↻ Aggiorna</button>
        <button class="btn ghost sm wide-only" onclick="App.go('home')">Taverna</button>
      </div>
    </div>
    <div class="sheet-wrap">
      <section class="sheet-banner" style="grid-template-columns:1fr auto">
        <div class="bg" style="background-image:url('img/bg_battaglia.jpg');filter:brightness(.4) saturate(.8)"></div>
        <div>
          <span class="eyebrow">La Compagnia</span>
          <h1 class="title-deco">${esc(p.name)}</h1>
          <div class="meta">${this.heroes.length} ${this.heroes.length === 1 ? 'eroe' : 'eroi'} · si aggiorna da sola ogni 10 secondi</div>
          <div class="row" style="margin-top:14px">
            <span class="tag" style="font-size:.9em">Codice d’invito: <b class="code" style="color:#fff">${esc(p.code)}</b></span>
            <button class="btn sm" onclick="navigator.clipboard?.writeText('${esc(p.code)}');App.toast('Codice copiato')">Copia codice</button>
            <button class="btn gold sm" onclick="Share.party(${esc(JSON.stringify(p.name))}, '${esc(p.code)}')">↗ Invita gli amici</button>
          </div>
        </div>
        <div class="banner-level"><div class="big" style="font-size:2.4em">⚑</div></div>
      </section>

      <div class="section-title"><h2>Gli eroi</h2><div class="line"></div>
        ${mineAvail.length ? `<select class="inkinput" id="addh" style="background:rgba(0,0,0,.4);color:var(--parch);border-bottom-color:var(--gold)"><option value="">— un tuo eroe —</option>${mineAvail.map(h => `<option value="${h.id}">${esc(h.name)}</option>`).join('')}</select><button class="btn sm" onclick="Party.addHero()">Unisci alla compagnia</button>` : ''}
      </div>
      <div class="party-grid">${cards || '<div class="parchment plain tip"><p class="drop-cap">Nessun eroe ancora. Aggiungi uno dei tuoi eroi con il menu qui sopra e chiedi agli amici di fare lo stesso.</p></div>'}</div>

      <div class="divider" style="margin-top:40px"><span>✦ ✦ ✦</span></div>
      <div class="row" style="justify-content:center">
        ${App.heroes.some(h => h.partyId === p.id) ? `<button class="btn ink sm" onclick="Party.removeMine()">Ritira i miei eroi</button>` : ''}
        ${isOwner ? `<button class="btn ink sm" onclick="Party.confirmDisband()">Sciogli la compagnia</button>
          <button class="btn primary sm" onclick="Party.confirmDelete()">✕ Elimina la compagnia</button>` : `<button class="btn primary sm" onclick="Party.confirmLeave()">Lascia la compagnia</button>`}
      </div>
      ${isOwner ? `<p class="center small muted" style="margin-top:10px"><i>Sciogliere</i> allontana tutti i membri e cambia il codice d’invito; <i>eliminare</i> cancella la compagnia per sempre.</p>` : ''}
    </div>`;
  },
  addHero() {
    const id = $('#addh').value; if (!id) return;
    const h = App.heroes.find(x => x.id === id); h.partyId = this.current;
    App.save(); this.refresh();
  },
  removeMine() { App.heroes.forEach(h => { if (h.partyId === this.current) h.partyId = null; }); App.save(); this.refresh(); },
  peek(id) {
    const row = this.heroes.find(r => r.data.id === id); if (!row) return;
    App.modal(`<div class="summary-sheet" style="padding:0">${Sheet.summary(row.data)}</div><div class="actions"><button class="btn ink" onclick="App.closeModal()">Chiudi</button></div>`);
    document.querySelector('#modal .modal').style.width = 'min(1100px, 100%)';
  },
  confirmLeave() {
    App.modal(`<h3>Lasciare la compagnia?</h3><p>I tuoi eroi verranno ritirati e non vedrai più quelli degli altri. Potrai rientrare con il codice.</p>
      <div class="actions"><button class="btn ink" onclick="App.closeModal()">Annulla</button><button class="btn primary" onclick="App.closeModal();Cloud.leaveParty('${this.current}').then(()=>App.go('home'))">Lascia</button></div>`);
  },
  confirmDisband() {
    App.modal(`<h3>Sciogliere la compagnia?</h3><p>Tutti gli altri membri vengono allontanati e tutti gli eroi ritirati (non vengono cancellati). La compagnia resta tua, con un <b>nuovo codice d’invito</b>: il vecchio non funzionerà più.</p>
      <div class="actions"><button class="btn ink" onclick="App.closeModal()">Annulla</button><button class="btn gold" onclick="App.closeModal();Party.disband()">Sciogli</button></div>`);
  },
  async disband() {
    const p = await Cloud.disbandParty(this.current);
    if (p) { App.toast('Compagnia sciolta · nuovo codice ' + p.code); this.refresh(); }
  },
  confirmDelete() {
    const p = Cloud.parties.find(x => x.id === this.current); if (!p) return;
    App.modal(`<h3>Eliminare la compagnia?</h3><p class="drop-cap">La compagnia <b>${esc(p.name)}</b> verrà cancellata <b>per sempre</b>, per tutti i membri, insieme al suo codice d’invito. Gli eroi non vengono cancellati: tornano senza compagnia.</p>
      <div class="field"><label>Per confermare scrivi il nome della compagnia</label><input type="text" id="del-name" autocomplete="off" oninput="document.getElementById('del-ok').disabled = this.value.trim().toLowerCase() !== ${esc(JSON.stringify(p.name.trim().toLowerCase()))}"></div>
      <div class="actions"><button class="btn ink" onclick="App.closeModal()">Annulla</button><button class="btn primary" id="del-ok" disabled onclick="App.closeModal();Cloud.deleteParty('${this.current}').then(ok=>{ if (ok) { App.toast('Compagnia eliminata'); App.go('home'); } })">Elimina per sempre</button></div>`);
  },
};
