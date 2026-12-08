/* =========================================================
   CRONACHE DEL TAVOLO — "Installa l'app"
   Android/Chrome: usa la richiesta di installazione del browser.
   iPhone/iPad: spiega come aggiungere l'icona alla schermata Home.
   Il pulsante sparisce quando l'app è già aperta dall'icona.
   ========================================================= */
'use strict';

const Install = {
  deferred: null,

  standalone() { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; },
  ios() { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); },
  available() { return !this.standalone() && (!!this.deferred || this.ios()); },

  button() { return `<button class="btn ghost sm install-btn" onclick="Install.run()"${this.available() ? '' : ' hidden'}>⬇ Installa l’app</button>`; },
  refresh() { document.querySelectorAll('.install-btn').forEach(b => { b.hidden = !this.available(); }); },

  async run() {
    if (this.deferred) {
      const ev = this.deferred;
      this.deferred = null;
      ev.prompt();
      const { outcome } = await ev.userChoice;
      if (outcome !== 'accepted') this.deferred = null;
      this.refresh();
      return;
    }
    if (this.ios()) {
      App.modal(`<h3>Porta le Cronache nella tua Home</h3>
        <ol class="install-steps">
          <li>Apri questa pagina in <b>Safari</b>.</li>
          <li>Tocca <b>Condividi</b> <span class="ico">⎋</span> nella barra in basso (o in alto su iPad).</li>
          <li>Scegli <b>Aggiungi alla schermata Home</b>, poi <b>Aggiungi</b>.</li>
        </ol>
        <p class="small muted">Dall’icona l’app si apre a tutto schermo e funziona anche senza rete.</p>
        <div class="actions"><button class="btn primary" onclick="App.closeModal()">Ho capito</button></div>`);
    }
  },
};

window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); Install.deferred = e; Install.refresh(); });
window.addEventListener('appinstalled', () => { Install.deferred = null; Install.refresh(); if (typeof App !== 'undefined') App.toast('Cronache installata: la trovi tra le tue app'); });

/* =========================================================
   "Condividi": manda il link dell'app (e, dalla compagnia,
   anche il codice d'invito) agli amici.
   Sul telefono apre il menu di condivisione del sistema
   (WhatsApp, Telegram, Messaggi…); altrove mostra le scelte.
   ========================================================= */
const Share = {
  URL: 'https://fabix87.github.io/cronache-web/',

  button(label = 'Condividi') { return `<button class="btn ghost sm share-btn" onclick="Share.app()">↗ ${label}</button>`; },

  app() {
    this.send('Cronache del Tavolo',
      `⚔️ Ti invito su Cronache del Tavolo, la nostra app per le schede di D&D!\n\n1. Apri il link\n2. Iscriviti con email e password\n3. Tocca «Installa l’app» (su iPhone: Condividi → Aggiungi alla schermata Home)`);
  },
  party(name, code) {
    this.send(`Compagnia «${name}»`,
      `⚔️ Unisciti alla compagnia «${name}» su Cronache del Tavolo!\n\n1. Apri il link e iscriviti\n2. In «Le Compagnie» tocca «Unisciti con un codice»\n3. Codice d’invito: ${code}\n4. Crea il tuo eroe e, nella sua scheda (Personaggio → Compagnia), scegli «${name}»`);
  },

  async send(title, text) {
    if (navigator.share) {
      try { await navigator.share({ title, text, url: this.URL }); return; }
      catch (e) { if (e.name === 'AbortError') return; } // chiuso dall'utente: niente altro
    }
    this.modal(text);
  },
  modal(text) {
    const full = `${text}\n\n${this.URL}`, enc = encodeURIComponent(full);
    App.modal(`<h3>↗ Condividi con gli amici</h3>
      <p class="small muted">Questo è il messaggio che riceveranno:</p>
      <div class="share-preview">${esc(full).replace(/\n/g, '<br>')}</div>
      <div class="share-grid">
        <a class="btn gold" href="https://wa.me/?text=${enc}" target="_blank" rel="noopener">WhatsApp</a>
        <a class="btn gold" href="https://t.me/share/url?url=${encodeURIComponent(this.URL)}&text=${encodeURIComponent(text)}" target="_blank" rel="noopener">Telegram</a>
        <a class="btn gold" href="mailto:?subject=${encodeURIComponent('Cronache del Tavolo')}&body=${enc}">Email</a>
        <button class="btn gold" onclick="Share.copy(${esc(JSON.stringify(full))})">Copia messaggio</button>
      </div>
      <div class="actions"><button class="btn ink" onclick="App.closeModal()">Chiudi</button></div>`);
  },
  async copy(t) {
    try { await navigator.clipboard.writeText(t); App.toast('Messaggio copiato: incollalo nella chat del gruppo'); }
    catch { App.toast('Copia non riuscita: tieni premuto sul testo per copiarlo'); }
  },
};
