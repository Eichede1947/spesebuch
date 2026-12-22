'use strict';
const VERSION = 5;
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
const oeffne = () => new Promise((ok, no) => {
  const r = indexedDB.open(VORSCHAU ? 'spesen-vorschau' : 'spesen', 1);
  r.onupgradeneeded = () => ['belege', 'reisen', 'versand', 'einst'].forEach(n => r.result.createObjectStore(n, { keyPath: 'id' }));
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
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
let tab = 'uebersicht', filter = 'alle', monat = '';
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
  reisen() {
    const l = [...reisen].sort((a, b) => (b.von || '').localeCompare(a.von || ''));
    return `${l.length ? `<ul style="padding-top:8px">${l.map(r => { const bs = belege.filter(b => b.reiseId === r.id), o = bs.filter(b => status(b) === 'offen').length; return `<li><button class="zeile" data-act="reiseDetail" data-id="${esc(r.id)}"><span><b>${esc(r.name)}</b><small>${r.von ? tag(r.von) + (r.bis && r.bis !== r.von ? ' bis ' + tag(r.bis) : '') : 'Ohne Zeitraum'}</small><small>${esc(r.grund)}</small></span><span class="betrag">${geld(summe(bs))}<small style="display:block">${anz(bs.length)}${o ? `, ${o} offen` : ''}</small></span></button></li>`; }).join('')}</ul>` : leer('Noch keine Reisen', 'Lege eine Reise mit Zeitraum und Grund an. Neue Belege werden dann über das Datum zugeordnet.')}
      <button class="btn haupt voll" data-act="reiseForm">Reise anlegen</button>`;
  },
  versand() {
    const n = belege.filter(b => status(b) === 'offen' && !fehlt(b).length), l = [...versand].sort((a, b) => b.datum.localeCompare(a.datum));
    return `<div class="hinweis" style="margin-top:18px"><h3>${n.length ? anz(n.length) + ' bereit, ' + geld(summe(n)) : 'Nichts zu versenden'}</h3>${n.length ? '<button class="btn haupt voll" data-act="senden">Belege versenden</button>' : '<p>Belege mit Betrag, Datum, Grund und Kürzel kannst du hier versenden.</p>'}</div>
      <h2>Versendet</h2>${l.length ? `<ul>${l.map(vZeile).join('')}</ul>` : '<p style="color:var(--t3)">Noch nichts versendet.</p>'}`;
  }
};
function zeige() {
  $('#avatar').textContent = E.kuerzel.slice(0, 3); $('#avatar').hidden = !E.kuerzel;
  $('#titel').textContent = { uebersicht: 'Spesenbuch', belege: 'Belege', reisen: 'Reisen', versand: 'Versand' }[tab];
  document.querySelectorAll('nav [data-tab]').forEach(b => b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  const links = $('.monate')?.scrollLeft; $('#main').innerHTML = ANSICHT[tab]();
  const leiste = $('.monate'); if (leiste) leiste.scrollLeft = links ?? Math.max(0, (leiste.querySelector(`[aria-label^="${monatName(heuteM())}"]`)?.offsetLeft || 0) - leiste.offsetLeft - 70);
}

/* ---------- Dialoge ---------- */
const dlg = $('#dlg'), frageD = $('#frage');
let bildUrls = [], nachSchliessen;
function oeffneDlg(titel, inhalt, knopf = 'Fertig') {
  bildUrls.forEach(u => URL.revokeObjectURL(u)); bildUrls = []; nachSchliessen = null;
  dlg.innerHTML = `<div class="kopf"><h2>${esc(titel)}</h2><button class="btn" data-act="zu">${knopf}</button></div><div class="inhalt">${inhalt}</div>`;
  if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
}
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

/* ---------- Reisen ---------- */
function reiseForm(r, danach, datum = '') {
  rette(); oeffneDlg(r ? 'Reise bearbeiten' : 'Neue Reise', `<form id="rf">${feld('rname', 'Name', r?.name, 'text', 'required placeholder="z. B. Hamburg, Kunde Müller"')}<div class="zwei">${feld('rvon', 'Von', r?.von ?? datum, 'date')}${feld('rbis', 'Bis', r?.bis ?? datum, 'date')}</div>${feld('rgrund', 'Grund der Reise', r?.grund, 'text', 'placeholder="z. B. Besuch Kunde Müller"')}<p style="color:var(--t3);margin-top:6px">Der Grund gilt für alle Belege der Reise, die keinen eigenen haben.</p><button class="btn haupt voll">Speichern</button></form>`, 'Abbrechen');
  delete dlg.dataset.beleg; nachSchliessen = () => danach && setTimeout(danach);
  $('#rf').onsubmit = async ev => {
    ev.preventDefault(); let von = $('#rvon').value, bis = $('#rbis').value;
    if (von && bis && bis < von) return toast('Das Ende liegt vor dem Beginn.');
    const n = Object.assign(r || { id: neueId() }, { name: $('#rname').value.trim(), von: von || bis, bis: bis || von, grund: $('#rgrund').value.trim() });
    if (!n.name) return toast('Bitte einen Namen eingeben.');
    if (!r) reisen.push(n); await sichere('reisen', n);
    nachSchliessen = null; danach ? danach(n) : reiseDetail(n);
  };
}
function reiseDetail(r) {
  const l = belege.filter(b => b.reiseId === r.id).sort(nachDatum), bereit = l.filter(b => status(b) === 'offen' && !fehlt(b).length);
  const frei = belege.filter(b => !b.reiseId && status(b) === 'offen' && b.datum && r.von && b.datum >= r.von && b.datum <= r.bis);
  rette(); oeffneDlg(r.name, `<p style="padding-top:10px">${r.von ? tag(r.von) + ' bis ' + tag(r.bis) : 'Ohne Zeitraum'}${r.grund ? '<br>' + esc(r.grund) : ''}</p><h2>${anz(l.length)}, ${geld(summe(l))}</h2>${l.some(b => status(b) !== 'erstattet') ? monatWahl('rmonat', l.filter(b => status(b) !== 'erstattet')) + '<p style="color:var(--t3);margin:6px 0">Gilt für alle Belege der Reise, die noch nicht erstattet sind.</p>' : ''}<ul>${l.map(zeile).join('')}</ul>
    ${frei.length ? `<button class="btn voll" data-act="zuordnen" data-id="${esc(r.id)}">${anz(frei.length)} aus dem Zeitraum zuordnen</button>` : ''}
    ${bereit.length ? `<button class="btn haupt voll" data-act="senden" data-id="${esc(r.id)}">${anz(bereit.length)} versenden</button>` : ''}
    <div class="reihe"><button class="btn" data-act="reiseForm" data-id="${esc(r.id)}">Bearbeiten</button><button class="btn rot" data-act="reiseLoeschen" data-id="${esc(r.id)}">Löschen</button></div>`);
  delete dlg.dataset.beleg;
  if ($('#rmonat')) $('#rmonat').onchange = async ev => { if (!ev.target.value) return; await setzeMonat(l.filter(b => status(b) !== 'erstattet'), ev.target.value); reiseDetail(r); toast('Erstattungsmonat geändert'); };
}

/* ---------- Versand ---------- */
function senden(reiseId) {
  const l = belege.filter(b => status(b) === 'offen' && !fehlt(b).length && (!reiseId || b.reiseId === reiseId)).sort((a, b) => a.datum.localeCompare(b.datum));
  rette(); oeffneDlg('Belege versenden', `<form id="sf" novalidate>${l.map(b => `<label class="check"><input type="checkbox" name="b" value="${esc(b.id)}" checked><span>${esc(b.haendler || 'Beleg')}<small>${tag(b.datum)}${reise(b) ? ' · ' + esc(reise(b).name) : ''}</small></span><span class="betrag">${geld(b.betrag)}</span></label>`).join('')}
    <h2 id="sgesamt"></h2>${feld('sempf', 'E-Mail der Buchhaltung', E.email, 'email', 'required autocomplete="email"')}${monatWahl('smonat', l)}
    <label class="check"><input type="checkbox" id="suebersicht"><span>Übersicht beilegen<small>Zusätzliche Datei mit Liste und Summe</small></span></label><p class="hinweis rot" id="sfehler" role="alert" hidden></p><button class="btn haupt voll" id="sbau">Dateien erstellen</button></form>`, 'Abbrechen');
  delete dlg.dataset.beleg;
  const wahl = () => l.filter(b => $(`#sf input[value="${b.id}"]`).checked), neu = () => { const w = wahl(); $('#sgesamt').textContent = `${anz(w.length)}, ${geld(summe(w))}`; $('#sbau').disabled = !w.length; };
  neu(); $('#sf').onchange = async ev => { neu(); if (ev.target.id === 'smonat' && ev.target.value) { await setzeMonat(wahl(), ev.target.value); toast('Monat für die gewählten Belege gesetzt'); } };
  $('#sf').onsubmit = async ev => {
    ev.preventDefault(); $('#sfehler').hidden = true; const w = wahl(), empf = $('#sempf').value.trim(), k = $('#sbau');
    if (!/^\S+@\S+\.\S+$/.test(empf)) { $('#sfehler').textContent = 'Bitte gib die E-Mail-Adresse der Buchhaltung ein.'; $('#sfehler').hidden = false; return $('#sempf').focus(); }
    k.disabled = true; k.textContent = 'Dateien werden erstellt …'; let gerade = '';
    try {
      if (!E.email) { E.email = empf; sichere('einst', E); }
      const dateien = [], namen = new Set();
      const dazu = (blob, name) => { let n = name, i = 2; while (namen.has(n.toLowerCase())) n = `${name} ${i++}`; namen.add(n.toLowerCase()); dateien.push(new File([blob], n + '.pdf', { type: 'application/pdf' })); };
      if ($('#suebersicht').checked) {
        const g = new Map(); let nr = 0;
        for (const b of w) { if (!g.has(b.reiseId)) g.set(b.reiseId, { name: reise(b)?.name || 'Ohne Reise', l: [] }); g.get(b.reiseId).l.push(b); }
        gerade = 'Übersicht'; dazu(await uebersichtPdf({ titel: E.titel, kopf: [E.name && ['Name', E.name], ['Kürzel', E.kuerzel || kuerzel(w[0])], ['Datum', tag(iso())]].filter(Boolean), summe: geld(summe(w)), gruppen: [...g.values()].map(x => ({ name: x.name, summe: geld(summe(x.l)), zeilen: x.l.map(b => ({ nr: ++nr, datum: tag(b.datum), haendler: b.haendler || '-', grund: grund(b), betrag: geld(b.betrag) })) })) }), `${iso()} Übersicht`);
      }
      for (const [i, b] of w.entries()) {
        k.textContent = `Beleg ${i + 1} von ${w.length} …`; gerade = `${b.haendler || 'Beleg'} vom ${tag(b.datum)}`;
        dazu(await belegPdf({ titel: `${b.haendler || 'Beleg'}, ${tag(b.datum)}, ${geld(b.betrag)}`, seiten: b.seiten, vermerk: vermerk(b) }), `${b.datum} ${(b.haendler || 'Beleg').replace(/[^\p{L}\p{N} _-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40)} ${(b.betrag / 100).toFixed(2)} ${E.waehrung === 'CHF' ? 'CHF' : 'EUR'}`);
      }
      if (dlg.open && $('#sbau') === k) uebergabe(w, empf, dateien);
    } catch (e) { console.error(e); k.disabled = false; k.textContent = 'Dateien erstellen'; if ($('#sfehler')) { $('#sfehler').textContent = `Fehler bei „${gerade}“: ${e?.message || e}. Nimm den Haken dort heraus und versuche es noch einmal.`; $('#sfehler').hidden = false; } }
  };
}
const JE_MAIL = 10; // Chrome auf Android teilt höchstens 10 Dateien auf einmal
let dateiUrls = [];
function uebergabe(w, empf, dateien) {
  dateiUrls.forEach(u => URL.revokeObjectURL(u)); dateiUrls = dateien.map(d => URL.createObjectURL(d));
  const betreff = `${E.titel} ${E.name || E.kuerzel || kuerzel(w[0])}, ${geld(summe(w))}`;
  const text = `Guten Tag,\n\nanbei meine Spesen, jeder Beleg als eigene Datei:\n\n${w.map(b => `- ${tag(b.datum)}, ${b.haendler || 'Beleg'}, ${grund(b)}: ${geld(b.betrag)}`).join('\n')}\n\nGesamt: ${geld(summe(w))}\n\nViele Grüße${E.name ? '\n' + E.name : ''}`;
  const felder = an => an + encodeURIComponent(empf).replace('%40', '@') + (an ? '&' : '?') + 'subject=' + encodeURIComponent(betreff) + '&body=' + encodeURIComponent(text.replace(/\n/g, '\r\n'));
  const pakete = []; for (let i = 0; i < dateien.length; i += JE_MAIL) pakete.push(dateien.slice(i, i + JE_MAIL));
  const kann = !!navigator.canShare?.({ files: pakete[0] }), n = dateien.length, stueck = x => x === 1 ? '1 Datei' : x + ' Dateien';
  rette(); oeffneDlg('Mit Outlook senden', `<p style="padding-top:12px"><b>${anz(w.length)}, ${geld(summe(w))}</b><br>${stueck(n)}, ${(dateien.reduce((s, d) => s + d.size, 0) / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB</p>
    ${VORSCHAU && self !== top ? '<p class="hinweis">In der Vorschau lässt sich nichts versenden. In der installierten App öffnet sich hier Outlook.</p>' : ''}
    <p style="margin-top:10px">An <b>${esc(empf)}</b></p>
    ${kann ? pakete.map((p, i) => `<button class="btn cta voll" data-paket="${i}">${pakete.length > 1 ? `Mail ${i + 1} von ${pakete.length}: ` : ''}${stueck(p.length)} an Outlook übergeben</button>`).join('') + `<p style="color:var(--t3);margin-top:6px">Wähle im Teilen-Menü Outlook. Fehlt es dort, tippe am Ende der App-Reihe auf „Mehr“. Jeder Beleg hängt als eigenes PDF an der Mail. Adresse, Betreff und Text kannst du hier kopieren und in Outlook einfügen.${pakete.length > 1 ? ' Mehr als 10 Dateien passen nicht in eine Übergabe, deshalb sind es mehrere Mails.' : ''}</p>` : ''}
    <div class="reihe" style="flex-wrap:nowrap"><button class="btn" data-kopie="an">Adresse</button><button class="btn" data-kopie="betreff">Betreff</button><button class="btn" data-kopie="text">Text</button></div>
    <h2>${kann ? 'Andere Möglichkeit' : 'Dateien'}</h2><p style="color:var(--t3);margin-bottom:8px">Tippe auf jede Datei, um sie zu speichern. Outlook öffnet dann eine Mail mit Empfänger, Betreff und Text, dort hängst du die Dateien an.</p>
    <ul>${dateien.map((d, i) => `<li><a class="zeile" style="color:inherit;text-decoration:none" href="${dateiUrls[i]}" download="${esc(d.name)}"><span>${esc(d.name)}</span><span class="betrag"><small>Speichern</small></span></a></li>`).join('')}</ul>
    <a class="btn voll" style="text-decoration:none" id="outlook" href="ms-outlook://compose?${esc(felder('to='))}">Outlook öffnen</a>
    ${kann ? '' : `<a class="btn voll" style="text-decoration:none" id="mail" href="mailto:${esc(felder(''))}">Anderes Mailprogramm öffnen</a>`}
    <h2>${pakete.length > 1 && kann ? 'Alle Mails abgeschickt?' : 'E-Mail abgeschickt?'}</h2><p style="color:var(--t3)">Erst dann zählen die Belege als versendet.</p><button class="btn voll" id="fix">Als versendet markieren</button>`, 'Abbrechen');
  // Meldet sich Outlook nicht, bleibt die Seite sichtbar.
  $('#outlook').onclick = () => { let weg = false; const f = () => weg = true; document.addEventListener('visibilitychange', f, { once: true }); window.addEventListener('blur', f, { once: true }); setTimeout(() => { if (!weg) toast('Outlook hat sich nicht geöffnet. Ist die App installiert?', 5000); }, 2500); };
  const iphone = /iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1), weg = new Set();
  dlg.querySelectorAll('[data-kopie]').forEach(k => k.onclick = () => navigator.clipboard.writeText({ an: empf, betreff, text }[k.dataset.kopie]).then(() => toast('Kopiert'), () => toast('Kopieren nicht möglich')));
  dlg.querySelectorAll('[data-paket]').forEach(k => k.onclick = () => {
    const i = +k.dataset.paket, titel = betreff + (pakete.length > 1 ? ` (${i + 1}/${pakete.length})` : '');
    // Auf dem iPhone nur die Dateien übergeben, damit zusätzlicher Text die Anhänge nicht verdrängt.
    navigator.share(iphone ? { files: pakete[i] } : { files: pakete[i], title: titel, text }).then(() => { weg.add(i); k.classList.remove('cta'); if (weg.size === pakete.length) $('#fix')?.classList.add('haupt'); }, e => { if (e.name !== 'AbortError') toast(`Teilen nicht möglich (${e.name}). Bitte die Dateien einzeln speichern und anhängen.`, 6000); });
  });
  $('#fix').onclick = async () => {
    const v = { id: neueId(), datum: iso(), empfaenger: empf };
    try {
      await tx(['belege', 'versand'], s => { s('versand').put(v); w.forEach(b => s('belege').put({ ...b, versandId: v.id, grund: grund(b), kuerzel: kuerzel(b) })); });
      versand.push(v); w.forEach(b => Object.assign(b, { grund: grund(b), kuerzel: kuerzel(b), versandId: v.id }));
      tab = 'versand'; dlg.close(); toast('Als versendet gespeichert');
    } catch (e) { fehlerSpeichern(e); }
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
  rette(); oeffneDlg('Einstellungen', `<form id="ef" onsubmit="return false">${feld('name', 'Dein Name', E.name, 'text', 'autocomplete="name"')}${feld('kuerzel', 'Kürzel', E.kuerzel, 'text', 'maxlength="10"')}${feld('email', 'E-Mail der Buchhaltung', E.email, 'email')}${feld('titel', 'Überschrift des Vermerks', E.titel)}<div class="zwei">${'<label>Erstattung meist<select id="versatz">' + ['Im selben Monat', 'Im Folgemonat', 'Nach 2 Monaten', 'Nach 3 Monaten'].map((t, i) => `<option value="${i}" ${i === +E.versatz ? 'selected' : ''}>${t}</option>`).join('') + '</select></label>'}<label>Währung<select id="waehrung"><option ${E.waehrung === 'EUR' ? 'selected' : ''}>EUR</option><option ${E.waehrung === 'CHF' ? 'selected' : ''}>CHF</option></select></label></div></form>
    <h2>Datensicherung</h2><p>Deine Belege liegen nur auf diesem Handy. Sichere sie regelmäßig, zum Beispiel in deine Cloud.</p><p style="color:var(--t3);margin-top:6px" id="letzte">${E.gesichert ? 'Letzte Sicherung: ' + tag(E.gesichert) : 'Noch nie gesichert'}</p><div class="reihe"><button class="btn" data-act="export">Sichern</button><button class="btn" data-act="importWahl">Wiederherstellen</button></div><p class="hinweis rot" id="vfehlt" hidden>Im Repository fehlt der Ordner „vendor“ oder ein Teil davon. Ohne ihn funktionieren Texterkennung und PDF-Import nicht.</p><p style="color:var(--t3);margin-top:22px">Spesenbuch Version ${VERSION}</p>`);
  if (!VORSCHAU) Promise.all(['tesseract.min.js', 'worker.min.js', 'tesseract-core-simd-lstm.wasm.js', 'deu.traineddata.gz', 'pdf.min.js', 'jspdf.umd.min.js'].map(f => fetch('vendor/' + f, { method: 'HEAD' }))).then(a => { if ($('#vfehlt')) $('#vfehlt').hidden = !a.some(x => x.status === 404); }, () => { });
  delete dlg.dataset.beleg;
  $('#ef').oninput = ev => { const k = ev.target.id; E[k] = k === 'versatz' ? +ev.target.value : ev.target.value; sichere('einst', E); };
}
const alsPuffer = t => { if (!/^data:image\/\w+;base64,/.test(t)) throw Error('Bild'); return Uint8Array.from(atob(t.split(',')[1]), c => c.charCodeAt(0)).buffer; };
async function exportiere() {
  toast('Sicherung wird erstellt …', 9000);
  const teile = ['{"app":"spesenbuch","version":1,"einst":' + JSON.stringify(E) + ',"reisen":' + JSON.stringify(reisen) + ',"versand":' + JSON.stringify(versand) + ',"belege":['];
  for (const [i, b] of belege.entries()) teile.push((i ? ',' : '') + JSON.stringify({ ...b, seiten: await Promise.all(b.seiten.map(alsText)) }));
  const datei = new File([...teile, ']}'], `Spesenbuch Sicherung ${iso()}.json`, { type: 'application/json' }), u = URL.createObjectURL(datei);
  rette(); frageD.innerHTML = `<h2>Sicherung bereit</h2><p>${anz(belege.length)}, ${(datei.size / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB</p><a class="btn haupt voll" style="color:#fff;text-decoration:none" href="${u}" download="${datei.name}">Datei speichern</a><button class="btn voll">Schließen</button>`;
  frageD.showModal(); frageD.onclose = () => { rette(); setTimeout(() => URL.revokeObjectURL(u), 60000); }; frageD.querySelector('button').onclick = () => frageD.close();
  frageD.querySelector('a').onclick = () => { E.gesichert = iso(); sichere('einst', E); if ($('#letzte')) $('#letzte').textContent = 'Letzte Sicherung: ' + tag(E.gesichert); };
}
async function importiere(f) {
  try {
    const d = JSON.parse(await f.text()); if (d.app !== 'spesenbuch' || ![d.belege, d.reisen, d.versand].every(Array.isArray)) throw Error('Format');
    if (![...d.belege, ...d.reisen, ...d.versand].every(x => /^[\w-]{1,40}$/.test(x.id))) throw Error('Kennung');
    const bs = d.belege.map(b => ({ ...b, seiten: b.seiten.map(alsPuffer) }));
    if (!await frage('Sicherung einspielen?', `${anz(bs.length)} aus der Datei ersetzen alle ${belege.length} Belege auf diesem Gerät.`, 'Ersetzen', true)) return;
    await tx(['belege', 'reisen', 'versand', 'einst'], s => { for (const [n, l] of [['belege', bs], ['reisen', d.reisen], ['versand', d.versand], ['einst', [{ ...E, ...d.einst, id: 'e' }]]]) { s(n).clear(); l.forEach(o => s(n).put(o)); } });
    belege = bs; reisen = d.reisen; versand = d.versand; E = { ...E, ...d.einst, id: 'e' }; migriere();
    if (dlg.open) dlg.close(); zeige(); toast('Sicherung eingespielt');
  } catch (e) { console.error(e); toast('Das ist keine gültige Sicherung. Es wurde nichts geändert.', 5000); }
}

/* ---------- Aktionen ---------- */
const nach = (l, id) => l.find(x => x.id === id);
const AKT = {
  zu: () => dlg.close(), einstellungen, senden, export: exportiere, importWahl: () => $('#import').click(),
  neu() {
    rette(); frageD.innerHTML = '<h2>Neuer Beleg</h2><button class="btn haupt voll">Foto aufnehmen</button><button class="btn voll">Bild oder PDF wählen</button><button class="btn voll">Abbrechen</button>';
    const [a, b, c] = frageD.querySelectorAll('button'); frageD.onclose = rette; a.onclick = () => { $('#kamera').click(); frageD.close(); }; b.onclick = () => { $('#datei').click(); frageD.close(); }; c.onclick = () => frageD.close(); frageD.showModal();
  },
  filter: id => { filter = id; zeige(); }, monat: id => { monat = id; zeige(); },
  async belegErstattet(id) { const b = nach(belege, id); b.erstattetAm = b.erstattetAm ? '' : iso(); await sichere('belege', b); belegForm(b); toast(b.erstattetAm ? 'Als erstattet gespeichert' : 'Wartet wieder auf Erstattung'); }, beleg: id => belegForm(nach(belege, id)), reiseDetail: id => reiseDetail(nach(reisen, id)), versandDetail: id => versandDetail(nach(versand, id)),
  reiseForm: id => reiseForm(nach(reisen, id)),
  async zuordnen(id) { const r = nach(reisen, id), l = belege.filter(b => !b.reiseId && status(b) === 'offen' && b.datum >= r.von && b.datum <= r.bis); l.forEach(b => b.reiseId = id); await tx(['belege'], s => l.forEach(b => s('belege').put(b))).catch(fehlerSpeichern); reiseDetail(r); },
  async belegLoeschen(id) { if (!await frage('Beleg löschen?', 'Bild und Angaben werden endgültig entfernt.', 'Löschen', true)) return; belege = belege.filter(b => b.id !== id); await tx(['belege'], s => s('belege').delete(id)).catch(fehlerSpeichern); dlg.close(); },
  async reiseLoeschen(id) {
    if (!await frage('Reise löschen?', 'Die Belege bleiben erhalten, sind dann aber keiner Reise zugeordnet.', 'Löschen', true)) return;
    const l = belege.filter(b => b.reiseId === id); l.forEach(b => b.reiseId = ''); reisen = reisen.filter(r => r.id !== id);
    await tx(['belege', 'reisen'], s => { l.forEach(b => s('belege').put(b)); s('reisen').delete(id); }).catch(fehlerSpeichern); dlg.close();
  },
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
for (const id of ['kamera', 'datei', 'import']) $('#' + id).onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) id === 'import' ? importiere(f) : erfasse(f); };

/* ---------- Beispieldaten nur für die Vorschau ---------- */
async function beispiele() {
  E = { ...E, name: 'Mara Krüger', kuerzel: 'MK', email: 'buchhaltung@example.com' };
  reisen = [{ id: 'r1', name: 'Hamburg, Kunde Müller', von: plus(-9), bis: plus(-7), grund: 'Besuch Kunde Müller' }, { id: 'r2', name: 'München, Messe', von: plus(-40), bis: plus(-37), grund: 'Messebesuch' }];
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
    DB = await oeffne(); [belege, reisen, versand] = await Promise.all(['belege', 'reisen', 'versand'].map(alle)); Object.assign(E, (await alle('einst'))[0]); migriere();
    // Fotos aus älteren Versionen (Blob) in das haltbare Format umwandeln
    for (const b of belege) if (b.seiten.some(s => s instanceof Blob)) try { b.seiten = await Promise.all(b.seiten.map(async s => s instanceof Blob ? s.arrayBuffer() : s)); await sichere('belege', b); } catch (e) { console.warn('Bild nicht lesbar', b.id, e); }
  } catch (e) { console.error(e); if (!VORSCHAU) toast('Kein Speicherzugriff. Bitte nicht im privaten Modus öffnen.', 15000); }
  if (VORSCHAU) { $('#demo').hidden = false; if (!belege.length) { await document.fonts.load('500 40px Ubuntu').catch(() => { }); await beispiele(); await tx(['belege', 'reisen', 'versand', 'einst'], s => { belege.forEach(o => s('belege').put(o)); reisen.forEach(o => s('reisen').put(o)); versand.forEach(o => s('versand').put(o)); s('einst').put(E); }).catch(console.error); } }
  else { navigator.storage?.persist?.().catch(() => { }); if (navigator.serviceWorker) {
    const hatte = !!navigator.serviceWorker.controller; navigator.serviceWorker.register('sw.js').catch(console.error);
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hatte && !dlg.open && !frageD.open) location.reload(); });
  } }
  zeige();
})();
