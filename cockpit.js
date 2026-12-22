'use strict';
/* Reisen, Zeiterfassung und Terminabschlussbericht. Wird vor app.js geladen und nutzt dessen Funktionen erst zur Laufzeit. */
let zeiten = [], berichte = [], briefpapier = null, zMonat = '', zFilter = 'alle';
const ART = { anreise: 'Anreise', vorort: 'Vor Ort', abreise: 'Abreise', sonst: 'Büro, Sonstiges' };
const inMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
// Endet eine Zeit vor ihrem Beginn, zählt sie bis zum Folgetag.
const brutto = z => { const d = inMin(z.bis) - inMin(z.von); return d < 0 ? d + 1440 : d; };
const dauer = z => Math.max(0, brutto(z) - (z.pause || 0));
const std = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, 0)} h`;
const sumZeit = l => l.reduce((s, z) => s + dauer(z), 0);
const wtag = d => { const [j, m, t] = d.split('-').map(Number); return new Date(j, m - 1, t).toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', '') + ' ' + tag(d); };
const tagPlus = (d, n) => { const [j, m, t] = d.split('-').map(Number); return plus(n, new Date(j, m - 1, t)); };
const zReise = r => zeiten.filter(z => z.reiseId === r.id);
const vorOrt = r => [r.vorVon || r.von, r.vorBis || r.bis];
const dName = r => r.name || 'Reise';

// Tage einer Reise mit erfasster oder noch fehlender Zeit
function reiseTage(r) {
  const plan = [], z = zReise(r), benutzt = new Set(), [a, b] = vorOrt(r);
  if (r.von) plan.push(['anreise', r.von]);
  if (a && b) for (let d = a, n = 0; d <= b && n < 62; d = tagPlus(d, 1), n++) plan.push(['vorort', d]);
  if (r.bis) plan.push(['abreise', r.bis]);
  const tage = plan.flatMap(([art, datum]) => { const t = z.filter(x => x.art === art && x.datum === datum); t.forEach(x => benutzt.add(x.id)); return t.length ? t.map(x => ({ art, datum, z: x })) : [{ art, datum }]; });
  z.filter(x => !benutzt.has(x.id)).forEach(x => tage.push({ art: x.art, datum: x.datum, z: x }));
  const rang = { anreise: 0, vorort: 1, sonst: 2, abreise: 3 };
  return tage.sort((x, y) => x.datum.localeCompare(y.datum) || rang[x.art] - rang[y.art] || (x.z?.von || '').localeCompare(y.z?.von || ''));
}
// Eine Zeit ist offen, bis sie im offiziellen System nachgetragen ist.
const zOffen = z => !z.nachgetragenAm;
async function trageNach(l, datum) {
  l.forEach(z => z.nachgetragenAm = datum);
  await tx(['zeiten'], s => l.forEach(z => s('zeiten').put(z))).catch(fehlerSpeichern);
}
const zeitZeile = (t, r, mitReise, knopf) => `<li class="${knopf ? 'mitknopf' : ''}"><button class="zeile" data-act="zeit" data-id="${esc(t.z ? t.z.id : ['neu', r?.id || '', t.art, t.datum].join('|'))}"><span><b>${ART[t.art]}</b><small>${wtag(t.datum)}${mitReise && r ? ' · ' + esc(dName(r)) : ''}</small>${t.z ? `<small>${t.z.von} bis ${t.z.bis}${t.z.pause ? ` · ${t.z.pause} min Pause` : ''}${t.z.notiz ? ' · ' + esc(t.z.notiz) : ''}</small><small class="st ${zOffen(t.z) ? '' : 'erstattet'}">${zOffen(t.z) ? 'Offen' : 'Nachgetragen am ' + tag(t.z.nachgetragenAm)}</small>` : ''}</span><span class="betrag">${t.z ? std(dauer(t.z)) : '<small class="eintragen">Eintragen</small>'}</span></button>${knopf && t.z && zOffen(t.z) ? `<button class="btn nachtrag" data-act="zNach" data-id="${esc(t.z.id)}" aria-label="${ART[t.z.art]} am ${tag(t.z.datum)} als nachgetragen markieren">Nachgetragen</button>` : ''}</li>`;

const hex = p => `<i class="hex"><svg viewBox="0 0 24 24">${p}</svg></i>`;
const C_ANSICHT = {
  start() {
    const h = iso(), m = h.slice(0, 7), z = zeiten.filter(x => x.datum.startsWith(m)), offen = belege.filter(b => status(b) !== 'erstattet');
    const jetzt = reisen.filter(r => r.von && r.von <= h && h <= r.bis), naechste = reisen.filter(r => r.von > h).sort((a, b) => a.von.localeCompare(b.von))[0];
    const heute = jetzt.flatMap(r => reiseTage(r).filter(t => t.datum === h && !t.z).map(t => zeitZeile(t, r, true)));
    const kachel = (ziel, icon, titel, wert, info) => `<button class="kachel" data-tab="${ziel}">${hex(icon)}<span><b>${titel}</b><small>${info}</small></span><strong>${wert}</strong></button>`, ext = zeiten.filter(z => z.art !== 'sonst' && z.datum.startsWith(h.slice(0, 4)) && istExtern(zuReise(z)));
    return `<div class="kacheln">
      ${kachel('reisen', '<path d="M4 8h16v11H4zM9 8V5h6v3M4 13h16"/>', 'Reisen', reisen.length, jetzt.length ? 'Gerade: ' + esc(dName(jetzt[0])) : naechste ? `Nächste: ${esc(dName(naechste))}, ${tag(naechste.von)}` : 'Keine Reise geplant')}
      ${kachel('zeiten', '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3.5 2"/>', 'Zeiterfassung', std(sumZeit(z)), `${monatName(m)}${zeiten.some(zOffen) ? `, ${zeiten.filter(zOffen).length} nachzutragen` : ''}`)}
      ${kachel('uebersicht', '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>', 'Spesen', geld(summe(offen)), `${anz(offen.length)} noch nicht erstattet`)}
      ${kachel('praemie', '<circle cx="12" cy="12" r="8"/><path d="M15.5 8.8a4.4 4.4 0 1 0 0 6.4M7.5 11h5M7.5 13.4h5"/>', 'Außendienstprämie', (E.saetze || []).length ? geld(sumPraemie(apZeiten(apJahr(m)))) : '–', (E.saetze || []).length ? `Gesamt ${apKurz(apJahr(m))}, ${monatName(m).split(' ')[0]}: ${geld(sumPraemie(praemienZeiten(m)))}` : 'Stundensatz fehlt noch')}
      ${kachel('auswertung', '<path d="M5 20V11M12 20V4M19 20v-6M3 20h18"/>', 'Auswertung', tageText(tageZahl(ext)), `Im Außendienst ${h.slice(0, 4)}`)}
      ${kachel('urlaub', '<circle cx="12" cy="12" r="4"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8"/>', ...uKachel())}</div>
      ${heute.length ? `<h2>Heute noch einzutragen</h2><ul>${heute.join('')}</ul>` : ''}`;
  },
  reisen() {
    const h = iso(), l = [...reisen].sort((a, b) => (b.von || '').localeCompare(a.von || '')), g = [['Aktuell', l.filter(r => r.von && r.von <= h && h <= r.bis)], ['Geplant', l.filter(r => r.von > h).reverse()], ['Abgeschlossen', l.filter(r => !r.von || r.bis < h)]];
    const zl = r => { const bs = belege.filter(b => b.reiseId === r.id), be = berichte.filter(b => b.reiseId === r.id); return `<li><button class="zeile" data-act="reiseDetail" data-id="${esc(r.id)}"><span><b>${esc(dName(r))}</b><small>${r.von ? tag(r.von) + (r.bis !== r.von ? ' bis ' + tag(r.bis) : '') : 'Ohne Zeitraum'}</small>${istExtern(r) ? '' : '<small>Intern</small>'}${be.length ? `<small class="st ${be.some(b => b.unterschrift) ? 'erstattet' : ''}">Bericht ${be.some(b => b.unterschrift) ? 'unterschrieben' : 'im Entwurf'}</small>` : ''}</span><span class="betrag">${std(sumZeit(zReise(r)))}<small style="display:block">${geld(summe(bs))}</small></span></button></li>`; };
    return `<button class="btn cta voll" data-act="reiseForm">Neue Reise anlegen</button>${l.length ? g.filter(x => x[1].length).map(([t, x]) => `<h2>${t}</h2><ul>${x.map(zl).join('')}</ul>`).join('') : leer('Noch keine Reisen', 'Lege eine Reise mit Kunde, Anreise, Zeit vor Ort und Abreise an. Zeiten, Bericht und Belege gehören dann dazu.')}`;
  },
  zeiten() {
    zMonat ||= heuteM(); const aktuell = reisen.find(r => r.von && r.von <= iso() && iso() <= r.bis); const h = iso(), l = zeiten.filter(z => z.datum.startsWith(zMonat)).sort((a, b) => b.datum.localeCompare(a.datum) || b.von.localeCompare(a.von)), v = l.filter(z => z.art === 'vorort'), f = l.filter(z => z.art === 'anreise' || z.art === 'abreise');
    const gezeigt = l.filter(z => zFilter === 'alle' || zOffen(z) === (zFilter === 'offen')), woanders = zeiten.filter(z => zOffen(z) && !z.datum.startsWith(zMonat)).sort((a, b) => a.datum.localeCompare(b.datum));
    const luecken = reisen.flatMap(r => reiseTage(r).filter(t => !t.z && t.datum.startsWith(zMonat) && t.datum <= h).map(t => ({ t, r }))).sort((a, b) => b.t.datum.localeCompare(a.t.datum));
    const kpi = (t, w, s) => `<div><dt>${t}</dt><dd>${w}</dd><small>${s}</small></div>`, tage = x => { const n = new Set(x.map(z => z.datum)).size; return n === 1 ? '1 Tag' : n + ' Tage'; };
    return `<div class="monatswahl"><button data-act="zMonat" data-id="-1" aria-label="Voriger Monat">‹</button><h2>${monatName(zMonat)}</h2><button data-act="zMonat" data-id="1" aria-label="Nächster Monat">›</button></div>
      <dl class="kpis">${kpi('Gesamt', std(sumZeit(l)), tage(l))}${kpi('Vor Ort', std(sumZeit(v)), tage(v))}${kpi('An- und Abreise', std(sumZeit(f)), f.length === 1 ? '1 Fahrt' : f.length + ' Fahrten')}${kpi('Prämie', (E.saetze || []).length ? geld(sumPraemie(praemienZeiten(zMonat))) : '–', (E.saetze || []).length ? 'aus Zeit vor Ort' : 'Stundensatz fehlt')}</dl>
      <button class="btn cta voll" data-act="zeit" data-id="neu|${esc(aktuell?.id || '')}|vorort|${zMonat === h.slice(0, 7) ? h : zMonat + '-01'}">Zeit eintragen</button>
      ${l.length ? `<div class="filter">${[['alle', 'Alle', l], ['offen', 'Offen', l.filter(zOffen)], ['nach', 'Nachgetragen', l.filter(z => !zOffen(z))]].map(([k, t, x]) => `<button data-act="zFilter" data-id="${k}" aria-pressed="${k === zFilter}">${t} ${x.length}</button>`).join('')}</div>` : ''}
      ${woanders.length ? `<p class="hinweis">${woanders.length === 1 ? 'Eine offene Zeit liegt' : woanders.length + ' offene Zeiten liegen'} in anderen Monaten.<button class="btn voll" data-act="zSpringe" data-id="${woanders[0].datum.slice(0, 7)}">${monatName(woanders[0].datum.slice(0, 7))} anzeigen</button></p>` : ''}
      ${luecken.length && zFilter === 'alle' ? `<h2>Fehlt noch</h2><ul>${luecken.map(x => zeitZeile(x.t, x.r, true)).join('')}</ul>` : ''}
      ${l.length ? `<h2>${{ alle: 'Eingetragen', offen: 'Offen', nach: 'Nachgetragen' }[zFilter]}${gezeigt.length ? ', ' + std(sumZeit(gezeigt)) : ''}</h2>${gezeigt.length ? `<ul>${gezeigt.map(z => zeitZeile({ art: z.art, datum: z.datum, z }, reisen.find(r => r.id === z.reiseId), true, true)).join('')}</ul>` : `<p style="color:var(--t2)">${zFilter === 'offen' ? 'Alles nachgetragen.' : 'Noch nichts nachgetragen.'}</p>`}${zFilter !== 'nach' && gezeigt.filter(zOffen).length > 1 ? `<button class="btn voll" data-act="zNachAlle">Alle ${gezeigt.filter(zOffen).length} offenen als nachgetragen markieren</button>` : ''}` : luecken.length ? '' : '<p class="leer" style="color:var(--t2)">In diesem Monat ist keine Zeit eingetragen.</p>'}`;
  }
};

/* ---------- Reise ---------- */
function reiseForm(r, danach, datum = '') {
  const [a, b] = r ? vorOrt(r) : [datum, datum];
  rette(); oeffneDlg(r ? 'Reise bearbeiten' : 'Neue Reise', `<form id="rf" novalidate><fieldset class="wahl"><legend>Art der Reise</legend>${[['extern', 'Extern', 'Beim Kunden, mit Prämie'], ['intern', 'Intern', 'Eigener Standort, ohne Prämie']].map(([k, t, i]) => `<label><input type="radio" name="rtyp" value="${k}" ${k === (r?.typ || 'extern') ? 'checked' : ''}><span><b>${t}</b><small>${i}</small></span></label>`).join('')}</fieldset>${feld('rkunde', '<span id="rkl"></span>', r?.kunde, 'text', 'autocomplete="off" list="kundenliste"')}<datalist id="kundenliste">${[...new Map(reisen.filter(x => x.kunde).map(x => [kKey(x), x.kunde])).values()].map(k => `<option value="${esc(k)}">`).join('')}</datalist>${feld('rort', 'Ort', r?.ort, 'text', 'autocomplete="off" placeholder="z. B. Hamburg"')}
    ${feld('rvon', 'Anreise am', r?.von ?? datum, 'date')}<div class="zwei">${feld('ra', 'Vor Ort von', a, 'date')}${feld('rb', 'Vor Ort bis', b, 'date')}</div>${feld('rbis', 'Abreise am', r?.bis ?? datum, 'date')}
    ${feld('rgrund', 'Grund', r?.grund, 'text', 'placeholder="Besuch Kunde"')}<p style="color:var(--t3);margin-top:6px">Der Grund steht auf den Belegen und im Terminabschlussbericht.</p><p class="hinweis rot" id="rfehler" role="alert" hidden></p><button class="btn cta voll">${r ? 'Speichern' : 'Reise erstellen'}</button></form>`, 'Abbrechen');
  delete dlg.dataset.beleg; nachSchliessen = () => danach && setTimeout(danach);
  const ids = ['rvon', 'ra', 'rb', 'rbis'], fest = new Set(ids.filter(i => $('#' + i).value));
  // Noch leere Tage folgen dem davor, so genügt bei einer Tagesreise ein Datum.
  $('#rf').onchange = ev => { const i = ids.indexOf(ev.target.id); if (i < 0) return; fest.add(ids[i]); for (let k = i + 1; k < 4; k++) if (!fest.has(ids[k])) $('#' + ids[k]).value = ev.target.value; };
  const intern = () => $('#rf [name=rtyp]:checked').value === 'intern', grundVor = () => (intern() ? 'Interner Termin ' : 'Besuch Kunde ') + $('#rkunde').value.trim();
  const passe = () => { $('#rfehler').hidden = true; $('#rkl').textContent = intern() ? 'Standort oder Anlass' : 'Kunde'; $('#rgrund').placeholder = grundVor(); }; passe();
  $('#rf').oninput = passe;
  $('#rf').onsubmit = async ev => {
    ev.preventDefault(); const w = i => $('#' + i).value.trim(), f = t => { $('#rfehler').textContent = t; $('#rfehler').hidden = false; }, d = ids.map(w);
    if (!w('rkunde')) return f(intern() ? 'Bitte gib den Standort oder Anlass ein.' : 'Bitte gib den Kunden ein.');
    if (d.some(x => !x)) return f('Bitte fülle Anreise, Vor Ort und Abreise aus.');
    if (d[0] > d[1] || d[1] > d[2] || d[2] > d[3]) return f('Die Reihenfolge der Tage stimmt nicht: erst Anreise, dann vor Ort, dann Abreise.');
    const n = Object.assign(r || { id: neueId() }, { typ: intern() ? 'intern' : 'extern', kunde: w('rkunde'), ort: w('rort'), name: [w('rkunde'), w('rort')].filter(Boolean).join(', '), von: d[0], vorVon: d[1], vorBis: d[2], bis: d[3], grund: w('rgrund') || grundVor() });
    if (!r) reisen.push(n); await sichere('reisen', n);
    nachSchliessen = null; danach ? danach(n) : reiseDetail(n);
  };
}
function reiseDetail(r) {
  const l = belege.filter(b => b.reiseId === r.id).sort(nachDatum), bereit = l.filter(b => status(b) === 'offen' && !fehlt(b).length), z = zReise(r), be = berichte.filter(b => b.reiseId === r.id), [a, e] = vorOrt(r);
  const frei = belege.filter(b => !b.reiseId && status(b) === 'offen' && b.datum && r.von && b.datum >= r.von && b.datum <= r.bis), rest = l.filter(b => status(b) !== 'erstattet');
  const unten = dlg.open && dlg.dataset.reise === r.id ? dlg.scrollTop : 0;
  rette(); oeffneDlg(dName(r), `<dl class="kpis">${[['Anreise', r.von ? tag(r.von) : '–'], ['Abreise', r.bis ? tag(r.bis) : '–']].map(([t, w]) => `<div><dt>${t}</dt><dd style="font-size:17px">${w}</dd></div>`).join('')}<div><dt>Vor Ort</dt><dd>${std(sumZeit(z.filter(x => x.art === 'vorort')))}</dd><small>${a ? tag(a).slice(0, 6) + (e !== a ? ' bis ' + tag(e).slice(0, 6) : '') : ''}</small></div><div><dt>Reisezeit</dt><dd>${std(sumZeit(z.filter(x => x.art === 'anreise' || x.art === 'abreise')))}</dd></div></dl>
    <p style="padding-top:12px"><span class="typ">${istExtern(r) ? 'Extern' : 'Intern, ohne Prämie'}</span> ${esc(r.grund)}</p>
    <h2>Zeiten</h2>${r.von ? `<ul>${reiseTage(r).map(t => zeitZeile(t, r)).join('')}</ul>` : '<p style="color:var(--t2)">Trage zuerst über „Bearbeiten“ den Zeitraum ein.</p>'}<button class="btn voll" data-act="zeit" data-id="neu|${esc(r.id)}|vorort|${esc(a || iso())}">Weitere Zeit eintragen</button>
    ${!istExtern(r) && !be.length ? '' : '<h2>Terminabschlussbericht</h2>'}${be.length ? `<ul>${be.map(b => `<li><button class="zeile" data-act="bericht" data-id="${esc(b.id)}"><span><b>${esc(bWert(b, 'bezeichnung') || 'Bericht')}</b><small>${esc(bWert(b, 'datum'))}</small><small class="st ${b.unterschrift ? 'erstattet' : ''}">${b.unterschrift ? 'Unterschrieben am ' + tag(b.signiertAm) : 'Entwurf, noch nicht unterschrieben'}</small></span></button></li>`).join('')}</ul>` : ''}${istExtern(r) ? `<button class="btn ${be.length ? '' : 'haupt'} voll" data-act="berichtNeu" data-id="${esc(r.id)}">${be.length ? 'Weiteren Bericht erstellen' : 'Bericht ausfüllen'}</button>` : ''}
    <h2>Spesen: ${anz(l.length)}, ${geld(summe(l))}</h2>${rest.length ? monatWahl('rmonat', rest) + '<p style="color:var(--t3);margin:6px 0">Gilt für alle Belege der Reise, die noch nicht erstattet sind.</p>' : ''}${l.length ? `<ul>${l.map(zeile).join('')}</ul>` : ''}
    ${frei.length ? `<button class="btn voll" data-act="zuordnen" data-id="${esc(r.id)}">${anz(frei.length)} aus dem Zeitraum zuordnen</button>` : ''}
    ${bereit.length ? `<button class="btn haupt voll" data-act="senden" data-id="${esc(r.id)}">${anz(bereit.length)} versenden</button>` : ''}
    <div class="reihe" style="margin-top:28px"><button class="btn" data-act="reiseForm" data-id="${esc(r.id)}">Bearbeiten</button><button class="btn rot" data-act="reiseLoeschen" data-id="${esc(r.id)}">Löschen</button></div>`);
  delete dlg.dataset.beleg; dlg.dataset.reise = r.id; dlg.scrollTop = unten;
  if ($('#rmonat')) $('#rmonat').onchange = async ev => { if (!ev.target.value) return; await setzeMonat(rest, ev.target.value); reiseDetail(r); toast('Erstattungsmonat geändert'); };
}

/* ---------- Zeit eintragen ---------- */
function zeitForm(id) {
  const alt = zeiten.find(z => z.id === id), [, reiseId = '', art = 'vorort', datum = iso()] = alt ? [] : id.split('|');
  // Als Vorschlag dient der letzte Tag vor Ort derselben Reise.
  const vor = !alt && art === 'vorort' && zeiten.filter(z => z.reiseId === reiseId && z.art === 'vorort').sort((a, b) => b.datum.localeCompare(a.datum))[0];
  const z = alt || { id: neueId(), reiseId, art, datum, von: vor?.von || '', bis: vor?.bis || '', pause: vor?.pause || 0, notiz: '', nachgetragenAm: '' };
  rette(); frageD.innerHTML = `<h2>${alt ? 'Zeit bearbeiten' : 'Zeit eintragen'}</h2><form id="zf" novalidate>
    <div class="zwei"><label>Art<select id="zart">${Object.entries(ART).filter(([k]) => k !== 'sonst' || z.art === 'sonst').map(([k, t]) => `<option value="${k}" ${k === z.art ? 'selected' : ''}>${t}</option>`).join('')}</select></label>${feld('zdatum', 'Tag', z.datum, 'date')}</div>
    <label>Reise<select id="zreise"><option value="">Auswählen</option>${[...reisen].sort((a, b) => (b.von || '').localeCompare(a.von || '')).map(r => `<option value="${esc(r.id)}" ${r.id === z.reiseId ? 'selected' : ''}>${esc(dName(r))}</option>`).join('')}</select></label>
    <div class="zwei"><div>${feld('zvon', 'Von', z.von, 'time')}<button type="button" class="jetzt" data-jetzt="zvon">Jetzt</button></div><div>${feld('zbis', 'Bis', z.bis, 'time')}<button type="button" class="jetzt" data-jetzt="zbis">Jetzt</button></div></div>
    <div class="zwei">${feld('zpause', 'Pause in Minuten', z.pause || '', 'text', 'inputmode="numeric" placeholder="0"')}${feld('znotiz', 'Notiz', z.notiz)}</div>
    <p id="zsumme" class="hinweis" role="status"></p><button class="btn cta voll">Speichern</button>${alt ? `<button type="button" class="btn voll" id="znach">${zOffen(alt) ? 'Als nachgetragen markieren' : 'Wieder auf offen setzen'}</button>` : ''}<div class="reihe">${alt ? '<button type="button" class="btn rot" id="zweg">Löschen</button>' : ''}<button type="button" class="btn" id="zab">Abbrechen</button></div></form>`;
  const lies1 = () => ({ ...z, art: $('#zart').value, datum: $('#zdatum').value, reiseId: $('#zreise').value, von: $('#zvon').value, bis: $('#zbis').value, pause: Math.max(0, parseInt($('#zpause').value, 10) || 0), notiz: $('#znotiz').value.trim() });
  const pruefe = n => !n.reiseId && n.art !== 'sonst' ? (reisen.length ? 'Bitte wähle die Reise.' : 'Lege zuerst eine Reise an.') : !n.datum ? 'Bitte wähle den Tag.' : !n.von || !n.bis ? 'Bitte trage Beginn und Ende ein.' : n.von === n.bis ? 'Beginn und Ende sind gleich.' : n.pause >= brutto(n) ? 'Die Pause ist länger als die Zeit.' : '';
  const zeigeSumme = () => { const n = lies1(), f = pruefe(n); $('#zsumme').textContent = f || std(dauer(n)) + (n.bis < n.von ? ', endet am Folgetag' : ''); };
  const fertig = async (f, t) => { try { await tx(['zeiten'], f); } catch (e) { return fehlerSpeichern(e); } frageD.close(); const r = dlg.open && reisen.find(x => x.id === dlg.dataset.reise); r ? reiseDetail(r) : zeige(); toast(t); };
  zeigeSumme(); $('#zf').oninput = zeigeSumme;
  frageD.querySelectorAll('[data-jetzt]').forEach(k => k.onclick = () => { const d = new Date(); $('#' + k.dataset.jetzt).value = String(d.getHours()).padStart(2, 0) + ':' + String(d.getMinutes()).padStart(2, 0); zeigeSumme(); });
  $('#zab').onclick = () => frageD.close();
  if (alt) $('#znach').onclick = () => { const n = lies1(), f = pruefe(n); if (f) { $('#zsumme').textContent = f; return $('#zsumme').classList.add('rot'); } Object.assign(alt, n, { nachgetragenAm: zOffen(alt) ? iso() : '' }); fertig(s => s('zeiten').put(alt), zOffen(alt) ? 'Wieder offen' : 'Als nachgetragen gespeichert'); };
  if (alt) $('#zweg').onclick = () => { zeiten = zeiten.filter(x => x.id !== z.id); fertig(s => s('zeiten').delete(z.id), 'Zeit gelöscht'); };
  $('#zf').onsubmit = ev => { ev.preventDefault(); const n = lies1(), f = pruefe(n); if (f) { $('#zsumme').textContent = f; return $('#zsumme').classList.add('rot'); } // Ändert sich eine schon nachgetragene Zeit, muss sie noch einmal nachgetragen werden.
    const neuOffen = alt && !zOffen(alt) && ['art', 'datum', 'reiseId', 'von', 'bis', 'pause'].some(k => alt[k] !== n[k]); if (neuOffen) n.nachgetragenAm = '';
    alt ? Object.assign(alt, n) : zeiten.push(n); fertig(s => s('zeiten').put(n), neuOffen ? 'Geändert und wieder auf offen gesetzt' : 'Zeit gespeichert'); };
  frageD.onclose = rette; frageD.showModal();
}

/* ---------- Terminabschlussbericht ---------- */
const BFELD = { kunde: 'Kunde', durch: 'Durchführender', teilnehmer: 'Teilnehmer', ort: 'Ort', datum: 'Datum', zeit: 'Zeit', bezeichnung: 'Bezeichnung' };
// Nicht selbst geänderte Felder folgen der Reise. Mit der Unterschrift werden alle Werte eingefroren.
function bWert(b, k) {
  if (b.felder[k] !== undefined) return b.felder[k];
  const r = reisen.find(x => x.id === b.reiseId); if (!r) return '';
  const [a, e] = vorOrt(r), v = zReise(r).filter(z => z.art === 'vorort').sort((x, y) => (x.datum + x.von).localeCompare(y.datum + y.von));
  return { kunde: r.kunde, durch: E.name, teilnehmer: '', ort: r.ort, datum: a ? tag(a) + (e !== a ? ' bis ' + tag(e) : '') : '', bezeichnung: r.grund, zeit: v.length === 1 ? `${v[0].von} bis ${v[0].bis} Uhr` : v.map(z => `${tag(z.datum).slice(0, 6)} ${z.von} bis ${z.bis} Uhr`).join(', ') }[k] || '';
}
const bDaten = b => ({ ...Object.fromEntries(Object.keys(BFELD).map(k => [k, bWert(b, k)])), themen: b.themen.filter(t => t.t.trim() || t.b.trim()), unterschrift: b.unterschrift, datumOrt: b.unterschrift ? [tag(b.signiertAm), bWert(b, 'ort')].filter(Boolean).join(', ') : '' });

async function berichtSeiten(d) {
  await Promise.race([Promise.all([document.fonts.load('500 40px Ubuntu'), document.fonts.load('40px Ubuntu')]), new Promise(ok => setTimeout(ok, 1500))]).catch(() => { });
  const [W, H] = A4, X = 198, B = 1258, ENDE = 2090, blau = '#1b3e78', dunkel = '#153d63', seiten = []; let x, y;
  const papier = briefpapier && await ladeBild(briefpapier, 2339).catch(() => null), logo = papier ? null : await bildAus(url('logo-full.png')).catch(() => null);
  const seite = () => {
    const c = cv(W, H); x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
    if (papier) x.drawImage(papier, 0, 0, W, H); else { x.fillStyle = blau; x.fillRect(0, 0, 109, H); if (logo) x.drawImage(logo, 1140, 100, 410, 410 * logo.naturalHeight / logo.naturalWidth); }
    x.textBaseline = 'alphabetic'; seiten.push(c); y = 420;
  };
  const font = (g, fett) => x.font = `${fett ? '500 ' : ''}${g}px Ubuntu,sans-serif`;
  const umbruch = (t, b) => String(t || '').split('\n').flatMap(abs => { const aus = []; let z = ''; for (let w of abs.split(/\s+/)) { while (x.measureText(w).width > b && w.length > 3) { let n = w.length; while (n > 1 && x.measureText(w.slice(0, n)).width > b) n--; if (z) aus.push(z); z = ''; aus.push(w.slice(0, n)); w = w.slice(n); } const n = z ? z + ' ' + w : w; if (x.measureText(n).width > b) { aus.push(z); z = w; } else z = n; } aus.push(z); return aus; });
  const tabelle = (spalten, zellen, kopf) => {
    font(26, kopf); const tx1 = zellen.map((t, i) => { font(26, kopf || (spalten.fett && i === 0)); return umbruch(t, spalten[i] - 40); }), h = Math.max(...tx1.map(t => t.length)) * 36 + 32;
    if (y + h > ENDE) { seite(); if (spalten.kopf && !kopf) tabelle(spalten, spalten.kopf, true); }
    let l = X; tx1.forEach((t, i) => { if (kopf) { x.fillStyle = '#f2f2f2'; x.fillRect(l, y, spalten[i], h); } x.strokeStyle = spalten.fett ? '#d9d9d9' : '#999'; x.lineWidth = 2; x.strokeRect(l, y, spalten[i], h); x.fillStyle = dunkel; font(26, kopf || (spalten.fett && i === 0)); t.forEach((z, n) => x.fillText(z, l + 20, y + 42 + n * 36)); l += spalten[i]; });
    y += h;
  };
  seite(); y = 462; x.fillStyle = blau; font(61, true); x.fillText('Terminabschlussbericht', X, y); y += 104;
  for (const k of ['kunde', 'durch', 'teilnehmer', 'ort']) { x.fillStyle = dunkel; font(28, true); x.fillText(BFELD[k] + ':', X, y); font(28); const t = umbruch(d[k], B - 260); t.forEach((z, i) => x.fillText(z, X + 260, y + i * 38)); y += t.length * 38 + 4; }
  y += 20; const s1 = Object.assign([210, B - 210], { fett: true }); for (const k of ['datum', 'zeit', 'bezeichnung']) tabelle(s1, [BFELD[k] + ':', d[k]]);
  y += 66; x.fillStyle = blau; font(44); x.fillText('Themen:', X, y); y += 22;
  const s2 = Object.assign([727, B - 727], { kopf: ['Themen', 'Bemerkung'] }); tabelle(s2, s2.kopf, true);
  (d.themen.length ? d.themen : Array(8).fill({ t: '', b: '' })).forEach(t => tabelle(s2, [t.t, t.b]));
  // Unterschrift wie in der Vorlage unten, nie vom Feld getrennt
  if (y + 420 > ENDE) seite();
  const L = Math.max(y + 280, 1890);
  x.fillStyle = dunkel; font(28); if (d.datumOrt) x.fillText(d.datumOrt, X + 22, L - 22, 580);
  if (d.unterschrift) { const u = await bildAus(d.unterschrift), f = Math.min(560 / u.naturalWidth, 230 / u.naturalHeight); x.drawImage(u, X + 651, L - 12 - u.naturalHeight * f, u.naturalWidth * f, u.naturalHeight * f); }
  x.strokeStyle = '#000'; x.lineWidth = 2; x.beginPath(); x.moveTo(X, L); x.lineTo(X + B, L); x.stroke();
  font(26, true); x.fillText('Datum, Ort', X + 22, L + 36); x.fillText('Unterschrift, Firmenstempel', X + 651, L + 36);
  x.fillStyle = blau; font(27); x.fillText('Dieses Dokument dient als Übersicht der Leistungen, die im Zuge des Termins erbracht wurden.', X, L + 110, B);
  seiten.forEach((c, i) => { const g = c.getContext('2d'); g.fillStyle = '#8b95a5'; g.font = '26px Ubuntu,sans-serif'; g.textAlign = 'right'; g.fillText(`Seite ${i + 1} / ${seiten.length}`, 1530, 2272); });
  return seiten;
}

function berichtForm(b) {
  const r = reisen.find(x => x.id === b.reiseId), fest = !!b.unterschrift, dis = fest ? 'disabled' : '', bereich = (k, n) => `<label>${BFELD[k]}<textarea id="b_${k}" rows="${n}" ${dis}>${esc(bWert(b, k))}</textarea></label>`;
  rette(); oeffneDlg('Terminabschlussbericht', `${fest ? `<p class="hinweis">Unterschrieben am ${tag(b.signiertAm)}. Der Bericht ist deshalb gesperrt.</p>` : `<p class="hinweis">Kunde, Ort, Datum und Zeiten kommen aus der Reise. Du kannst alles ändern.</p>`}
    ${briefpapier ? '' : '<p class="hinweis rot">Euer Briefpapier fehlt noch. Wähle dafür einmal eure Word-Vorlage aus. <button type="button" class="btn voll" data-act="papierWahl">Word-Vorlage auswählen</button></p>'}
    <form id="bform" onsubmit="return false">${feld('b_kunde', 'Kunde', bWert(b, 'kunde'), 'text', dis)}${feld('b_durch', 'Durchführender', bWert(b, 'durch'), 'text', dis)}${feld('b_teilnehmer', 'Teilnehmer', bWert(b, 'teilnehmer'), 'text', dis)}${feld('b_ort', 'Ort', bWert(b, 'ort'), 'text', dis)}${feld('b_datum', 'Datum', bWert(b, 'datum'), 'text', dis)}${bereich('zeit', 2)}${feld('b_bezeichnung', 'Bezeichnung', bWert(b, 'bezeichnung'), 'text', dis)}
    <h2>Themen</h2><div id="themen"></div>${fest ? '' : '<button type="button" class="btn voll" id="themaNeu">Thema hinzufügen</button>'}</form>
    <h2>Vorschau</h2><div id="bvorschau"><p style="color:var(--t2)">Vorschau wird erstellt …</p></div>
    <h2>Unterschrift des Kunden</h2><button type="button" class="signfeld" id="signfeld" ${dis}>${fest ? `<img src="${esc(b.unterschrift)}" alt="Unterschrift">` : 'Hier tippen zum Unterschreiben'}</button>
    ${fest ? '<button type="button" class="btn voll" id="signweg">Unterschrift entfernen und bearbeiten</button>' : ''}
    <p class="hinweis rot" id="bfehler" role="alert" hidden></p><button type="button" class="btn ${fest ? 'cta' : ''} voll" id="bsend" disabled>PDF wird erstellt …</button><p style="color:var(--t3);margin-top:8px">Wähle im Teilen-Menü Outlook. Das PDF hängt dann an der Mail.</p><a class="btn voll" id="bdl" style="text-decoration:none" hidden>PDF speichern</a>
    <button type="button" class="btn rot voll" data-act="berichtLoeschen" data-id="${esc(b.id)}">Bericht löschen</button>`, 'Zurück', () => r ? reiseDetail(r) : dlg.close());
  delete dlg.dataset.beleg; dlg.dataset.bericht = b.id;
  let t, lauf = 0, datei; const k = $('#bsend');
  const male = async () => {
    const n = ++lauf; k.disabled = true; k.textContent = 'PDF wird erstellt …';
    try {
      const seiten = await berichtSeiten(bDaten(b)), jpgs = []; for (const c of seiten) { jpgs.push(await toBlob(c, .88)); c.width = c.height = 0; }
      const pdf = await pdfAusJpg('Terminabschlussbericht ' + bWert(b, 'kunde'), jpgs, A4); if (n !== lauf || !k.isConnected) return;
      const us = jpgs.map(j => URL.createObjectURL(j)); bildUrls.push(...us); $('#bvorschau').innerHTML = us.map((u, i) => `<img class="blatt" src="${u}" alt="Bericht, Seite ${i + 1}">`).join('');
      datei = new File([pdf], sauber('Terminabschlussbericht ' + bWert(b, 'kunde'), 'Terminabschlussbericht') + '.pdf', { type: 'application/pdf' });
      if (navigator.canShare?.({ files: [datei] })) { k.disabled = false; k.textContent = fest ? 'An Outlook übergeben' : 'Ohne Unterschrift an Outlook übergeben'; }
      else { k.textContent = 'Teilen auf diesem Gerät nicht möglich'; const u = URL.createObjectURL(datei); bildUrls.push(u); Object.assign($('#bdl'), { href: u, download: datei.name, hidden: false }); }
    } catch (e) { console.error(e); if (n === lauf && k.isConnected) { $('#bfehler').textContent = 'Das PDF konnte nicht erstellt werden: ' + (e?.message || e); $('#bfehler').hidden = false; k.textContent = 'An Outlook übergeben'; } }
  };
  const spaeter = () => { sichere('berichte', b); lauf++; k.disabled = true; clearTimeout(t); t = setTimeout(male, 700); };
  const maleThemen = () => {
    $('#themen').innerHTML = b.themen.map((x, i) => `<div class="thema"><label>Thema ${i + 1}<textarea rows="2" data-i="${i}" data-k="t" ${dis}>${esc(x.t)}</textarea></label><label>Bemerkung<textarea rows="2" data-i="${i}" data-k="b" ${dis}>${esc(x.b)}</textarea></label>${fest || b.themen.length < 2 ? '' : `<button type="button" class="jetzt" data-weg="${i}">Thema ${i + 1} entfernen</button>`}</div>`).join('');
    $('#themen').querySelectorAll('[data-weg]').forEach(w => w.onclick = () => { b.themen.splice(+w.dataset.weg, 1); maleThemen(); spaeter(); });
  };
  maleThemen(); male();
  if (!fest) $('#themaNeu').onclick = () => { b.themen.push({ t: '', b: '' }); maleThemen(); sichere('berichte', b); $(`#themen [data-i="${b.themen.length - 1}"]`).focus(); };
  $('#bform').oninput = ev => { const e = ev.target; if (e.dataset.k) b.themen[+e.dataset.i][e.dataset.k] = e.value; else b.felder[e.id.slice(2)] = e.value; spaeter(); };
  $('#signfeld').onclick = async () => {
    const u = await unterschreibe(bWert(b, 'kunde')); if (!u) return;
    clearTimeout(t); for (const f of Object.keys(BFELD)) b.felder[f] = bWert(b, f); b.unterschrift = u; b.signiertAm = iso(); await sichere('berichte', b); berichtForm(b); $('#signfeld').scrollIntoView({ block: 'center' }); toast('Unterschrift gespeichert');
  };
  if (fest) $('#signweg').onclick = async () => { if (await frage('Unterschrift entfernen?', 'Danach kannst du den Bericht ändern. Der Kunde muss ihn neu unterschreiben.', 'Entfernen', true)) { b.unterschrift = ''; b.signiertAm = ''; await sichere('berichte', b); berichtForm(b); } };
  k.onclick = () => navigator.share({ files: [datei] }).catch(e => { if (e.name !== 'AbortError') { $('#bfehler').textContent = 'Teilen nicht möglich: ' + (e.message || e.name); $('#bfehler').hidden = false; } });
}

/* ---------- Unterschrift: das ganze Handy wird zur Schreibfläche ----------
   Gerechnet wird immer im Querformat. Hält man das Handy hochkant, ist die Fläche um 90 Grad gedreht. */
function unterschreibe(kunde) {
  return new Promise(ok => {
    const D = $('#sign'), c = cv(1, 1), x = c.getContext('2d'); let W, H, hoch, linien = [], akt = null, fertig = null;
    D.innerHTML = `<div class="signui"><div class="signkopf"><button type="button" class="btn" id="sab">Abbrechen</button><b>${esc(kunde)}</b><button type="button" class="btn" id="sneu">Löschen</button><button type="button" class="btn cta" id="sok">Übernehmen</button></div><div class="signlinie">Bitte hier unterschreiben</div></div>`; D.prepend(c);
    const L = () => hoch ? H : W, S = () => hoch ? W : H, nachLog = (px, py) => hoch ? [py / L(), (W - px) / L()] : [px / L(), py / L()];
    const strich = (g, l, f, dx = 0, dy = 0) => { const p = l.map(([a, b]) => [a * f - dx, b * f - dy]); g.beginPath(); if (p.length < 2) { g.arc(p[0][0], p[0][1], g.lineWidth * .7, 0, 7); return g.fill(); } g.moveTo(...p[0]); for (let i = 1; i < p.length - 1; i++) g.quadraticCurveTo(...p[i], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2); g.lineTo(...p.at(-1)); g.stroke(); };
    const stil = (g, w) => { g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = '#10214a'; };
    const male = () => { const d = devicePixelRatio || 1; x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, W, H); if (hoch) x.transform(0, 1, -1, 0, W, 0); stil(x, 3); linien.forEach(l => strich(x, l, L())); $('#sok').disabled = $('#sneu').disabled = !linien.length; };
    const passe = () => { const d = devicePixelRatio || 1; W = D.clientWidth; H = D.clientHeight; hoch = H > W; c.width = W * d; c.height = H * d; const u = D.querySelector('.signui').style; u.width = L() + 'px'; u.height = S() + 'px'; u.transform = hoch ? `translateX(${W}px) rotate(90deg)` : 'none'; male(); };
    const pos = e => { const r = c.getBoundingClientRect(); return nachLog(e.clientX - r.left, e.clientY - r.top); };
    c.onpointerdown = e => { if (akt) return; e.preventDefault(); c.setPointerCapture(e.pointerId); $('.signlinie').textContent = 'Bitte hier unterschreiben'; akt = { id: e.pointerId, l: [pos(e)] }; linien.push(akt.l); male(); };
    c.onpointermove = e => { if (akt?.id !== e.pointerId) return; for (const q of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) akt.l.push(pos(q)); male(); };
    c.onpointerup = c.onpointercancel = e => { if (akt?.id === e.pointerId) akt = null; };
    const halt = e => { if (e.target === c) e.preventDefault(); }; D.addEventListener('touchmove', halt, { passive: false }); D.addEventListener('touchstart', halt, { passive: false });
    $('#sab').onclick = () => D.close(); $('#sneu').onclick = () => { linien = []; male(); };
    $('#sok').onclick = () => {
      const f = 1400, p = linien.flat(), a = Math.min(...p.map(q => q[0])) * f - 8, b = Math.min(...p.map(q => q[1])) * f - 8, w = Math.max(...p.map(q => q[0])) * f - a + 8, h = Math.max(...p.map(q => q[1])) * f - b + 8;
      if (Math.max(w, h) < 60) return $('.signlinie').textContent = 'Das ist zu klein. Bitte noch einmal unterschreiben';
      const o = cv(w, h), g = o.getContext('2d'); stil(g, 6); linien.forEach(l => strich(g, l, f, a, b)); fertig = o.toDataURL('image/png'); D.close();
    };
    addEventListener('resize', passe);
    D.onclose = () => { removeEventListener('resize', passe); D.removeEventListener('touchmove', halt); D.removeEventListener('touchstart', halt); D.innerHTML = ''; ok(fertig); };
    D.showModal(); passe();
  });
}

/* ---------- Briefpapier aus der Word-Vorlage ----------
   Es bleibt auf dem Gerät, weil die App-Dateien öffentlich im Repository liegen. */
async function bilderAusDocx(datei) {
  const buf = await datei.arrayBuffer(), v = new DataView(buf); let p = buf.byteLength - 22;
  while (p >= 0 && v.getUint32(p, true) !== 0x06054b50) p--; if (p < 0) throw Error('Das ist keine Word-Datei (.docx).');
  let z = v.getUint32(p + 16, true); const n = v.getUint16(p + 10, true), aus = [];
  for (let i = 0; i < n; i++) {
    const art = v.getUint16(z + 10, true), gr = v.getUint32(z + 20, true), nl = v.getUint16(z + 28, true), xl = v.getUint16(z + 30, true), cl = v.getUint16(z + 32, true), o = v.getUint32(z + 42, true), name = new TextDecoder().decode(new Uint8Array(buf, z + 46, nl));
    if (/^word\/media\/.*\.(png|jpe?g)$/i.test(name)) { const s = o + 30 + v.getUint16(o + 26, true) + v.getUint16(o + 28, true), roh = new Blob([new Uint8Array(buf, s, gr)]); aus.push(art === 0 ? await roh.arrayBuffer() : await new Response(roh.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); }
    z += 46 + nl + xl + cl;
  }
  return aus;
}
async function ladePapier(datei) {
  try {
    const alle1 = /\.docx$/i.test(datei.name) ? await bilderAusDocx(datei) : [await datei.arrayBuffer()]; let gut = null;
    for (const b of alle1) { const i = await ladeBild(b).catch(() => null); if (i && Math.abs(i.width / i.height - 210 / 297) < .02) { gut = b; break; } }
    if (!gut) throw Error('Darin ist kein ganzseitiges Briefpapier im Format DIN A4.');
    await tx(['einst'], s => s('einst').put({ id: 'briefpapier', bild: gut })); briefpapier = gut; toast('Briefpapier gespeichert');
    const b = berichte.find(x => x.id === dlg.dataset.bericht); if (dlg.open && b) berichtForm(b); else if ($('#papierda')) $('#papierda').textContent = 'Geladen';
  } catch (e) { console.error(e); toast(e.message || 'Die Datei lässt sich nicht lesen.', 6000); }
}

const C_AKT = {
  zeit: zeitForm, reiseForm: id => reiseForm(reisen.find(r => r.id === id)), reiseDetail: id => reiseDetail(reisen.find(r => r.id === id)),
  zFilter: f => { zFilter = f; zeige(); }, zSpringe: m => { zMonat = m; zFilter = 'offen'; zeige(); scrollTo(0, 0); },
  async zNach(id) { await trageNach(zeiten.filter(z => z.id === id), iso()); zeige(); toast('Als nachgetragen gespeichert'); },
  async zNachAlle() { const l = zeiten.filter(z => z.datum.startsWith(zMonat) && zOffen(z)); if (!await frage('Alle als nachgetragen markieren?', `${l.length} Zeiten im ${monatName(zMonat)}, zusammen ${std(sumZeit(l))}.`, 'Markieren')) return; await trageNach(l, iso()); zeige(); toast('Als nachgetragen gespeichert'); },
  zMonat: n => { zMonat = monatPlus(+n, zMonat); zeige(); }, papierWahl: () => $('#papier').click(), bericht: id => berichtForm(berichte.find(b => b.id === id)),
  async berichtNeu(id) { const b = { id: neueId(), reiseId: id, felder: {}, themen: [{ t: '', b: '' }], unterschrift: '', signiertAm: '' }; berichte.push(b); await sichere('berichte', b); berichtForm(b); },
  async berichtLoeschen(id) { const b = berichte.find(x => x.id === id); if (!await frage('Bericht löschen?', b.unterschrift ? 'Der unterschriebene Bericht wird endgültig entfernt.' : 'Der Entwurf wird endgültig entfernt.', 'Löschen', true)) return; berichte = berichte.filter(x => x !== b); await tx(['berichte'], s => s('berichte').delete(id)).catch(fehlerSpeichern); const r = reisen.find(x => x.id === b.reiseId); r ? reiseDetail(r) : dlg.close(); },
  async reiseLoeschen(id) {
    const z = zeiten.filter(x => x.reiseId === id), be = berichte.filter(x => x.reiseId === id), l = belege.filter(b => b.reiseId === id);
    if (!await frage('Reise löschen?', `Auch ${z.length === 1 ? '1 Zeit' : z.length + ' Zeiten'} und ${be.length === 1 ? '1 Bericht' : be.length + ' Berichte'} dieser Reise werden gelöscht. Die Belege bleiben erhalten, ohne Reise.`, 'Löschen', true)) return;
    l.forEach(b => b.reiseId = ''); reisen = reisen.filter(r => r.id !== id); zeiten = zeiten.filter(x => x.reiseId !== id); berichte = berichte.filter(x => x.reiseId !== id);
    await tx(['belege', 'reisen', 'zeiten', 'berichte'], s => { l.forEach(b => s('belege').put(b)); s('reisen').delete(id); z.forEach(x => s('zeiten').delete(x.id)); be.forEach(x => s('berichte').delete(x.id)); }).catch(fehlerSpeichern); dlg.close();
  }
};
