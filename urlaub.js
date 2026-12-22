'use strict';
/* Urlaubsverwaltung. Das Urlaubsjahr läuft wie die Prämie vom 1. Oktober bis 30. September (apJahr, apText in auswertung.js). */
let urlaub = [], uJahr = null;
const LAENDER = { BW: 'Baden-Württemberg', BY: 'Bayern', BE: 'Berlin', BB: 'Brandenburg', HB: 'Bremen', HH: 'Hamburg', HE: 'Hessen', MV: 'Mecklenburg-Vorpommern', NI: 'Niedersachsen', NW: 'Nordrhein-Westfalen', RP: 'Rheinland-Pfalz', SL: 'Saarland', SN: 'Sachsen', ST: 'Sachsen-Anhalt', SH: 'Schleswig-Holstein', TH: 'Thüringen' };
const uLand = () => LAENDER[E.land] ? E.land : 'BY';
const zahlTage = n => (Math.round(n * 100) / 100).toLocaleString('de-DE', { maximumFractionDigits: 2 });
const uTage = n => zahlTage(n) + (n === 1 ? ' Tag' : ' Tage');
const parseTage = s => { const t = String(s ?? '').trim().replace(',', '.'); return /^\d{1,3}(\.\d{1,2})?$/.test(t) ? +t : null; };
const ostern = j => { const a = j % 19, b = j / 100 | 0, c = j % 100, d = b >> 2, e = b % 4, g = (8 * b + 13) / 25 | 0, h = (19 * a + b - d - g + 15) % 30, i = c >> 2, k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = (a + 11 * h + 22 * l) / 451 | 0, n = h + l - 7 * m + 114; return `${j}-${String(n / 31 | 0).padStart(2, 0)}-${String(n % 31 + 1).padStart(2, 0)}`; };
const ftSpeicher = {};
function feiertage(j, land = uLand()) {
  return ftSpeicher[j + land] ??= (() => {
    const o = ostern(j), f = { [`${j}-01-01`]: 'Neujahr', [tagPlus(o, -2)]: 'Karfreitag', [tagPlus(o, 1)]: 'Ostermontag', [`${j}-05-01`]: 'Tag der Arbeit', [tagPlus(o, 39)]: 'Christi Himmelfahrt', [tagPlus(o, 50)]: 'Pfingstmontag', [`${j}-10-03`]: 'Tag der Deutschen Einheit', [`${j}-12-25`]: '1. Weihnachtstag', [`${j}-12-26`]: '2. Weihnachtstag' };
    const nur = (d, name, l) => { if (l.split(' ').includes(land)) f[d] = name; };
    nur(`${j}-01-06`, 'Heilige Drei Könige', 'BW BY ST'); nur(`${j}-03-08`, 'Frauentag', 'BE MV'); nur(tagPlus(o, 60), 'Fronleichnam', 'BW BY HE NW RP SL'); nur(`${j}-08-15`, 'Mariä Himmelfahrt', 'BY SL'); nur(`${j}-09-20`, 'Weltkindertag', 'TH');
    nur(`${j}-10-31`, 'Reformationstag', 'BB HB HH MV NI SN ST SH TH'); nur(`${j}-11-01`, 'Allerheiligen', 'BW BY NW RP SL');
    let b = `${j}-11-22`; while (new Date(b + 'T12:00').getDay() !== 3) b = tagPlus(b, -1); nur(b, 'Buß- und Bettag', 'SN');
    return f;
  })();
}
// Was Heiligabend und Silvester an Urlaub kosten: 0 geschenkt, 0.5 halber Tag, 1 ganzer Tag
const kosten = x => [0, .5, 1].includes(+(x ?? 0)) ? +(x ?? 0) : 0;
// Arbeitstage Montag bis Freitag ohne Feiertage
function arbeitstage(von, bis, heilig = kosten(E.heilig), silvester = kosten(E.silvester)) {
  let n = 0; const frei = [];
  for (let d = von, i = 0; d <= bis && i < 400; d = tagPlus(d, 1), i++) { const w = new Date(d + 'T12:00').getDay(); if (w === 0 || w === 6) continue; const f = feiertage(+d.slice(0, 4))[d]; if (f) { frei.push(f); continue; }
    const k = d.endsWith('-12-24') ? heilig : d.endsWith('-12-31') ? silvester : 1; n += k; if (k < 1) frei.push((d.endsWith('24') ? 'Heiligabend' : 'Silvester') + (k ? ' (halb)' : '')); }
  return { n, frei };
}
// Berechnete Einträge folgen den Einstellungen, von Hand geänderte (eigen) bleiben stehen.
async function uNeuRechnen() {
  const l = urlaub.filter(u => !u.eigen && u.tage !== arbeitstage(u.von, u.bis).n); l.forEach(u => u.tage = arbeitstage(u.von, u.bis).n);
  if (l.length) await tx(['urlaub'], s => l.forEach(u => s('urlaub').put(u))).catch(fehlerSpeichern);
}
// Einträge aus Version 13 und 14 kannten geschenkte Tage noch nicht.
function uMigriere() { for (const u of urlaub) if (u.eigen === undefined) u.eigen = u.tage !== arbeitstage(u.von, u.bis, 1, 1).n && u.tage !== arbeitstage(u.von, u.bis).n; uNeuRechnen(); }
const uDaten = j => { const x = (E.urlaub || {})[j]; return x ? { anspruch: +x.anspruch || 0, uebertrag: +x.uebertrag || 0 } : null; };
const uEintraege = j => urlaub.filter(u => apJahr(u.von.slice(0, 7)) === j).sort((a, b) => a.von.localeCompare(b.von));
// Läuft ein Urlaub gerade, zählen nur die Tage bis heute als genommen.
const uGenommen = u => { const h = iso(); return u.bis <= h ? u.tage : u.von > h ? 0 : Math.min(u.tage, arbeitstage(u.von, h).n); };
function uStand(j) {
  const l = uEintraege(j), d = uDaten(j), gesamt = d ? d.anspruch + d.uebertrag : 0, genommen = l.reduce((s, u) => s + uGenommen(u), 0), geplant = l.reduce((s, u) => s + u.tage, 0) - genommen;
  return { l, d, gesamt, genommen, geplant, rest: gesamt - genommen, frei: gesamt - genommen - geplant };
}
const uZeile = u => { const h = iso(), s = u.bis < h ? ['erstattet', 'Genommen'] : u.von <= h ? ['versendet', 'Läuft gerade'] : ['', 'Geplant']; return `<li><button class="zeile" data-act="urlaubForm" data-id="${esc(u.id)}"><span><b>${esc(u.notiz || 'Urlaub')}</b><small>${wtag(u.von)}${u.bis !== u.von ? ' bis ' + wtag(u.bis) : ''}</small><small class="st ${s[0]}">${s[1]}</small></span><span class="betrag">${uTage(u.tage)}</span></button></li>`; };

const U_ANSICHT = {
  urlaub() {
    uJahr ??= apJahr(heuteM()); const s = uStand(uJahr), h = iso(), vor = uStand(uJahr - 1), kommend = s.l.filter(u => u.bis >= h), vorbei = s.l.filter(u => u.bis < h).reverse(), basis = Math.max(s.gesamt, s.genommen + s.geplant, 1);
    const kpi = (t, a, b) => `<div><dt>${t}</dt><dd>${a}</dd><small>${b}</small></div>`;
    return `<section class="prognose" style="padding-bottom:18px"><div class="monatswahl" style="padding-top:0"><button data-act="uJahr" data-id="-1" aria-label="Voriges Urlaubsjahr">‹</button><h2>Urlaubsjahr ${apKurz(uJahr)}</h2><button data-act="uJahr" data-id="1" aria-label="Nächstes Urlaubsjahr">›</button></div>
      <p style="text-align:center;color:var(--t2);font-size:14px;margin-top:4px">${apText(uJahr)}</p>
      ${s.d ? `<p class="gross" style="margin-top:12px">${uTage(s.rest)}</p><p class="teil">Resturlaub${s.geplant ? `, davon ${uTage(s.geplant)} verplant` : ''}</p>
      <div class="ubalken" role="img" aria-label="${uTage(s.genommen)} genommen, ${uTage(s.geplant)} geplant, ${uTage(s.frei)} frei"><i class="voll" style="width:${s.genommen / basis * 100}%"></i><i class="plan" style="width:${s.geplant / basis * 100}%"></i></div>
      <p class="teil" style="margin-top:8px"><span><i class="k voll"></i>Genommen</span> <span><i class="k plan"></i>Geplant</span> <span><i class="k leerk"></i>Frei</span></p>` : '<p class="teil" style="margin-top:14px">Trage unten deine Urlaubstage für dieses Jahr ein, dann rechnet die App den Resturlaub aus.</p>'}</section>
      ${s.d ? `<dl class="kpis">${kpi('Anspruch', zahlTage(s.gesamt), s.d.uebertrag ? `${zahlTage(s.d.anspruch)} plus ${zahlTage(s.d.uebertrag)} Übertrag` : 'Tage im Jahr')}${kpi('Genommen', zahlTage(s.genommen), 'Tage bis heute')}${kpi('Geplant', zahlTage(s.geplant), 'Tage eingetragen')}${kpi('Noch frei', zahlTage(s.frei), 'Tage zum Verplanen')}</dl>` : ''}
      ${s.d && s.frei < 0 ? `<p class="hinweis rot">Du hast ${uTage(-s.frei)} mehr eingetragen, als dir zustehen.</p>` : ''}
      <button class="btn cta voll" data-act="urlaubForm" data-id="">Urlaub eintragen</button>
      ${kommend.length ? `<h2>Geplant</h2><ul>${kommend.map(uZeile).join('')}</ul>` : ''}${vorbei.length ? `<h2>Genommen</h2><ul>${vorbei.map(uZeile).join('')}</ul>` : ''}
      <h2>Urlaubstage für ${apKurz(uJahr)}</h2><form id="uform" novalidate><div class="zwei">${feld('uanspruch', 'Anspruch', s.d ? zahlTage(s.d.anspruch) : vor.d ? zahlTage(vor.d.anspruch) : '', 'text', 'inputmode="decimal" placeholder="z. B. 30"')}${feld('uuebertrag', 'Übertrag Vorjahr', s.d ? zahlTage(s.d.uebertrag) : vor.d ? zahlTage(Math.max(0, vor.frei)) : '', 'text', 'inputmode="decimal" placeholder="0"')}</div>
      <label>Feiertage<select id="uland">${Object.entries(LAENDER).map(([k, n]) => `<option value="${k}" ${k === uLand() ? 'selected' : ''}>${n}</option>`).join('')}</select></label><div class="zwei">${[['uheilig', 'Heiligabend', E.heilig], ['usilvester', 'Silvester', E.silvester]].map(([id, n, w]) => `<label>${n}<select id="${id}">${[[0, 'Geschenkt'], [.5, 'Halber Tag'], [1, 'Ganzer Tag']].map(([k, t]) => `<option value="${k}" ${k === kosten(w) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`).join('')}</div>
      ${vor.d && s.d && Math.max(0, vor.frei) !== s.d.uebertrag ? `<p style="color:var(--t2);margin-top:6px">Aus ${apKurz(uJahr - 1)} sind ${uTage(Math.max(0, vor.frei))} übrig.</p>` : ''}<button class="btn haupt voll">Speichern</button></form>`;
  }
};
const uKachel = () => { const s = uStand(apJahr(heuteM())), n = urlaub.filter(u => u.bis >= iso()).sort((a, b) => a.von.localeCompare(b.von))[0]; return ['Urlaub', s.d ? uTage(s.rest) : '–', n ? (n.von <= iso() ? 'Läuft bis ' + tag(n.bis) : 'Nächster ab ' + tag(n.von)) : s.d ? 'Resturlaub ' + apKurz(apJahr(heuteM())) : 'Urlaubstage fehlen noch']; };

function urlaubForm(id) {
  const alt = urlaub.find(u => u.id === id), u = alt || { id: neueId(), von: '', bis: '', tage: 0, notiz: '' };
  // Nur wenn die Zahl von Hand geändert wurde, bleibt sie beim Ändern der Daten stehen.
  let eigen = !!alt?.eigen;
  rette(); frageD.innerHTML = `<h2>${alt ? 'Urlaub bearbeiten' : 'Urlaub eintragen'}</h2><form id="uf" novalidate><div class="zwei">${feld('uvon', 'Erster Tag', u.von, 'date')}${feld('ubis', 'Letzter Tag', u.bis, 'date')}</div>
    ${feld('unotiz', 'Bezeichnung', u.notiz, 'text', 'placeholder="Urlaub"')}
    <label for="utage">Verwendete Urlaubstage</label><div class="stufe"><button type="button" class="btn" data-stufe="-0.5" aria-label="Halben Tag weniger">−</button><input id="utage" type="text" inputmode="decimal" value="${alt ? zahlTage(u.tage) : ''}"><button type="button" class="btn" data-stufe="0.5" aria-label="Halben Tag mehr">+</button></div>
    <p id="uinfo" class="hinweis" role="status"></p><button type="button" class="jetzt" id="uauto" hidden>Wieder automatisch berechnen</button><button class="btn cta voll">Speichern</button><div class="reihe">${alt ? '<button type="button" class="btn rot" id="uweg">Löschen</button>' : ''}<button type="button" class="btn" id="uab">Abbrechen</button></div></form>`;
  const info = (t, rot) => { $('#uinfo').textContent = t; $('#uinfo').classList.toggle('rot', !!rot); }, von = () => $('#uvon').value, bis = () => $('#ubis').value;
  const rechne = () => {
    if (!von() || !bis()) return info('Wochenenden und Feiertage zieht die App ab. Die Zahl kannst du danach mit Minus und Plus ändern.');
    if (bis() < von()) return info('Der letzte Tag liegt vor dem ersten.', true);
    const a = arbeitstage(von(), bis()), r = reisen.filter(x => x.von && x.von <= bis() && x.bis >= von()); if (!eigen) $('#utage').value = zahlTage(a.n);
    $('#uauto').hidden = !eigen || parseTage($('#utage').value) === a.n;
    info([`Berechnet: ${uTage(a.n)}.`, a.frei.length && `Kein Urlaubstag: ${a.frei.join(', ')}.`, eigen && parseTage($('#utage').value) !== a.n && 'Du hast die Zahl selbst geändert.', r.length && `Achtung, in dieser Zeit liegt die Reise ${dName(r[0])}.`].filter(Boolean).join(' '), r.length);
  };
  rechne();
  $('#uf').oninput = ev => { if (ev.target.id === 'utage') eigen = ev.target.value.trim() !== ''; if (ev.target.id === 'unotiz') return; rechne(); };
  frageD.querySelectorAll('[data-stufe]').forEach(k => k.onclick = () => { if (!von() || !bis()) return info('Bitte wähle zuerst den ersten und den letzten Tag.', true); eigen = true; $('#utage').value = zahlTage(Math.max(0, (parseTage($('#utage').value) ?? 0) + +k.dataset.stufe)); rechne(); });
  $('#uauto').onclick = () => { eigen = false; rechne(); };
  $('#uvon').onchange = () => { if (von() && (!bis() || bis() < von())) { $('#ubis').value = von(); rechne(); } };
  const fertig = async (f, t) => { try { await tx(['urlaub'], f); } catch (e) { return fehlerSpeichern(e); } frageD.close(); zeige(); toast(t); };
  $('#uab').onclick = () => frageD.close();
  if (alt) $('#uweg').onclick = () => { urlaub = urlaub.filter(x => x !== alt); fertig(s => s('urlaub').delete(alt.id), 'Urlaub gelöscht'); };
  $('#uf').onsubmit = ev => {
    ev.preventDefault(); const a = von(), b = bis(), t = parseTage($('#utage').value), notiz = $('#unotiz').value.trim();
    if (!a || !b) return info('Bitte wähle den ersten und den letzten Tag.', true);
    if (b < a) return info('Der letzte Tag liegt vor dem ersten.', true);
    if (tagPlus(a, 366) < b) return info('Der Zeitraum ist zu lang.', true);
    if (t === null) return info('Bitte gib die Urlaubstage als Zahl ein, zum Beispiel 2,5.', true);
    if (!t && !eigen) return info('In diesem Zeitraum brauchst du keinen Urlaub, dort liegen nur freie Tage.', true);
    if (t > arbeitstage(a, b).n + 2 && t > Math.round((new Date(b) - new Date(a)) / 864e5) + 1) return info('Das sind mehr Urlaubstage, als der Zeitraum Tage hat.', true);
    const doppelt = urlaub.find(x => x !== alt && x.von <= b && x.bis >= a); if (doppelt) return info(`Vom ${tag(doppelt.von)} bis ${tag(doppelt.bis)} ist schon Urlaub eingetragen.`, true);
    const j = apJahr(a.slice(0, 7)), ende = `${j + 1}-09-30`; const selbst = eigen && t !== arbeitstage(a, b).n; let neu = [{ ...u, von: a, bis: b, tage: t, notiz, eigen: selbst }];
    if (b > ende) {
      // Urlaub über den Jahreswechsel gehört anteilig in beide Urlaubsjahre.
      if (selbst) return info(`Am 01.10. beginnt ein neues Urlaubsjahr. Trage die Tage bis ${tag(ende)} und danach bitte getrennt ein.`, true);
      neu = [{ ...neu[0], bis: ende, tage: arbeitstage(a, ende).n }, { id: neueId(), notiz, eigen: false, von: tagPlus(ende, 1), bis: b, tage: arbeitstage(tagPlus(ende, 1), b).n }].filter(x => x.tage);
    }
    if (alt) urlaub = urlaub.filter(x => x !== alt); urlaub.push(...neu); uJahr = j;
    fertig(s => { if (alt) s('urlaub').delete(alt.id); neu.forEach(x => s('urlaub').put(x)); }, neu.length > 1 ? 'Auf beide Urlaubsjahre aufgeteilt' : 'Urlaub gespeichert');
  };
  frageD.onclose = rette; frageD.showModal();
}
const U_AKT = { uJahr: n => { uJahr += +n; zeige(); }, urlaubForm };
document.addEventListener('submit', async e => {
  if (e.target.id !== 'uform') return; e.preventDefault();
  const a = parseTage($('#uanspruch').value), b = $('#uuebertrag').value.trim() ? parseTage($('#uuebertrag').value) : 0;
  if (!a) return toast('Bitte gib deinen Anspruch in Tagen ein, zum Beispiel 30.'); if (b === null) return toast('Der Übertrag muss eine Zahl sein, zum Beispiel 2,5.');
    E.urlaub = { ...E.urlaub, [uJahr]: { anspruch: a, uebertrag: b } }; E.land = $('#uland').value; E.heilig = +$('#uheilig').value; E.silvester = +$('#usilvester').value; await sichere('einst', E); await uNeuRechnen();
  zeige(); toast('Gespeichert');
});
