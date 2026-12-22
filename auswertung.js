'use strict';
/* Außendienstprämie und Auswertung. Grundlage sind immer die eingetragenen Zeiten. */
let aZeit = '', aKunde = '', aTyp = 'extern';
const kKey = r => (r?.kunde || r?.name || '').trim().toLowerCase();
const istExtern = r => !!r && r.typ !== 'intern';
const zuReise = z => reisen.find(r => r.id === z.reiseId);
const tageZahl = l => new Set(l.map(z => z.datum)).size;
const tageText = n => n === 1 ? '1 Tag' : n + ' Tage';
// Abrechnungszeitraum der Prämie: 1. Oktober bis 30. September, danach beginnt der nächste. AP_START ist der erste Monat.
const AP_START = 10;
const apJahr = m => { const [j, k] = m.split('-').map(Number); return k >= AP_START ? j : j - 1; };
const apMonate = j => [...Array(12).keys()].map(i => monatPlus(i, `${j}-${String(AP_START).padStart(2, 0)}`));
const apText = j => { const m = apMonate(j), e = tagPlus(monatPlus(1, m[11]) + '-01', -1); return `${tag(m[0] + '-01')} bis ${tag(e)}`; };
const apKurz = j => `${j}/${String(j + 1).slice(2)}`;
const imAp = (d, j) => apJahr(d.slice(0, 7)) === j;
const apZeiten = j => praemienZeiten('').filter(z => imAp(z.datum, j));
// Prämie gibt es nur für Zeiten vor Ort auf externen Reisen.
const praemienZeiten = m => zeiten.filter(z => z.art === 'vorort' && z.datum.startsWith(m) && istExtern(zuReise(z)));
// Es gilt der letzte Satz, der ab diesem Monat oder früher eingetragen ist. So bleiben alte Monate unverändert.
const satzFuer = m => { const s = (E.saetze || []).filter(x => x.ab <= m).sort((a, b) => b.ab.localeCompare(a.ab))[0]; return s ? +s.satz || 0 : 0; };
const praemie = z => Math.round(dauer(z) * satzFuer(z.datum.slice(0, 7)) / 60);
const sumPraemie = l => l.reduce((s, z) => s + praemie(z), 0);

const A_ANSICHT = {
  praemie() {
    zMonat ||= heuteM(); const ap = apJahr(zMonat), l = praemienZeiten(zMonat).sort((a, b) => b.datum.localeCompare(a.datum) || b.von.localeCompare(a.von)), satz = satzFuer(zMonat), jl = apZeiten(ap);
    const intern = zeiten.filter(z => z.art === 'vorort' && z.datum.startsWith(zMonat) && !istExtern(zuReise(z)));
    const ms = apMonate(ap), w = ms.map(m => satz || (E.saetze || []).length ? sumPraemie(praemienZeiten(m)) : sumZeit(praemienZeiten(m))), max = Math.max(1, ...w), mitGeld = (E.saetze || []).length > 0;
    const fehlend = reisen.filter(istExtern).flatMap(r => reiseTage(r).filter(t => !t.z && t.art === 'vorort' && t.datum.startsWith(zMonat) && t.datum <= iso()).map(t => zeitZeile(t, r, true)));
    const kpi = (t, a, b) => `<div><dt>${t}</dt><dd>${a}</dd><small>${b}</small></div>`;
    return `<section class="prognose"><div class="monatswahl" style="padding-top:0"><button data-act="zMonat" data-id="-12" aria-label="Voriger Abrechnungszeitraum">‹</button><h2>Abrechnung ${apKurz(ap)}</h2><button data-act="zMonat" data-id="12" aria-label="Nächster Abrechnungszeitraum">›</button></div>
      <p style="text-align:center;color:var(--t2);font-size:14px;margin-top:4px">${apText(ap)}</p>
      <p class="gross" style="margin-top:12px">${mitGeld ? geld(sumPraemie(jl)) : '–'}</p><p class="teil">${mitGeld ? `Gesamtprämie aus ${std(sumZeit(jl))} vor Ort an ${tageZahl(jl) === 1 ? '1 Tag' : tageZahl(jl) + ' Tagen'}` : 'Trage unten deinen Stundensatz ein, dann rechnet die App.'}</p>
      <div class="monate">${ms.map((m, i) => `<button data-act="pMonat" data-id="${m}" aria-pressed="${m === zMonat}" aria-label="${monatName(m)}: ${mitGeld ? geld(w[i]) : std(w[i])}"><span class="wert">${w[i] ? (mitGeld ? Math.round(w[i] / 100).toLocaleString('de-DE') : Math.round(w[i] / 60) + ' h') : '–'}</span><span class="saeule"><i class="voll" style="height:${w[i] / max * 100}%"></i></span><span class="mon">${monatName(m, 1)}</span></button>`).join('')}</div></section>
      <h2>${monatName(zMonat)}</h2><dl class="kpis" style="margin-top:0">${kpi('Prämie', mitGeld ? geld(sumPraemie(l)) : '–', mitGeld ? geld(satz) + ' pro Stunde' : 'Stundensatz fehlt')}${kpi('Vor Ort', std(sumZeit(l)), tageText(tageZahl(l)))}</dl>
      <h2>Stundensatz</h2><form id="satzform" class="satz" novalidate><div class="zwei">${feld('satz', `${E.waehrung === 'CHF' ? 'CHF' : 'Euro'} pro Stunde`, satz ? (satz / 100).toFixed(2).replace('.', ',') : '', 'text', 'inputmode="decimal" placeholder="0,00"')}<label>Gilt<select id="satzab"><option value="0000-00">für alle Monate</option>${[...new Set([heuteM(), monatPlus(1), zMonat, apMonate(ap)[0], apMonate(apJahr(heuteM()) + 1)[0]])].sort().map(m => `<option value="${m}" ${mitGeld && m === (zMonat > heuteM() ? zMonat : heuteM()) ? 'selected' : ''}>ab ${monatName(m)}</option>`).join('')}</select></label></div><button class="btn haupt voll">Stundensatz speichern</button></form>
      ${(E.saetze || []).length > 1 ? `<ul style="margin-top:14px">${[...E.saetze].sort((a, b) => b.ab.localeCompare(a.ab)).map(s => `<li class="zeile"><span>${s.ab === '0000-00' ? 'Von Anfang an' : 'Ab ' + monatName(s.ab)}</span><span class="betrag">${geld(+s.satz || 0)}</span></li>`).join('')}</ul>` : ''}
      ${fehlend.length ? `<h2>Zeit vor Ort fehlt noch</h2><ul>${fehlend.join('')}</ul>` : ''}
      <h2>Zeiten vor Ort im ${monatName(zMonat)}</h2>${l.length ? `<ul>${l.map(z => `<li><button class="zeile" data-act="zeit" data-id="${esc(z.id)}"><span><b>${esc(dName(zuReise(z)))}</b><small>${wtag(z.datum)}</small><small>${z.von} bis ${z.bis}${z.pause ? ` · ${z.pause} min Pause` : ''}</small></span><span class="betrag">${mitGeld ? geld(praemie(z)) : ''}<small style="display:block">${std(dauer(z))}</small></span></button></li>`).join('')}</ul>` : '<p style="color:var(--t2)">In diesem Monat sind noch keine Zeiten bei Kunden eingetragen.</p>'}
      ${intern.length ? `<p class="hinweis">${std(sumZeit(intern))} auf internen Reisen zählen nicht zur Prämie.</p>` : ''}
      <p style="color:var(--t2);margin-top:16px;font-size:14px">Berechnet aus der Zeit vor Ort ohne Pausen auf externen Reisen. Verbindlich ist die Abrechnung deines Arbeitgebers.</p>`;
  },
  auswertung() {
    const passtTyp = r => aTyp === 'alle' || (aTyp === 'extern') === istExtern(r), alleR = reisen.filter(passtTyp);
    const kunden = new Map(); alleR.forEach(r => { if (kKey(r) && !kunden.has(kKey(r))) kunden.set(kKey(r), r.kunde || r.name); });
    if (aKunde && !kunden.has(aKunde)) aKunde = '';
    const basis = zeiten.filter(z => z.art !== 'sonst' && zuReise(z) && passtTyp(zuReise(z))), monateDa = [...new Set(basis.map(z => z.datum.slice(0, 7)))].sort().reverse(), jahre = [...new Set([heuteM().slice(0, 4), ...monateDa.map(m => m.slice(0, 4))])].sort().reverse();
    const aps = [...new Set([apJahr(heuteM()), ...monateDa.map(apJahr)])].sort((a, b) => b - a), drin = d => aZeit.startsWith('ap') ? imAp(d, +aZeit.slice(2)) : d.startsWith(aZeit);
    if (aZeit && !jahre.includes(aZeit) && !monateDa.includes(aZeit) && !aps.some(j => aZeit === 'ap' + j)) aZeit = '';
    const imZeitraum = basis.filter(z => drin(z.datum)), l = imZeitraum.filter(z => !aKunde || kKey(zuReise(z)) === aKunde), v = l.filter(z => z.art === 'vorort'), f = l.filter(z => z.art !== 'vorort');
    const jeKunde = [...kunden].map(([k, name]) => { const x = imZeitraum.filter(z => kKey(zuReise(z)) === k), y = x.filter(z => z.art === 'vorort'); return { k, name, tage: tageZahl(y), min: sumZeit(y), reisen: new Set(x.map(z => z.reiseId)).size }; }).filter(x => x.reisen).sort((a, b) => b.tage - a.tage || b.min - a.min), maxT = Math.max(1, ...jeKunde.map(x => x.tage));
    const jeMonat = [...new Set(l.map(z => z.datum.slice(0, 7)))].sort().reverse().map(m => { const x = v.filter(z => z.datum.startsWith(m)); return { m, tage: tageZahl(x), min: sumZeit(x) }; }), maxM = Math.max(1, ...jeMonat.map(x => x.tage));
    const rs = alleR.filter(r => l.some(z => z.reiseId === r.id)).sort((a, b) => b.von.localeCompare(a.von)), offen = alleR.filter(r => !aKunde || kKey(r) === aKunde).flatMap(r => reiseTage(r).filter(t => !t.z && t.datum <= iso() && drin(t.datum))).length;
    const kpi = (t, a, b) => `<div><dt>${t}</dt><dd>${a}</dd><small>${b}</small></div>`, balken = (n, max) => `<i class="balken"><i style="width:${n / max * 100}%"></i></i>`;
    return `<div class="filter">${[['extern', 'Extern'], ['intern', 'Intern'], ['alle', 'Alle Reisen']].map(([k, t]) => `<button data-act="aTyp" data-id="${k}" aria-pressed="${k === aTyp}">${t}</button>`).join('')}</div>
      <div class="zwei" id="afilter"><label style="margin-top:6px">Kunde<select id="akunde"><option value="">Alle Kunden</option>${[...kunden].sort((a, b) => a[1].localeCompare(b[1], 'de')).map(([k, n]) => `<option value="${esc(k)}" ${k === aKunde ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label><label style="margin-top:6px">Zeitraum<select id="azeit"><option value="">Gesamt</option>${aps.map(j => `<option value="ap${j}" ${aZeit === 'ap' + j ? 'selected' : ''}>Abrechnung ${apKurz(j)}</option>`).join('')}${jahre.map(j => `<option value="${j}" ${j === aZeit ? 'selected' : ''}>Jahr ${j}</option>`).join('')}${monateDa.map(m => `<option value="${m}" ${m === aZeit ? 'selected' : ''}>${monatName(m)}</option>`).join('')}</select></label></div>
      <dl class="kpis">${kpi(aTyp === 'extern' ? 'Tage im Außendienst' : 'Reisetage', tageZahl(l), 'mit An- und Abreise')}${kpi(aTyp === 'extern' ? 'Tage beim Kunden' : 'Tage vor Ort', tageZahl(v), 'mit Zeit vor Ort')}${kpi('Stunden vor Ort', std(sumZeit(v)), v.length ? 'im Schnitt ' + std(Math.round(sumZeit(v) / tageZahl(v))) + ' pro Tag' : '')}${kpi('Reisezeit', std(sumZeit(f)), rs.length === 1 ? '1 Reise' : rs.length + ' Reisen')}</dl>
      ${offen ? `<p class="hinweis rot">${offen === 1 ? 'Eine Zeit ist' : offen + ' Zeiten sind'} noch nicht eingetragen und ${offen === 1 ? 'fehlt' : 'fehlen'} hier. Du findest sie in der Zeiterfassung unter „Fehlt noch“.</p>` : ''}
      ${!l.length ? '<p class="leer" style="color:var(--t2)">Für diese Auswahl sind keine Zeiten eingetragen.</p>' : `
      ${aKunde ? `<h2>Reisen zu ${esc(kunden.get(aKunde))}</h2><ul>${rs.map(r => { const x = v.filter(z => z.reiseId === r.id); return `<li><button class="zeile" data-act="reiseDetail" data-id="${esc(r.id)}"><span><b>${esc(dName(r))}</b><small>${tag(r.von)}${r.bis !== r.von ? ' bis ' + tag(r.bis) : ''}</small></span><span class="betrag">${tageText(tageZahl(x))}<small style="display:block">${std(sumZeit(x))}</small></span></button></li>`; }).join('')}</ul><button class="btn voll" data-act="aKunde" data-id="">Alle Kunden anzeigen</button>`
      : `<h2>Tage vor Ort je Kunde</h2><ul>${jeKunde.map(x => `<li><button class="zeile" data-act="aKunde" data-id="${esc(x.k)}"><span><b>${esc(x.name)}</b>${balken(x.tage, maxT)}<small>${x.reisen === 1 ? '1 Reise' : x.reisen + ' Reisen'}</small></span><span class="betrag">${tageText(x.tage)}<small style="display:block">${std(x.min)}</small></span></button></li>`).join('')}</ul>`}
      <h2>Tage vor Ort je Monat</h2><ul>${jeMonat.map(x => `<li class="zeile"><span><b>${monatName(x.m)}</b>${balken(x.tage, maxM)}</span><span class="betrag">${tageText(x.tage)}<small style="display:block">${std(x.min)}</small></span></li>`).join('')}</ul>`}`;
  }
};
const A_AKT = { pMonat: m => { zMonat = m; zeige(); }, aTyp: t => { aTyp = t; zeige(); }, aKunde: k => { aKunde = k; zeige(); scrollTo(0, 0); } };
document.addEventListener('change', e => { if (e.target.id === 'akunde') { aKunde = e.target.value; zeige(); } if (e.target.id === 'azeit') { aZeit = e.target.value; zeige(); } });
document.addEventListener('submit', async e => {
  if (e.target.id !== 'satzform') return; e.preventDefault();
  const c = parseBetrag($('#satz').value), ab = $('#satzab').value; if (!c) return toast('Bitte gib einen Betrag ein, zum Beispiel 15,00.');
  E.saetze = ab === '0000-00' ? [{ ab, satz: c }] : [...(E.saetze || []).filter(s => s.ab !== ab), { ab, satz: c }];
  await sichere('einst', E); zeige(); toast('Stundensatz gespeichert');
});
