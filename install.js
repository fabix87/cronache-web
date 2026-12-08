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
