/* =========================================================
   CRONACHE DEL TAVOLO — illustrazioni protette
   Le immagini dei manuali NON sono pubblicate con l'app: stanno
   nell'archivio privato "arte" su Supabase e si scaricano solo
   dopo l'accesso. Il service worker (sw.js) le serve poi a
   img/<nome> dalla copia "cronache-arte-v1", così il resto
   dell'app le usa come normali file.
   ========================================================= */
'use strict';

const Art = {
  CACHE: 'cronache-arte-v1',
  BUCKET: 'arte',
  FILES: [
    'bg_avventura.jpg', 'bg_battaglia.jpg', 'bg_citta.jpg', 'bg_falo.jpg', 'bg_taverna.jpg',
    'class_barbaro.jpg', 'class_bardo.jpg', 'class_chierico.jpg', 'class_druido.jpg', 'class_guerriero.jpg',
    'class_ladro.jpg', 'class_mago.jpg', 'class_monaco.jpg', 'class_paladino.jpg', 'class_ranger.jpg',
    'class_stregone.jpg', 'class_warlock.jpg', 'extra_cavaliere.jpg', 'extra_druida2.jpg', 'extra_nano2.jpg',
    'race_dragonide.jpg', 'race_elfo.jpg', 'race_gnomo.jpg', 'race_halfling.jpg', 'race_mezzelfo.jpg',
    'race_mezzorco.jpg', 'race_nano.jpg', 'race_tiefling.jpg', 'race_umano.jpg',
  ],
  busy: null,

  supported() { return 'caches' in window && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost'); },
  url(f) { return new URL('img/' + f, location.href).href; },

  /* dopo l'accesso: scarica quello che manca (una volta sola per dispositivo) */
  ensure() {
    if (!this.supported() || !Cloud.user) return Promise.resolve();
    return this.busy ||= (async () => {
      try {
        const cache = await caches.open(this.CACHE);
        const missing = [];
        for (const f of this.FILES) if (!(await cache.match(this.url(f)))) missing.push(f);
        if (!missing.length) return;
        let got = 0;
        await Promise.all(missing.map(async f => {
          const { data, error } = await Cloud.sb.storage.from(this.BUCKET).download(f);
          if (error || !data) return;
          await cache.put(this.url(f), new Response(data, { headers: { 'Content-Type': 'image/jpeg' } }));
          got++;
        }));
        if (!got) return;
        // senza service worker attivo le immagini non passerebbero dalla copia: si ricarica una volta
        if (!navigator.serviceWorker.controller) {
          if (!sessionStorage.getItem('cronache_arte_reload')) { sessionStorage.setItem('cronache_arte_reload', '1'); location.reload(); }
          return;
        }
        App.render();
      } catch (e) { console.warn('Illustrazioni non scaricate', e); }
      finally { this.busy = null; }
    })();
  },

  /* all'uscita dall'account le illustrazioni vengono tolte dal dispositivo */
  async clear() { if ('caches' in window) await caches.delete(this.CACHE); },
};

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => { });
}
