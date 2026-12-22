'use strict';
const VERSION = 16;
const $ = s => document.querySelector(s);
const VORSCHAU = self !== top || location.hash === '#demo';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const neueId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const iso = (d = new Date()) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, 0), String(d.getDate()).padStart(2, 0)].join('-');
const plus = (tage, d = new Date()) => iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() + tage));
const tag = s => s ? s.split('-').reverse().join('.') : 'ohne Datum';
const geld = c => (c / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + (E.waehrung === 'CHF' ? 'CHF' : '€');
const summe = l => l.reduce((s, b) => s + (b.betrag || 0), 0);
const anz = n => n === 1 ? '1 Beleg' : n + ' Belege';
const KAT = ['Hotel', 'Bahn, Flug, Taxi', 'Tanken, Parken', 'Essen, Bewirtung', 'Material', 'Sonstiges'];

/* ---------- Speicher: IndexedDB auf dem Gerät ---------- */
let DB, belege = [], reisen = [], versand = [], E = { id: 'e', name: '', kuerzel: '', email: '', versatz: 1, waehrung: 'EUR', titel: 'Spesenabrechnung' };
const STORES = ['belege', 'reisen', 'versand', 'einst', 'zeiten', 'berichte', 'urlaub'];
const oeffne = () => new Promise((ok, no) => {
  const r = indexedDB.open(VORSCHAU ? 'spesen-vorschau' : 'spesen', 3);
  r.onupgradeneeded = () => STORES.forEach(n => r.result.objectStoreNames.contains(n) || r.result.createObjectStore(n, { keyPath: 'id' }));
  r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); }; r.onerror = () => no(r.error);
});
const tx = (namen, f) => new Promise((ok, no) => {
  if (!DB) return ok();
  const t = DB.transaction(namen, 'readwrite'); f(n => t.objectStore(n));
  t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error || Error('Speichern abgebrochen'));
});
const alle = n => new Promise((ok, no) => { const r = DB.transaction(n).objectStore(n).getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const fehlerSpeichern = e => { console.error(e); toast('Speichern fehlgeschlagen. Ist der Speicher voll?', 6000); };
const sichere = (n, o) => tx([n], s => s(n).put(o)).catch(fehlerSpeichern);

/* ---------- Ableitungen ---------- */
const reise = b => reisen.find(r => r.id === b.reiseId);
const vers = b => versand.find(v => v.id === b.versandId);
const status = b => !vers(b) ? 'offen' : b.erstattetAm ? 'erstattet' : 'versendet';
// Erstattungsmonat 'JJJJ-MM'. Es gibt kein "überfällig": Ist der Monat vorbei, zählt der Beleg zum laufenden Monat.
const heuteM = () => iso().slice(0, 7);
const monatPlus = (n, m = heuteM()) => { const [j, k] = m.split('-').map(Number); return iso(new Date(j, k - 1 + n, 1)).slice(0, 7); };
const monatName = (m, kurz) => { const [j, k] = m.split('-').map(Number), d = new Date(j, k - 1, 1); return kurz ? d.toLocaleDateString('de-DE', { month: 'short' }).replace('.', '').slice(0, 3) : d.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }); };
const eMonat = b => b.monat > heuteM() ? b.monat : heuteM();
const vorschlag = () => monatPlus(+E.versatz || 0);
const monatWahl = (id, l, extra = '') => {
  const ms = [...new Set(l.map(eMonat))], opt = [...new Set([...Array(12).keys()].map(n => monatPlus(n)).concat(ms))].sort();
  return `<label>Erstattung erwartet im<select id="${id}" ${extra}>${ms.length > 1 ? '<option value="" selected>Verschiedene Monate</option>' : ''}${opt.map(m => `<option value="${m}" ${ms.length === 1 && ms[0] === m ? 'selected' : ''}>${monatName(m)}</option>`).join('')}</select></label>`;
};
const setzeMonat = (l, m) => { l.forEach(b => b.monat = m); return tx(['belege'], s => l.forEach(b => s('belege').put(b))).catch(fehlerSpeichern); };
// Übernimmt Daten aus der ersten Version (Datum und Erstattung standen dort am Versand).
function migriere() {
  uMigriere();
  for (const z of zeiten) z.nachgetragenAm ??= '';
  for (const r of reisen) { r.kunde ??= r.name; if (r.typ !== 'intern') r.typ = 'extern'; r.ort ??= ''; r.vorVon ||= r.von || ''; r.vorBis ||= r.bis || ''; }
  for (const b of belege) {
    const v = vers(b);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(b.monat || '')) b.monat = v?.erwartet?.slice(0, 7) || vorschlag();
    if (b.erstattetAm === undefined) b.erstattetAm = v?.erstattetAm || '';
  }
}
const grund = b => b.grund || reise(b)?.grund || '';
const kuerzel = b => b.kuerzel || E.kuerzel || '';
const fehlt = b => [!b.betrag && 'Betrag', !b.datum && 'Datum', !grund(b) && 'Grund', !kuerzel(b) && 'Kürzel'].filter(Boolean);
const vBelege = v => belege.filter(b => b.versandId === v.id);
const vermerk = b => ({ titel: E.titel || 'Spesenabrechnung', zeilen: [['Grund', grund(b)], reise(b) && ['Reise', reise(b).name], b.notiz && ['Notiz', b.notiz], ['Kürzel', kuerzel(b) + '   ' + tag(b.datum)]].filter(Boolean) });
const nachDatum = (a, b) => (b.datum || '9999').localeCompare(a.datum || '9999');
const passendeReise = d => d && reisen.find(r => r.von && r.von <= d && d <= (r.bis || r.von));

/* ---------- Ansichten ---------- */
let leisteTab = '', tab = 'start', filter = 'alle', monat = '';
const zeile = b => {
  const f = fehlt(b), s = status(b);
  const st = s === 'offen' ? (f.length ? ['fehlt', 'Fehlt: ' + f.join(', ')] : ['offen', 'Nicht versendet']) : s === 'versendet' ? ['versendet', 'Versendet'] : ['erstattet', 'Erstattet am ' + tag(b.erstattetAm)];
  return `<li><button class="zeile" data-act="beleg" data-id="${esc(b.id)}">${b.thumb ? `<img src="${esc(b.thumb)}" alt="">` : '<i class="leerbild"></i>'}<span><b>${esc(b.haendler || 'Neuer Beleg')}</b><small>${tag(b.datum)}${reise(b) ? ' · ' + esc(reise(b).name) : ''}</small><small class="st ${st[0]}">${esc(st[1])}</small></span><span class="betrag">${b.betrag ? geld(b.betrag) : '–'}${s === 'erstattet' ? '' : `<small>${monatName(eMonat(b), 1)} ${eMonat(b).slice(0, 4)}</small>`}</span></button></li>`;
};
const vZeile = v => {
  const l = vBelege(v), da = l.filter(b => b.erstattetAm).length, ms = [...new Set(l.filter(b => !b.erstattetAm).map(eMonat))].sort(), alleDa = l.length && da === l.length;
  return `<li><button class="zeile" data-act="versandDetail" data-id="${esc(v.id)}"><span><b>${esc(v.empfaenger || 'Ohne Empfänger')}</b><small>Versendet ${tag(v.datum)} · ${anz(l.length)}</small><small class="st ${alleDa ? 'erstattet' : 'versendet'}">${alleDa ? 'Erstattet' : 'Erwartet ' + ms.map(m => monatName(m, 1) + ' ' + m.slice(0, 4)).join(', ') + (da ? ` · ${da} von ${l.length} erstattet` : '')}</small></span><span class="betrag">${geld(summe(l))}</span></button></li>`;
};
const leer = (t, p, act, l) => `<div class="leer"><h3>${t}</h3><p>${p}</p>${act ? `<button class="btn haupt" data-act="${act}">${l}</button>` : ''}</div>`;

const ANSICHT = {
  ...C_ANSICHT, ...A_ANSICHT, ...U_ANSICHT,
  uebersicht() {
    const warten = belege.filter(b => status(b) !== 'erstattet'), da = belege.filter(b => status(b) === 'erstattet'), daM = b => b.erstattetAm.slice(0, 7), jetzt = heuteM();
    const von = [jetzt, ...da.map(daM)].sort()[0], ab = von < monatPlus(-11) ? monatPlus(-11) : von, bis = [monatPlus(3), ...warten.map(eMonat)].sort().pop();
    const ms = []; for (let m = ab; m <= bis && ms.length < 36; m = monatPlus(1, m)) ms.push(m);
    if (monat && !ms.includes(monat)) monat = '';
    // Ohne gewählten Monat gelten alle Zahlen für sämtliche Belege, sonst nur für diesen Monat.
    const teil = m => { const w = warten.filter(b => !m || eMonat(b) === m); return { offen: w.filter(b => status(b) === 'offen'), versendet: w.filter(b => status(b) === 'versendet'), erstattet: da.filter(b => !m || daM(b) === m) }; };
    const t = teil(monat), l = [...t.offen, ...t.versendet], alles = [...l, ...t.erstattet], saeulen = ms.map(m => { const x = teil(m); return [m, summe(x.erstattet), summe(x.versendet), summe(x.offen)]; }), max = Math.max(1, ...saeulen.map(x => x[1] + x[2] + x[3]));
    const wann = monat ? 'im ' + monatName(monat) : 'gesamt', bereit = belege.filter(b => status(b) === 'offen' && !fehlt(b).length).length, liste = (monat ? alles : l).sort(nachDatum), kurz = monat ? liste : liste.slice(0, 5);
    const kpi = (n, li, k = '') => `<div class="${k}"><dt>${n}</dt><dd>${geld(summe(li))}</dd><small>${anz(li.length)}</small></div>`;
    return `<section class="prognose"><div class="kopfzeile"><h2>${monat ? 'Spesen ' + wann : 'Alle Spesen gesamt'}</h2>${monat ? '<button class="alle" data-act="monat" data-id="">Gesamt anzeigen</button>' : ''}</div><p class="gross">${geld(summe(alles))}</p>
      <p class="teil"><span><i class="k ok"></i>Erstattet</span> <span><i class="k voll"></i>Versendet</span> <span><i class="k plan"></i>Nicht versendet</span></p>
      <div class="monate">${saeulen.map(([m, e, v, o]) => `<button data-act="monat" data-id="${m === monat ? '' : m}" aria-pressed="${m === monat}" aria-label="${monatName(m)}: ${geld(e + v + o)}"><span class="wert">${e + v + o ? Math.round((e + v + o) / 100).toLocaleString('de-DE') : '–'}</span><span class="saeule"><i class="plan" style="height:${o / max * 100}%"></i><i class="voll" style="height:${v / max * 100}%"></i><i class="ok" style="height:${e / max * 100}%"></i></span><span class="mon">${monatName(m, 1)}</span></button>`).join('')}</div></section>
      <dl class="kpis">${kpi('Erstattet ' + wann, t.erstattet, 'gruen')}${kpi('Erwartet ' + wann, l)}${kpi('Davon versendet', t.versendet)}${kpi('Davon nicht versendet', t.offen)}</dl>
      ${bereit ? `<button class="btn cta voll" data-act="senden">${anz(bereit)} versenden</button>` : ''}
      ${belege.length ? (kurz.length ? `<h2>${monat ? 'Belege für ' + monatName(monat) : 'Noch nicht erstattet'}</h2><ul>${kurz.map(zeile).join('')}</ul>${kurz.length < liste.length ? '<button class="btn voll" data-tab="belege">Alle Belege anzeigen</button>' : ''}` : '') : leer('Noch keine Belege', 'Fotografiere deinen ersten Beleg. Betrag, Datum und Händler werden automatisch gelesen.', 'neu', 'Beleg scannen')}`;
  },
  belege() {
    const l = belege.filter(b => filter === 'alle' || status(b) === filter).sort(nachDatum), n = { alle: 'Alle', offen: 'Nicht versendet', versendet: 'Versendet', erstattet: 'Erstattet' };
    return `<div class="filter">${Object.keys(n).map(k => `<button data-act="filter" data-id="${k}" aria-pressed="${k === filter}">${n[k]}</button>`).join('')}</div>
      ${l.length ? `<p style="color:var(--t3);padding:6px 0">${anz(l.length)}, zusammen ${geld(summe(l))}</p><ul>${l.map(zeile).join('')}</ul>` : leer('Keine Belege', 'Hier erscheinen Belege, sobald du sie gescannt hast.', 'neu', 'Beleg scannen')}`;
  },
  versand() {
    const n = belege.filter(b => status(b) === 'offen' && !fehlt(b).length), l = [...versand].sort((a, b) => b.datum.localeCompare(a.datum));
    return `<div class="hinweis" style="margin-top:18px"><h3>${n.length ? anz(n.length) + ' bereit, ' + geld(summe(n)) : 'Nichts zu versenden'}</h3>${n.length ? '<button class="btn haupt voll" data-act="senden">Belege versenden</button>' : '<p>Belege mit Betrag, Datum, Grund und Kürzel kannst du hier versenden.</p>'}</div>
      <h2>Versendet</h2>${l.length ? `<ul>${l.map(vZeile).join('')}</ul>` : '<p style="color:var(--t3)">Noch nichts versendet.</p>'}`;
  }
};
function zeige() {
  $('#avatar').textContent = E.kuerzel.slice(0, 3); $('#avatar').hidden = !E.kuerzel;
  const spesen = ['uebersicht', 'belege', 'versand'].includes(tab);
  $('#titel').textContent = { start: 'Außenposten', reisen: 'Reisen', zeiten: 'Zeiterfassung', praemie: 'Außendienstprämie', auswertung: 'Auswertung', urlaub: 'Urlaub' }[tab] || 'Spesen';
  document.querySelectorAll('nav [data-tab]').forEach(b => b.dataset.tab === tab || (spesen && b.dataset.tab === 'uebersicht') || (['praemie', 'auswertung', 'urlaub'].includes(tab) && b.dataset.tab === 'start') ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  const links = $('.monate')?.scrollLeft; $('#main').innerHTML = (spesen ? `<div class="sub">${[['uebersicht', 'Übersicht'], ['belege', 'Belege'], ['versand', 'Versand']].map(([k, t]) => `<button data-tab="${k}" ${k === tab ? 'aria-current="true"' : ''}>${t}</button>`).join('')}</div>` : '') + ANSICHT[tab]();
  const leiste = $('.monate'); if (leiste) leiste.scrollLeft = (leisteTab === tab ? links : null) ?? Math.max(0, ((tab === 'praemie' && leiste.querySelector('[aria-pressed=true]') || leiste.querySelector(`[aria-label^="${monatName(heuteM())}"]`))?.offsetLeft || 0) - leiste.offsetLeft - 70); leisteTab = tab;
}

/* ---------- Dialoge ---------- */
const dlg = $('#dlg'), frageD = $('#frage');
let bildUrls = [], nachSchliessen, zurueck;
function oeffneDlg(titel, inhalt, knopf = 'Fertig', wohin = null) {
  zurueck = wohin; delete dlg.dataset.reise; delete dlg.dataset.bericht;
  bildUrls.forEach(u => URL.revokeObjectURL(u)); bildUrls = []; nachSchliessen = null;
  dlg.innerHTML = `<div class="kopf"><h2>${esc(titel)}</h2><button class="btn" data-act="zu">${knopf}</button></div><div class="inhalt">${inhalt}</div>`;
  if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
}
dlg.addEventListener('cancel', e => { if (zurueck) { e.preventDefault(); zurueck(); } });
dlg.addEventListener('close', () => { nachSchliessen?.(); nachSchliessen = null; zeige(); });
let toastT; function toast(t, ms = 3000) { $('#toast').textContent = t; (frageD.open ? frageD : dlg.open ? dlg : document.body).append($('#toast')); $('#toast').classList.add('an'); clearTimeout(toastT); toastT = setTimeout(() => $('#toast').classList.remove('an'), ms); }
// Das Toast-Element vor dem Neuzeichnen eines Dialogs retten.
const rette = () => document.body.append($('#toast'));
function frage(titel, text, ja, rot) {
  return new Promise(ok => {
    rette();
    frageD.innerHTML = `<h2>${esc(titel)}</h2><p>${esc(text)}</p><div class="reihe"><button class="btn" value="n">Abbrechen</button><button class="btn ${rot ? 'rot' : 'haupt'}" value="j">${esc(ja)}</button></div>`;
    frageD.returnValue = ''; frageD.showModal();
    frageD.querySelectorAll('button').forEach(b => b.onclick = () => frageD.close(b.value));
    frageD.onclose = () => { rette(); ok(frageD.returnValue === 'j'); };
  });
}
const feld = (id, l, w, typ = 'text', extra = '') => `<label>${l}<input id="${id}" type="${typ}" value="${esc(w)}" ${extra}></label>`;

/* ---------- Beleg erfassen ---------- */
function zuschneiden(c0) {
  return new Promise(ok => {
    let c = c0, e, zieht = -1; let erkannt; const start = () => { e = findeEcken(c); erkannt = !!e; e ??= [[.04, .03], [.96, .03], [.96, .97], [.04, .97]]; if ($('#ehinweis')) $('#ehinweis').textContent = satz(); };
    const satz = () => erkannt ? 'Beleg erkannt. Zieh die Ecken nach, falls etwas nicht passt.' : 'Zieh die Ecken auf die Ecken des Belegs.'; start();
    rette(); oeffneDlg('Zuschneiden', `<p style="padding-top:8px" id="ehinweis" role="status">${satz()}</p><div id="ecken"></div><label class="check" style="margin-top:8px"><input type="checkbox" id="look" checked><span>Scan-Look<small>Schwarzweiß mit hellem Papier, besser lesbar</small></span></label><div class="reihe"><button class="btn" id="dreh">Drehen</button><button class="btn haupt" id="ok">Übernehmen</button></div>`, 'Abbrechen');
    const box = $('#ecken');
    const male = () => { const p = box.querySelector('polygon'); p.setAttribute('points', e.map(q => q[0] * 100 + ',' + q[1] * 100).join(' ')); box.querySelectorAll('i').forEach((i, n) => { i.style.left = e[n][0] * 100 + '%'; i.style.top = e[n][1] * 100 + '%'; }); };
    const bau = () => { box.innerHTML = '<svg viewBox="0 0 100 100" preserveAspectRatio="none"><polygon/></svg><i></i><i></i><i></i><i></i>'; box.prepend(c); male(); };
    bau();
    box.onpointerdown = ev => { zieht = [...box.querySelectorAll('i')].indexOf(ev.target); if (zieht >= 0) box.setPointerCapture(ev.pointerId); };
    box.onpointermove = ev => { if (zieht < 0) return; const r = box.getBoundingClientRect(), g = v => Math.min(1, Math.max(0, v)); e[zieht] = [g((ev.clientX - r.left) / r.width), g((ev.clientY - r.top) / r.height)]; male(); };
    box.onpointerup = box.onpointercancel = () => zieht = -1;
    $('#dreh').onclick = () => { c = drehe(c); start(); bau(); };
    let fertig = false;
    $('#ok').onclick = () => { fertig = true; const look = $('#look').checked; ok(entzerre(c, e, look)); };
    nachSchliessen = () => { if (!fertig) ok(null); };
  });
}
const miniatur = c => { const t = cv(120, 170), x = t.getContext('2d'), f = Math.min(108 / c.width, 158 / c.height); x.fillStyle = '#fff'; x.fillRect(0, 0, 120, 170); x.drawImage(c, (120 - c.width * f) / 2, 6, c.width * f, c.height * f); return t.toDataURL('image/jpeg', .7); };

async function erfasse(datei) {
  try {
    let seiten, text = null;
    if (datei.type === 'application/pdf' || /\.pdf$/i.test(datei.name)) {
      toast('PDF wird geöffnet …', 9000);
      const p = await pdfSeiten(datei); seiten = p.seiten; if (p.text.trim().length > 30) text = p.text;
      if (p.gekuerzt) await frage('Langes PDF', 'Nur die ersten 10 Seiten werden übernommen.', 'Verstanden');
    } else { const c = await zuschneiden(await ladeBild(datei)); if (!c) return; seiten = [c]; }
    const b = { id: neueId(), angelegt: Date.now(), datum: '', haendler: '', betrag: null, kategorie: '', reiseId: '', grund: '', kuerzel: '', notiz: '', versandId: '', monat: vorschlag(), erstattetAm: '', thumb: miniatur(seiten[0]), seiten: await Promise.all(seiten.map(async s => (await toBlob(s)).arrayBuffer())) };
    belege.push(b); await sichere('belege', b);
    belegForm(b, 'Beleg wird gelesen …');
    let meldung;
    try {
      const d = deute(text ?? await lies(seiten[0]));
      for (const k in d) if (!b[k]) b[k] = d[k];
      if (!b.reiseId) b.reiseId = passendeReise(b.datum)?.id || '';
      meldung = d.betrag || d.datum ? 'Automatisch gelesen. Bitte Betrag und Datum prüfen.' : 'Es wurde nichts Verlässliches erkannt. Bitte von Hand ausfüllen.';
    } catch (e) { console.warn(e); meldung = VORSCHAU ? 'Die Texterkennung läuft nur in der installierten App. Bitte von Hand ausfüllen.' : 'Texterkennung nicht verfügbar. Bitte von Hand ausfüllen.'; }
    if (!belege.includes(b)) return;
    await sichere('belege', b);
    if (dlg.open && dlg.dataset.beleg === b.id) belegForm(b, meldung); else zeige();
  } catch (e) { console.error(e); if (dlg.open) dlg.close(); toast('Diese Datei lässt sich nicht öffnen. Bitte ein Foto oder PDF wählen.', 5000); }
}

async function belegForm(b, meldung = '') {
  const s = status(b), zu = s !== 'offen', dis = zu ? 'disabled' : '', o = (l, w, leerText) => `<option value="">${leerText}</option>` + l.map(([v, t]) => `<option value="${esc(v)}" ${v === w ? 'selected' : ''}>${esc(t)}</option>`).join('');
  rette();
  oeffneDlg('Beleg', `
    ${meldung ? `<p class="hinweis" role="status">${esc(meldung)}</p>` : ''}
    ${zu ? `<p class="hinweis">Dieser Beleg wurde am ${tag(vers(b).datum)} versendet. Nur der Erstattungsmonat lässt sich noch ändern. <button class="btn voll" data-act="versandDetail" data-id="${esc(b.versandId)}">Zum Versand</button></p>` : ''}
    <p class="hinweis rot" id="doppelt" hidden></p>
    <form id="bf" onsubmit="return false"><div class="zwei">${feld('betrag', `Betrag in ${E.waehrung === 'CHF' ? 'CHF' : 'Euro'}`, b.betrag ? (b.betrag / 100).toFixed(2).replace('.', ',') : '', 'text', 'inputmode="decimal" placeholder="0,00" ' + dis)}${feld('datum', 'Datum', b.datum, 'date', dis)}</div>
    ${feld('haendler', 'Händler', b.haendler, 'text', dis)}
    <div class="zwei"><label>Kategorie<select id="kategorie" ${dis}>${o(KAT.map(k => [k, k]), b.kategorie, 'Auswählen')}</select></label><label>Reise<select id="reiseId" ${dis}>${o(reisen.map(r => [r.id, r.name]), b.reiseId, 'Keine Reise')}${zu ? '' : '<option value="+">Neue Reise …</option>'}</select></label></div>
    ${s === 'erstattet' ? `<p class="hinweis">Erstattet am ${tag(b.erstattetAm)}</p>` : monatWahl('monat', [b])}${zu ? `<button class="btn voll" data-act="belegErstattet" data-id="${esc(b.id)}">${s === 'erstattet' ? 'Erstattung zurücknehmen' : 'Geld ist eingegangen'}</button>` : ''}
    <h2>Vermerk auf dem Beleg</h2><p style="color:var(--t3)">Steht als „${esc(E.titel)}“ unter dem Beleg.</p>
    ${feld('grund', 'Grund', b.grund, 'text', `placeholder="${esc(reise(b)?.grund || 'z. B. Besuch Kunde Müller')}" ` + dis)}
    <div class="zwei">${feld('kuerzel', 'Kürzel', b.kuerzel, 'text', `placeholder="${esc(E.kuerzel || 'z. B. MK')}" maxlength="10" ` + dis)}${feld('notiz', 'Notiz', b.notiz, 'text', dis)}</div></form>
    <h2>Vorschau auf DIN A4</h2><p class="hinweis rot" id="bildfehler" hidden>Das Belegbild lässt sich nicht mehr öffnen. Bitte lösche den Beleg und scanne ihn neu.</p><img id="beleg" alt="Beleg mit Vermerk auf einem DIN-A4-Blatt">${b.seiten.length > 1 ? `<p style="color:var(--t3);margin-top:6px">Seite 1 von ${b.seiten.length}. Alle Seiten werden mitgesendet.</p>` : ''}
    ${zu ? '' : `<button class="btn rot voll" data-act="belegLoeschen" data-id="${esc(b.id)}">Beleg löschen</button>`}`);
  dlg.dataset.beleg = b.id;
  let t, lauf = 0;
  const bild = async () => { const n = ++lauf, img = $('#beleg'); try { const c = await a4Blatt(b.seiten[0], vermerk(b)), u = URL.createObjectURL(await toBlob(c, .8)); c.width = c.height = 0; if (n !== lauf || !img.isConnected) return URL.revokeObjectURL(u); bildUrls.push(u); img.src = u; } catch (e) { console.error(e); if (n === lauf && img.isConnected) { img.hidden = true; $('#bildfehler').hidden = false; } } };
  const doppelt = () => { const d = b.betrag && b.datum && belege.find(x => x !== b && x.betrag === b.betrag && x.datum === b.datum), h = $('#doppelt'); h.hidden = !d; h.textContent = d ? `Möglicherweise doppelt: ${d.haendler || 'Ein Beleg'} hat denselben Betrag und dasselbe Datum.` : ''; };
  doppelt(); bild();
  if ($('#monat')) $('#monat').onchange = ev => { b.monat = ev.target.value; sichere('belege', b); };
  $('#bf').oninput = ev => {
    const k = ev.target.id; let w = ev.target.value; if (k === 'monat') return;
    if (k === 'reiseId' && w === '+') { ev.target.value = b.reiseId; return reiseForm(null, r => { if (r) { b.reiseId = r.id; sichere('belege', b); } belegForm(b); }, b.datum); }
    if (k === 'betrag') { const n = parseBetrag(w); ev.target.setAttribute('aria-invalid', w && n === null); w = n; } else if (typeof w === 'string' && k !== 'datum') w = w.trimStart();
    b[k] = w;
    if (k === 'datum' && !b.reiseId && passendeReise(w)) { b.reiseId = passendeReise(w).id; $('#reiseId').value = b.reiseId; }
    if (k === 'reiseId' || k === 'datum') $('#grund').placeholder = reise(b)?.grund || 'z. B. Besuch Kunde Müller';
    doppelt(); clearTimeout(t); t = setTimeout(bild, 500); sichere('belege', b);
  };
  $('#kuerzel').onchange = () => { if (!E.kuerzel && b.kuerzel) { E.kuerzel = b.kuerzel.trim(); sichere('einst', E); toast('Kürzel als Standard gemerkt'); } };
}

/* ---------- Versand ---------- */
// Vorlagen für die Mail. Platzhalter in geschweiften Klammern füllt die App aus.
const BETREFF = 'Spesenabrechnung {Name}, {Summe}';
const TEXT = 'Guten Tag,\n\nanbei meine Spesenbelege:\n\n{Liste}\n\nGesamt: {Summe}\n\nViele Grüße\n{Name}';
const fuelle = (vorlage, w) => {
  const werte = { name: E.name || E.kuerzel, 'kürzel': E.kuerzel || (w[0] ? kuerzel(w[0]) : ''), summe: geld(summe(w)), anzahl: anz(w.length), datum: tag(iso()), liste: w.map(b => `- ${tag(b.datum)}, ${b.haendler || 'Beleg'}, ${grund(b)}: ${geld(b.betrag)}`).join('\n') };
  return vorlage.replace(/\{([^{}]+)\}/g, (g, k) => werte[k.trim().toLowerCase()] ?? g).replace(/[ \t]+,/g, ',').trim();
};
const sauber = (n, ersatz) => (n || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 60) || ersatz;
const JE_MAIL = 10; // Chrome auf Android teilt höchstens 10 Dateien auf einmal, das iPhone kennt diese Grenze nicht.

const iphone = /iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
function senden(reiseId) {
  const l = belege.filter(b => status(b) === 'offen' && !fehlt(b).length && (!reiseId || b.reiseId === reiseId)).sort((a, b) => a.datum.localeCompare(b.datum));
  rette(); oeffneDlg('Belege versenden', `<form id="sf" novalidate>${VORSCHAU && self !== top ? '<p class="hinweis">In der Vorschau lässt sich nichts versenden. In der installierten App öffnet der Knopf unten das Teilen-Menü mit Outlook.</p>' : ''}
    ${l.map(b => `<label class="check"><input type="checkbox" name="b" value="${esc(b.id)}" checked><span>${esc(b.haendler || 'Beleg')}<small>${tag(b.datum)}${reise(b) ? ' · ' + esc(reise(b).name) : ''}</small></span><span class="betrag">${geld(b.betrag)}</span></label>`).join('')}
    <h2 id="sgesamt"></h2>${monatWahl('smonat', l)}
    <h2>E-Mail</h2>${feld('sempf', 'An', E.email, 'email', 'autocomplete="email" autocapitalize="off"')}${iphone ? '' : feld('sbetreff', 'Betreff', '')}<label>Text<textarea id="stext" rows="10"></textarea></label>
    <label class="check"><input type="checkbox" id="suebersicht"><span>Übersicht beilegen<small>Zusätzliche Datei mit Liste und Summe</small></span></label>
    <p class="hinweis rot" id="sfehler" role="alert" hidden></p><button class="btn cta voll" id="sbau" disabled>Dateien werden erstellt …</button>
    <p style="color:var(--t3);margin-top:8px">${iphone ? 'Wähle im Teilen-Menü Outlook. Die Dateien hängen dann schon an, der Betreff bleibt leer. Der Text ist kopiert: Tippe in Outlook lange in das Textfeld und wähle „Einsetzen“. Die Adresse gibst du bei „An“ ein.' : 'Wähle im Teilen-Menü Outlook. Die Adresse wird dabei kopiert, füge sie dort bei „An“ ein.'}</p>
    <ul id="sdateien" hidden></ul><button type="button" class="btn voll" id="fix" hidden>Als versendet markieren</button></form>`, 'Abbrechen');
  delete dlg.dataset.beleg;
  const k = $('#sbau'), fertigePdf = new Map(), eigen = new Set(); let lauf = 0, t, pakete = [], dran = 0, urls = [], ohneKopie = false;
  const wahl = () => l.filter(b => $(`#sf input[value="${b.id}"]`).checked), da = () => k.isConnected;
  const fehler = m => { $('#sfehler').textContent = m || ''; $('#sfehler').hidden = !m; };
  const beschrifte = () => k.textContent = pakete.length > 1 ? `Mail ${dran + 1} von ${pakete.length} an Outlook übergeben` : 'An Outlook übergeben';

  // Die Dateien entstehen im Voraus, damit ein einziger Tipp genügt: Das Teilen-Menü öffnet sich nur direkt nach einem Tipp.
  async function baue() {
    const n = ++lauf, w = wahl(), alt = () => n !== lauf || !da(); let gerade = '';
    k.disabled = true; pakete = []; dran = 0; fehler();
    if (!w.length) return k.textContent = 'Kein Beleg gewählt';
    k.textContent = 'Dateien werden erstellt …';
    try {
      const dateien = [], namen = new Set();
      const dazu = (blob, name) => { let x = name, i = 2; while (namen.has(x.toLowerCase())) x = `${name} ${i++}`; namen.add(x.toLowerCase()); dateien.push(new File([blob], x + '.pdf', { type: 'application/pdf' })); };
      if ($('#suebersicht').checked) {
        gerade = 'Übersicht'; const g = new Map(); let nr = 0;
        for (const b of w) { if (!g.has(b.reiseId)) g.set(b.reiseId, { name: reise(b)?.name || 'Ohne Reise', l: [] }); g.get(b.reiseId).l.push(b); }
        const pdf = await uebersichtPdf({ titel: E.titel, kopf: [E.name && ['Name', E.name], ['Kürzel', E.kuerzel || kuerzel(w[0])], ['Datum', tag(iso())]].filter(Boolean), summe: geld(summe(w)), gruppen: [...g.values()].map(x => ({ name: x.name, summe: geld(summe(x.l)), zeilen: x.l.map(b => ({ nr: ++nr, datum: tag(b.datum), haendler: b.haendler || '-', grund: grund(b), betrag: geld(b.betrag) })) })) });
        if (alt()) return; dazu(pdf, 'Übersicht');
      }
      for (const [i, b] of w.entries()) {
        k.textContent = `Beleg ${i + 1} von ${w.length} …`; gerade = `${b.haendler || 'Beleg'} vom ${tag(b.datum)}`;
        if (!fertigePdf.has(b.id)) fertigePdf.set(b.id, await belegPdf({ titel: b.haendler || 'Beleg', seiten: b.seiten, vermerk: vermerk(b) }));
        if (alt()) return;
        // Der Dateiname ist nur der Händler. Gibt es ihn mehrfach, folgt eine Nummer, sonst würden sich die Dateien überschreiben.
        dazu(fertigePdf.get(b.id), sauber(b.haendler, 'Beleg'));
      }
      const je = iphone ? dateien.length : JE_MAIL; for (let i = 0; i < dateien.length; i += je) pakete.push(dateien.slice(i, i + je));
      if (navigator.canShare?.({ files: pakete[0] })) { k.disabled = false; beschrifte(); }
      else {
        // Nur für Geräte ohne Teilen-Menü, etwa am Computer
        k.textContent = 'Teilen auf diesem Gerät nicht möglich'; urls.forEach(u => URL.revokeObjectURL(u)); urls = dateien.map(d => URL.createObjectURL(d));
        $('#sdateien').hidden = $('#fix').hidden = false; $('#sdateien').innerHTML = dateien.map((d, i) => `<li><a class="zeile" style="color:inherit;text-decoration:none" href="${urls[i]}" download="${esc(d.name)}"><span>${esc(d.name)}</span><span class="betrag"><small>Speichern</small></span></a></li>`).join('');
      }
    } catch (e) { console.error(e); if (alt()) return; k.textContent = 'An Outlook übergeben'; fehler(`Fehler bei „${gerade}“: ${e?.message || e}. Nimm den Haken dort heraus.`); }
  }
  const neu = () => {
    const w = wahl(); $('#sgesamt').textContent = `${anz(w.length)}, ${geld(summe(w))}`;
    // Selbst geänderte Felder bleiben unangetastet.
    if (!iphone && !eigen.has('sbetreff')) $('#sbetreff').value = fuelle(E.betreffV ?? BETREFF, w);
    if (!eigen.has('stext')) $('#stext').value = fuelle(E.textV ?? TEXT, w);
    clearTimeout(t); lauf++; k.disabled = true; t = setTimeout(baue, 150);
  };
  neu();
  $('#sf').oninput = ev => { if (['sbetreff', 'stext'].includes(ev.target.id)) eigen.add(ev.target.id); };
  $('#sf').onchange = async ev => {
    if (ev.target.type === 'checkbox') neu();
    if (ev.target.id === 'smonat' && ev.target.value) { await setzeMonat(wahl(), ev.target.value); toast('Monat für die gewählten Belege gesetzt'); }
  };
  const markiere = async () => {
    const w = wahl(), v = { id: neueId(), datum: iso(), empfaenger: $('#sempf').value.trim() }; if (!w.length) return;
    try {
      await tx(['belege', 'versand'], s => { s('versand').put(v); w.forEach(b => s('belege').put({ ...b, versandId: v.id, grund: grund(b), kuerzel: kuerzel(b) })); });
      versand.push(v); w.forEach(b => Object.assign(b, { grund: grund(b), kuerzel: kuerzel(b), versandId: v.id }));
      tab = 'versand'; dlg.close(); toast('Als versendet gespeichert');
    } catch (e) { fehlerSpeichern(e); }
  };
  $('#fix').onclick = markiere;
  $('#sf').onsubmit = ev => {
    ev.preventDefault(); if (k.disabled || !pakete.length) return;
    const empf = $('#sempf').value.trim(), betreff = $('#sbetreff')?.value.trim() || '', text = $('#stext').value;
    if (!/^\S+@\S+\.\S+$/.test(empf)) { fehler('Bitte gib unter „An“ eine E-Mail-Adresse ein.'); return $('#sempf').focus(); }
    fehler(); if (!E.email) { E.email = empf; sichere('einst', E); }
    const titel = betreff + (pakete.length > 1 ? ` (${dran + 1}/${pakete.length})` : '');
    if (!ohneKopie) navigator.clipboard?.writeText(iphone ? text : empf).catch(() => { });
    // Outlook auf dem iPhone ignoriert title und schreibt text in die Betreffzeile. Dort gehen deshalb nur die Dateien mit, die Betreffzeile bleibt leer. Der Mailtext liegt in der Zwischenablage.
    navigator.share(iphone ? { files: pakete[dran] } : { files: pakete[dran], title: titel, text }).then(async () => {
      if (!da()) return;
      if (dran + 1 < pakete.length) { dran++; return beschrifte(); }
      $('#fix').hidden = false;
      if (await frage('E-Mail abgeschickt?', 'Dann speichert die App die Belege als versendet.', 'Ja, versendet')) markiere();
    }, e => {
      if (!da() || e.name === 'AbortError') return;
      if (e.name === 'NotAllowedError' && !ohneKopie) { ohneKopie = true; return fehler('Das Teilen-Menü hat sich nicht geöffnet. Bitte tippe noch einmal auf den Knopf.'); }
      fehler(`Teilen nicht möglich: ${e.message || e.name}`);
    });
  };
}
function versandDetail(v) {
  const l = vBelege(v).sort(nachDatum), offen = l.filter(b => !b.erstattetAm);
  rette(); oeffneDlg('Versand vom ' + tag(v.datum), `<p style="padding-top:10px">An ${esc(v.empfaenger)}</p><h2>${anz(l.length)}, ${geld(summe(l))}</h2>
    ${offen.length ? `${monatWahl('vmonat', offen)}<button class="btn haupt voll" data-act="erstattung" data-id="${esc(v.id)}">${offen.length < l.length ? 'Restliches Geld ist eingegangen' : 'Geld ist eingegangen'}</button><p style="color:var(--t3);margin-top:6px">Kommt nur ein Teil, öffne den einzelnen Beleg.</p>` : `<p class="hinweis">Vollständig erstattet</p><button class="btn voll" data-act="erstattung" data-id="${esc(v.id)}">Erstattung zurücknehmen</button>`}
    <h2>Belege</h2><ul>${l.map(zeile).join('')}</ul>${offen.length < l.length ? '' : `<button class="btn rot voll" data-act="versandZurueck" data-id="${esc(v.id)}">Versand zurücknehmen</button>`}`);
  delete dlg.dataset.beleg;
  if ($('#vmonat')) $('#vmonat').onchange = async ev => { if (!ev.target.value) return; await setzeMonat(offen, ev.target.value); versandDetail(v); toast('Erstattungsmonat geändert'); };
}

/* ---------- Einstellungen und Sicherung ---------- */
function einstellungen() {
  rette(); oeffneDlg('Einstellungen', `<form id="ef" onsubmit="return false">${feld('name', 'Dein Name', E.name, 'text', 'autocomplete="name"')}${feld('kuerzel', 'Kürzel', E.kuerzel, 'text', 'maxlength="10"')}${feld('email', 'E-Mail der Buchhaltung', E.email, 'email')}${feld('titel', 'Überschrift des Vermerks', E.titel)}${iphone ? '' : feld('betreffV', 'Betreff der E-Mail', E.betreffV ?? BETREFF)}<label>Text der E-Mail<textarea id="textV" rows="9">${esc(E.textV ?? TEXT)}</textarea></label><p style="color:var(--t3);margin-top:6px">Die App füllt aus: {Name}, {Kürzel}, {Summe}, {Anzahl}, {Datum}, {Liste}</p><button type="button" class="btn voll" id="vstandard">Standardtext wiederherstellen</button><div class="zwei">${'<label>Erstattung meist<select id="versatz">' + ['Im selben Monat', 'Im Folgemonat', 'Nach 2 Monaten', 'Nach 3 Monaten'].map((t, i) => `<option value="${i}" ${i === +E.versatz ? 'selected' : ''}>${t}</option>`).join('') + '</select></label>'}<label>Währung<select id="waehrung"><option ${E.waehrung === 'EUR' ? 'selected' : ''}>EUR</option><option ${E.waehrung === 'CHF' ? 'selected' : ''}>CHF</option></select></label></div></form>
    <h2>Briefpapier für Berichte</h2><p style="color:var(--t3)">Wähle einmal eure Word-Vorlage aus. Das Briefpapier bleibt auf dem Handy.</p><button type="button" class="btn voll" data-act="papierWahl">Word-Vorlage auswählen</button><p id="papierda" style="color:var(--t3);margin-top:6px">${briefpapier ? 'Geladen' : 'Noch nicht geladen'}</p>
    <h2>Datensicherung</h2><p>Belege, Zeiten, Berichte und Urlaub liegen nur auf diesem Handy. Sichere sie regelmäßig, zum Beispiel in deine Cloud.</p><p style="color:var(--t3);margin-top:6px" id="letzte">${E.gesichert ? 'Letzte Sicherung: ' + tag(E.gesichert) : 'Noch nie gesichert'}</p><div class="reihe"><button class="btn" data-act="export">Sichern</button><button class="btn" data-act="importWahl">Wiederherstellen</button></div><p class="hinweis rot" id="vfehlt" hidden>Im Repository fehlt der Ordner „vendor“ oder ein Teil davon. Ohne ihn funktionieren Texterkennung und PDF-Import nicht.</p><p style="color:var(--t3);margin-top:22px">Außenposten Version ${VERSION}</p>`);
  if (!VORSCHAU) Promise.all(['tesseract.min.js', 'worker.min.js', 'tesseract-core-simd-lstm.wasm.js', 'deu.traineddata.gz', 'pdf.min.js', 'jspdf.umd.min.js'].map(f => fetch('vendor/' + f, { method: 'HEAD' }))).then(a => { if ($('#vfehlt')) $('#vfehlt').hidden = !a.some(x => x.status === 404); }, () => { });
  delete dlg.dataset.beleg;
  $('#vstandard').onclick = () => { delete E.betreffV; delete E.textV; if (!iphone) $('#betreffV').value = BETREFF; $('#textV').value = TEXT; sichere('einst', E); toast('Standardtext wiederhergestellt'); };
  $('#ef').oninput = ev => { const k = ev.target.id; E[k] = k === 'versatz' ? +ev.target.value : ev.target.value; sichere('einst', E); };
}
const alsPuffer = t => { if (!/^data:image\/\w+;base64,/.test(t)) throw Error('Bild'); return Uint8Array.from(atob(t.split(',')[1]), c => c.charCodeAt(0)).buffer; };
async function exportiere() {
  toast('Sicherung wird erstellt …', 9000);
  const teile = ['{"app":"spesenbuch","version":1,"einst":' + JSON.stringify(E) + ',"reisen":' + JSON.stringify(reisen) + ',"versand":' + JSON.stringify(versand) + ',"zeiten":' + JSON.stringify(zeiten) + ',"berichte":' + JSON.stringify(berichte) + ',"urlaub":' + JSON.stringify(urlaub) + ',"briefpapier":' + JSON.stringify(briefpapier ? await alsText(briefpapier) : '') + ',"belege":['];
  for (const [i, b] of belege.entries()) teile.push((i ? ',' : '') + JSON.stringify({ ...b, seiten: await Promise.all(b.seiten.map(alsText)) }));
  const datei = new File([...teile, ']}'], `Außenposten Sicherung ${iso()}.json`, { type: 'application/json' }), u = URL.createObjectURL(datei);
  rette(); frageD.innerHTML = `<h2>Sicherung bereit</h2><p>${anz(belege.length)}, ${(datei.size / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB</p><a class="btn haupt voll" style="color:#fff;text-decoration:none" href="${u}" download="${datei.name}">Datei speichern</a><button class="btn voll">Schließen</button>`;
  frageD.showModal(); frageD.onclose = () => { rette(); setTimeout(() => URL.revokeObjectURL(u), 60000); }; frageD.querySelector('button').onclick = () => frageD.close();
  frageD.querySelector('a').onclick = () => { E.gesichert = iso(); sichere('einst', E); if ($('#letzte')) $('#letzte').textContent = 'Letzte Sicherung: ' + tag(E.gesichert); };
}
async function importiere(f) {
  try {
    const d = JSON.parse(await f.text()); if (d.app !== 'spesenbuch' || ![d.belege, d.reisen, d.versand].every(Array.isArray)) throw Error('Format');
    d.zeiten ??= []; d.berichte ??= []; d.urlaub ??= []; if (![d.zeiten, d.berichte, d.urlaub].every(Array.isArray) || !d.zeiten.every(z => ART[z.art] && /^\d{4}-\d\d-\d\d$/.test(z.datum) && /^\d\d:\d\d$/.test(z.von) && /^\d\d:\d\d$/.test(z.bis) && Number.isFinite(+z.pause || 0) && /^(\d{4}-\d\d-\d\d)?$/.test(z.nachgetragenAm || '')) || !d.urlaub.every(u => /^\d{4}-\d\d-\d\d$/.test(u.von) && /^\d{4}-\d\d-\d\d$/.test(u.bis) && Number.isFinite(u.tage)) || !d.berichte.every(b => b.felder && Array.isArray(b.themen))) throw Error('Format');
    d.zeiten.forEach(z => z.pause = +z.pause || 0); const papier = d.briefpapier ? alsPuffer(d.briefpapier) : briefpapier;
    if (![...d.belege, ...d.reisen, ...d.versand, ...d.zeiten, ...d.berichte, ...d.urlaub].every(x => /^[\w-]{1,40}$/.test(x.id))) throw Error('Kennung');
    const bs = d.belege.map(b => ({ ...b, seiten: b.seiten.map(alsPuffer) }));
    if (!await frage('Sicherung einspielen?', `${anz(bs.length)} aus der Datei ersetzen alle Belege, Reisen, Zeiten, Berichte und Urlaube auf diesem Gerät.`, 'Ersetzen', true)) return;
    await tx(STORES, s => { for (const [n, l] of [['belege', bs], ['reisen', d.reisen], ['versand', d.versand], ['zeiten', d.zeiten], ['berichte', d.berichte], ['urlaub', d.urlaub], ['einst', [{ ...E, ...d.einst, id: 'e' }, ...(papier ? [{ id: 'briefpapier', bild: papier }] : [])]]]) { s(n).clear(); l.forEach(o => s(n).put(o)); } });
    belege = bs; reisen = d.reisen; versand = d.versand; zeiten = d.zeiten; berichte = d.berichte; urlaub = d.urlaub; briefpapier = papier; E = { ...E, ...d.einst, id: 'e' }; migriere();
    if (dlg.open) dlg.close(); zeige(); toast('Sicherung eingespielt');
  } catch (e) { console.error(e); toast('Das ist keine gültige Sicherung. Es wurde nichts geändert.', 5000); }
}

/* ---------- Aktionen ---------- */
const nach = (l, id) => l.find(x => x.id === id);
const AKT = {
  ...C_AKT, ...A_AKT, ...U_AKT,
  zu: () => zurueck ? zurueck() : dlg.close(), einstellungen, senden, export: exportiere, importWahl: () => $('#import').click(),
  neu() {
    rette(); frageD.innerHTML = '<h2>Neuer Beleg</h2><button class="btn haupt voll">Foto aufnehmen</button><button class="btn voll">Bild oder PDF wählen</button><button class="btn voll">Abbrechen</button>';
    const [a, b, c] = frageD.querySelectorAll('button'); frageD.onclose = rette; a.onclick = () => { $('#kamera').click(); frageD.close(); }; b.onclick = () => { $('#datei').click(); frageD.close(); }; c.onclick = () => frageD.close(); frageD.showModal();
  },
  filter: id => { filter = id; zeige(); }, monat: id => { monat = id; zeige(); },
  async belegErstattet(id) { const b = nach(belege, id); b.erstattetAm = b.erstattetAm ? '' : iso(); await sichere('belege', b); belegForm(b); toast(b.erstattetAm ? 'Als erstattet gespeichert' : 'Wartet wieder auf Erstattung'); }, beleg: id => belegForm(nach(belege, id)), versandDetail: id => versandDetail(nach(versand, id)),
  async zuordnen(id) { const r = nach(reisen, id), l = belege.filter(b => !b.reiseId && status(b) === 'offen' && b.datum >= r.von && b.datum <= r.bis); l.forEach(b => b.reiseId = id); await tx(['belege'], s => l.forEach(b => s('belege').put(b))).catch(fehlerSpeichern); reiseDetail(r); },
  async belegLoeschen(id) { if (!await frage('Beleg löschen?', 'Bild und Angaben werden endgültig entfernt.', 'Löschen', true)) return; belege = belege.filter(b => b.id !== id); await tx(['belege'], s => s('belege').delete(id)).catch(fehlerSpeichern); dlg.close(); },
  async erstattung(id) { const l = belege.filter(b => b.versandId === id), rest = l.filter(b => !b.erstattetAm), ziel = rest.length ? iso() : ''; (rest.length ? rest : l).forEach(b => b.erstattetAm = ziel); await tx(['belege'], s => l.forEach(b => s('belege').put(b))).catch(fehlerSpeichern); dlg.close(); toast(ziel ? 'Als erstattet gespeichert' : 'Wartet wieder auf Erstattung'); },
  async versandZurueck(id) {
    if (!await frage('Versand zurücknehmen?', 'Die Belege gelten dann wieder als nicht versendet. Eine schon abgeschickte E-Mail bleibt beim Empfänger.', 'Zurücknehmen', true)) return;
    const l = belege.filter(b => b.versandId === id); l.forEach(b => b.versandId = ''); versand = versand.filter(v => v.id !== id);
    await tx(['belege', 'versand'], s => { l.forEach(b => s('belege').put(b)); s('versand').delete(id); }).catch(fehlerSpeichern); dlg.close();
  }
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act],[data-tab]'); if (!b) return;
  if (b.dataset.tab) { tab = b.dataset.tab; zeige(); scrollTo(0, 0); } else AKT[b.dataset.act](b.dataset.id);
});
for (const id of ['kamera', 'datei', 'import', 'papier']) $('#' + id).onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) id === 'import' ? importiere(f) : id === 'papier' ? ladePapier(f) : erfasse(f); };

/* ---------- Beispieldaten nur für die Vorschau ---------- */
async function beispiele() {
  E = { ...E, name: 'Mara Krüger', kuerzel: 'MK', email: 'buchhaltung@example.com', saetze: [{ ab: '0000-00', satz: 1500 }], urlaub: { [apJahr(heuteM())]: { anspruch: 30, uebertrag: 2 } } };
  const mo = d => { while (new Date(d + 'T12:00').getDay() !== 1) d = tagPlus(d, 1); return d; }, u1 = mo(plus(-68)), u2 = mo(plus(5)), u3 = mo(plus(95));
  urlaub = [['u1', u1, 4, 'Herbsturlaub'], ['u2', u2, 4, 'Skiurlaub'], ['u3', u3, 11, 'Osterurlaub']].map(([id, von, n, notiz]) => ({ id, von, bis: tagPlus(von, n), notiz, eigen: false, tage: arbeitstage(von, tagPlus(von, n)).n }));
  reisen = [['r1', 'Müller Logistik', 'Hamburg', -9, -7, 'Go-Live'], ['r2', 'Berger Transporte', 'München', -40, -37, 'Workshop'], ['r3', 'Berger Transporte', 'Ulm', -1, 1, 'Schulung Disposition'], ['r4', 'Zentrale', 'Kempten', -20, -18, 'Teamtreffen', 'intern']].map(([id, kunde, ort, a, b, grund, typ = 'extern']) => ({ id, typ, kunde, ort, name: kunde + ', ' + ort, von: plus(a), vorVon: plus(a + 1), vorBis: plus(b), bis: plus(b), grund }));
  zeiten = [['r1', 'anreise', -9, '13:00', '18:30', 0], ['r1', 'vorort', -8, '08:00', '16:30', 30], ['r1', 'vorort', -7, '08:00', '13:00', 0], ['r1', 'abreise', -7, '13:30', '19:00', 15], ['r3', 'anreise', -1, '15:00', '17:10', 0], ['r2', 'anreise', -40, '14:00', '17:30', 0], ['r2', 'vorort', -39, '08:30', '17:00', 45], ['r2', 'vorort', -38, '08:30', '17:00', 45], ['r2', 'vorort', -37, '08:30', '12:30', 0], ['r2', 'abreise', -37, '13:00', '16:30', 0], ['r4', 'anreise', -20, '16:00', '18:00', 0], ['r4', 'vorort', -19, '09:00', '16:00', 60], ['r4', 'vorort', -18, '09:00', '12:00', 0], ['r4', 'abreise', -18, '12:30', '14:30', 0]].map(([reiseId, art, d, von, bis, pause], i) => ({ id: 'z' + i, reiseId, art, datum: plus(d), von, bis, pause, notiz: '', nachgetragenAm: d < -30 ? plus(-30) : '' }));
  versand = [{ id: 'v1', datum: plus(-34), empfaenger: E.email }, { id: 'v2', datum: plus(-28), empfaenger: E.email }, { id: 'v3', datum: plus(-60), empfaenger: E.email }, { id: 'v4', datum: plus(-70), empfaenger: E.email }];
  const roh = [['Hotel Hafenblick', 23800, -7, 'Hotel', 'r1', ''], ['Taxi Nord', 2460, -9, 'Bahn, Flug, Taxi', 'r1', ''], ['Restaurant Elbufer', 8740, -8, 'Essen, Bewirtung', 'r1', ''], ['Parkhaus City', 1800, -2, 'Tanken, Parken', '', ''], ['Bahnfahrt München', 13990, -40, 'Bahn, Flug, Taxi', 'r2', 'v1'], ['Hotel Isartor', 41700, -37, 'Hotel', 'r2', 'v2'], ['Bürobedarf Lang', 3215, -62, 'Material', '', 'v3'], ['Bahnfahrt Ulm', 6480, -75, 'Bahn, Flug, Taxi', '', 'v4']];
  belege = [];
  for (const [i, [haendler, betrag, d, kategorie, reiseId, versandId]] of roh.entries()) {
    const c = cv(620, 860), x = c.getContext('2d'), datum = plus(d); x.fillStyle = '#fff'; x.fillRect(0, 0, 620, 860); x.fillStyle = '#222'; x.textAlign = 'center';
    x.font = '500 42px Ubuntu,sans-serif'; x.fillText(haendler, 310, 90); x.font = '28px Roboto Mono,monospace'; x.fillText('Datum ' + tag(datum), 310, 160); x.fillText('- - - - - - - - - - - - - - - -', 310, 220);
    x.textAlign = 'left'; x.fillText(kategorie, 50, 300); x.fillText('Netto', 50, 420); x.fillText('MwSt 19 %', 50, 470); x.textAlign = 'right'; const n = Math.round(betrag / 1.19); x.fillText(geld(betrag), 570, 300); x.fillText(geld(n), 570, 420); x.fillText(geld(betrag - n), 570, 470);
    x.font = '500 44px Roboto Mono,monospace'; x.fillText(geld(betrag), 570, 580); x.textAlign = 'left'; x.fillText('SUMME', 50, 580); x.font = '26px Roboto Mono,monospace'; x.fillText('Vielen Dank!', 50, 720);
    belege.push({ id: 'b' + i, angelegt: i, haendler, betrag, datum, kategorie, reiseId, versandId, monat: monatPlus([1, 1, 2, 2, 0, 0, 0, 0][i]), erstattetAm: versandId === 'v3' ? iso() : versandId === 'v4' ? monatPlus(-1) + '-12' : '', grund: versandId && !reiseId ? 'Material für Workshop' : '', kuerzel: '', notiz: '', thumb: miniatur(c), seiten: [await (await toBlob(c)).arrayBuffer()] });
  }
}
(async () => {
  try {
    DB = await oeffne(); [belege, reisen, versand, zeiten, berichte, urlaub] = await Promise.all(['belege', 'reisen', 'versand', 'zeiten', 'berichte', 'urlaub'].map(alle)); const einst = await alle('einst'); Object.assign(E, einst.find(x => x.id === 'e')); briefpapier = einst.find(x => x.id === 'briefpapier')?.bild || null; migriere();
    // Fotos aus älteren Versionen (Blob) in das haltbare Format umwandeln
    for (const b of belege) if (b.seiten.some(s => s instanceof Blob)) try { b.seiten = await Promise.all(b.seiten.map(async s => s instanceof Blob ? s.arrayBuffer() : s)); await sichere('belege', b); } catch (e) { console.warn('Bild nicht lesbar', b.id, e); }
  } catch (e) { console.error(e); if (!VORSCHAU) toast('Kein Speicherzugriff. Bitte nicht im privaten Modus öffnen.', 15000); }
  if (VORSCHAU) { $('#demo').hidden = false; if (!belege.length) { await document.fonts.load('500 40px Ubuntu').catch(() => { }); await beispiele(); await tx(STORES, s => { zeiten.forEach(o => s('zeiten').put(o)); urlaub.forEach(o => s('urlaub').put(o)); belege.forEach(o => s('belege').put(o)); reisen.forEach(o => s('reisen').put(o)); versand.forEach(o => s('versand').put(o)); s('einst').put(E); }).catch(console.error); } }
  else { navigator.storage?.persist?.().catch(() => { }); if (navigator.serviceWorker) {
    const hatte = !!navigator.serviceWorker.controller; navigator.serviceWorker.register('sw.js').catch(console.error);
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hatte && !dlg.open && !frageD.open) location.reload(); });
  } }
  zeige();
})();
