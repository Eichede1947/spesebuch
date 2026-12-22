// Bildverarbeitung, Texterkennung und PDF. Alles läuft auf dem Gerät.
const url = p => new URL(p, document.baseURI).href;
const cv = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.round(w), height: Math.round(h) });
const toBlob = (c, q = .85) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(Error('Bild')), 'image/jpeg', q));
const skripte = {};
const skript = p => skripte[p] ??= new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = url(p); s.onload = ok;
  s.onerror = () => { delete skripte[p]; no(Error('Datei fehlt: ' + p)); }; document.head.append(s);
});

async function ladeBild(blob, max = 2200) {
  const u = URL.createObjectURL(blob), i = new Image();
  try {
    i.src = u; await i.decode();
    const f = Math.min(1, max / Math.max(i.naturalWidth, i.naturalHeight));
    const c = cv(i.naturalWidth * f, i.naturalHeight * f);
    c.getContext('2d').drawImage(i, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(u); }
}

async function pdfSeiten(blob, max = 10) {
  const lib = await import(url('vendor/pdf.min.js'));
  lib.GlobalWorkerOptions.workerSrc = url('vendor/pdf.worker.min.js');
  const doc = await lib.getDocument({ data: await blob.arrayBuffer(), isEvalSupported: false }).promise;
  const seiten = []; let text = '';
  for (let n = 1; n <= Math.min(max, doc.numPages); n++) {
    const p = await doc.getPage(n), v0 = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: 1500 / Math.max(v0.width, v0.height) });
    const c = cv(v.width, v.height), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    await p.render({ canvasContext: x, viewport: v }).promise;
    seiten.push(c);
    let y = null;
    for (const t of (await p.getTextContent()).items) {
      if (y !== null && Math.abs(t.transform[5] - y) > 3) text += '\n';
      text += t.str + ' '; y = t.transform[5];
    }
    text += '\n';
  }
  return { seiten, text, gekuerzt: doc.numPages > max };
}

function drehe(c) {
  const d = cv(c.height, c.width), x = d.getContext('2d');
  x.translate(d.width, 0); x.rotate(Math.PI / 2); x.drawImage(c, 0, 0);
  return d;
}

// Zieht das Viereck (Ecken 0..1: lo, ro, ru, lu) zu einem geraden Rechteck.
function entzerre(src, ecken, scanlook) {
  const p = ecken.map(([x, y]) => [x * (src.width - 1), y * (src.height - 1)]);
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let w = Math.max(d(p[0], p[1]), d(p[3], p[2])), h = Math.max(d(p[0], p[3]), d(p[1], p[2]));
  const f = Math.min(1, 1800 / Math.max(w, h)); w = Math.max(20, Math.round(w * f)); h = Math.max(20, Math.round(h * f));
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = p;
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3, ax = x1 - x2, bx = x3 - x2, ay = y1 - y2, by = y3 - y2, det = ax * by - bx * ay || 1e-9;
  const g = (sx * by - bx * sy) / det, k = (ax * sy - sx * ay) / det;
  const a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, dd = y1 - y0 + g * y1, e = y3 - y0 + k * y3;
  const S = src.getContext('2d').getImageData(0, 0, src.width, src.height).data, W = src.width, H = src.height;
  const out = cv(w, h), ox = out.getContext('2d'), I = ox.createImageData(w, h), D = I.data;
  for (let j = 0, o = 0; j < h; j++) for (let i = 0; i < w; i++, o += 4) {
    const u = i / w, v = j / h, q = g * u + k * v + 1;
    const X = Math.min(W - 1.001, Math.max(0, (a * u + b * v + x0) / q)), Y = Math.min(H - 1.001, Math.max(0, (dd * u + e * v + y0) / q));
    const xi = X | 0, yi = Y | 0, fx = X - xi, fy = Y - yi, n = (yi * W + xi) * 4, m = n + W * 4;
    for (let c = 0; c < 3; c++) D[o + c] = (S[n + c] * (1 - fx) + S[n + 4 + c] * fx) * (1 - fy) + (S[m + c] * (1 - fx) + S[m + 4 + c] * fx) * fy;
    D[o + 3] = 255;
  }
  if (scanlook) {
    const hist = new Uint32Array(256), n = w * h;
    for (let o = 0; o < D.length; o += 4) hist[D[o] = (D[o] * 77 + D[o + 1] * 150 + D[o + 2] * 29) >> 8]++;
    const perz = q => { let s = 0, i = 0; while (i < 255 && (s += hist[i]) < n * q) i++; return i; };
    const lo = perz(.02), hi = Math.max(lo + 30, perz(.6));
    for (let o = 0; o < D.length; o += 4) D[o] = D[o + 1] = D[o + 2] = (D[o] - lo) * 255 / (hi - lo);
  }
  ox.putImageData(I, 0, 0);
  return out;
}

let leser;
async function lies(canvas) {
  await skript('vendor/tesseract.min.js');
  leser ??= Tesseract.createWorker('deu', 1, { workerPath: url('vendor/worker.min.js'), corePath: url('vendor'), langPath: url('vendor'), workerBlobURL: false, gzip: true });
  try { return (await (await leser).recognize(canvas)).data.text; } catch (e) { leser = null; throw e; }
}

function parseBetrag(s) {
  s = String(s ?? '').replace(/[^\d.,-]/g, '');
  if (!s) return null;
  if (s.includes(',') && s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

// Rät Händler, Datum, Betrag und Kategorie aus dem erkannten Text.
function deute(text) {
  const zeilen = text.split('\n').map(z => z.trim()).filter(Boolean), r = {};
  const zahlen = z => [...z.matchAll(/(?<![\d.,])\d{1,3}(?:[. ]?\d{3})*[.,] ?\d{2}(?![\d.,]*\d)/g)].map(m => parseBetrag(m[0].replace(/ /g, ''))).filter(Boolean);
  const nein = /mwst|ust|steuer|netto|gegeben|r[üu]ckgeld|zur[üu]ck|\bbar\b|rabatt|zwischen|zw-/i;
  const stufen = [/zu zahlen|gesamt|endbetrag|rechnungsbetrag|total/i, /summe|betrag/i, /eur|€/i, /./];
  for (const s of stufen) {
    const t = [];
    zeilen.forEach((z, i) => { if (s.test(z) && !nein.test(z)) { const a = zahlen(z); t.push(...(a.length || s === stufen[3] ? a : zahlen(zeilen[i + 1] || ''))); } });
    if (t.length) { r.betrag = Math.max(...t); break; }
  }
  for (const m of text.matchAll(/\b(\d{1,2})[.\/] ?(\d{1,2})[.\/] ?(20\d\d|\d\d)\b|\b(20\d\d)-(\d\d)-(\d\d)\b/g)) {
    const [j, mo, t] = m[4] ? [+m[4], +m[5], +m[6]] : [+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2], +m[1]];
    const d = new Date(j, mo - 1, t);
    if (d.getMonth() === mo - 1 && d.getDate() === t && d <= new Date() && j >= new Date().getFullYear() - 2) { r.datum = [j, String(mo).padStart(2, 0), String(t).padStart(2, 0)].join('-'); break; }
  }
  const h = zeilen.find(z => (z.match(/[a-zäöüß]/gi) || []).length >= 4 && !/rechnung|quittung|beleg|kopie|willkommen/i.test(z));
  if (h) r.haendler = h.replace(/[^\wäöüßÄÖÜ&.,' -]/g, '').trim().slice(0, 50);
  const arten = { Hotel: /hotel|übernacht|logis|zimmer|pension/i, 'Bahn, Flug, Taxi': /\bdb\b|bahn|fahrkarte|ticket|taxi|flug|lufthansa|airline|uber/i, 'Tanken, Parken': /tank|diesel|benzin|super e|parken|parkhaus|aral|shell|esso|maut/i, 'Essen, Bewirtung': /restaurant|gasth|café|cafe|bäck|speise|getränk|pizz|bistro|trinkgeld|bewirtung/i };
  for (const k in arten) if (arten[k].test(text)) { r.kategorie = k; break; }
  return r;
}

// Setzt den Vermerk unter das Belegbild, damit nichts auf dem Beleg verdeckt wird.
async function mitVermerk(blob, v) {
  await Promise.all([document.fonts.load('500 40px Ubuntu'), document.fonts.load('40px Ubuntu')]).catch(() => { });
  const bild = await ladeBild(blob, 1800), W = Math.max(bild.width, 700), s = W / 1000, m = cv(1, 1).getContext('2d');
  const F = `${44 * s}px Ubuntu,sans-serif`, breite = W - 150 * s, zeilen = [];
  m.font = F;
  for (const [k, w] of v.zeilen) {
    let z = k + ': ';
    for (let wort of String(w || '–').split(/\s+/)) {
      while (m.measureText(wort).width > breite && wort.length > 4) { zeilen.push(z + wort.slice(0, 30)); z = ''; wort = wort.slice(30); }
      if (m.measureText(z + wort).width > breite) { zeilen.push(z); z = ''; }
      z += wort + ' ';
    }
    zeilen.push(z);
  }
  const hoehe = (160 + zeilen.length * 58) * s, c = cv(W, bild.height + hoehe + 40 * s), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, c.height); x.drawImage(bild, (W - bild.width) / 2, 0);
  x.translate(0, bild.height + 20 * s); x.strokeStyle = x.fillStyle = '#1b3e78'; x.lineWidth = 6 * s;
  x.strokeRect(30 * s, 0, W - 60 * s, hoehe - 10 * s); x.lineWidth = 2 * s; x.strokeRect(40 * s, 10 * s, W - 80 * s, hoehe - 30 * s);
  x.font = `500 ${60 * s}px Ubuntu,sans-serif`; x.fillText(v.titel, 72 * s, 82 * s, W - 144 * s);
  x.font = F; zeilen.forEach((z, i) => x.fillText(z, 72 * s, (148 + i * 58) * s));
  return c;
}

const latin = s => String(s ?? '').replace(/[–—]/g, '-').replace(/[„“”]/g, '"').replace(/’/g, "'").replace(/€/g, 'EUR').replace(/[^\x20-\xff]/g, c => c.normalize('NFD').replace(/[^\x20-\x7e]/g, '') || '?');

const ladeLogo = async () => { const i = new Image(); i.src = url('logo-full.png'); await i.decode(); return i; };
// Übersicht ohne Belegbilder, wird nur auf Wunsch als eigene Datei erstellt.
async function uebersichtPdf({ titel, kopf, gruppen, summe }) {
  await skript('vendor/jspdf.umd.min.js');
  const d = new jspdf.jsPDF({ unit: 'mm', format: 'a4' }); let y = 24;
  const t = (s, x, o) => d.text(latin(s), x, y, o), platz = n => { if (y + n > 282) { d.addPage(); y = 20; } };
  const kurz = (s, w) => { s = latin(s); if (d.getTextWidth(s) <= w) return s; while (s && d.getTextWidth(s + '...') > w) s = s.slice(0, -1); return s + '...'; };
  try { const l = await ladeLogo(); d.addImage(l, 'PNG', 144, 14, 50, 12.25); } catch (e) { console.warn(e); }
  d.setTextColor('#1b3e78').setFont('helvetica', 'bold').setFontSize(20); t(titel, 16); y += 12; d.setTextColor('#0d1117');
  d.setFont('helvetica', 'normal').setFontSize(11);
  for (const [k, w] of kopf) { d.splitTextToSize(latin(k + ': ' + w), 178).forEach(z => { t(z, 16); y += 5.6; }); }
  for (const g of gruppen) {
    y += 6; platz(28); d.setFont('helvetica', 'bold').setFontSize(12); t(kurz(g.name, 178), 16); y += 7; d.setFontSize(9).setFillColor('#1b3e78').rect(14, y - 4.6, 182, 7, 'F').setTextColor('#ffffff');
    t('Nr.', 16); t('Datum', 26); t('Händler', 48); t('Grund', 100); t('Betrag', 194, { align: 'right' }); y += 8; d.setTextColor('#0d1117');
    d.setFont('helvetica', 'normal').setFontSize(10);
    for (const z of g.zeilen) { platz(8); t(z.nr, 16); t(z.datum, 26); t(kurz(z.haendler, 49), 48); t(kurz(z.grund, 62), 100); t(z.betrag, 194, { align: 'right' }); y += 6; }
    d.setFont('helvetica', 'bold'); t('Zwischensumme', 100); t(g.summe, 194, { align: 'right' }); y += 4;
  }
  y += 6; platz(12); d.setLineWidth(.5).line(100, y - 5.5, 194, y - 5.5); d.setFontSize(13); t('Gesamt', 100); t(summe, 194, { align: 'right' });
  return d.output('blob');
}

// Genau ein Beleg je Datei. Mehrere Seiten gibt es nur, wenn der Beleg selbst mehrere hat.
async function belegPdf({ titel, seiten, vermerk }) {
  await skript('vendor/jspdf.umd.min.js');
  const d = new jspdf.jsPDF({ unit: 'mm', format: 'a4' });
  for (let i = 0; i < seiten.length; i++) {
    if (i) d.addPage();
    d.setFont('helvetica', 'normal').setFontSize(10).text(d.splitTextToSize(latin(titel + (seiten.length > 1 ? `, Seite ${i + 1}` : '')), 178)[0], 16, 14);
    const c = i ? await ladeBild(seiten[i], 1800) : await mitVermerk(seiten[0], vermerk);
    const f = Math.min(178 / c.width, 264 / c.height, .13), w = c.width * f, h = c.height * f;
    d.addImage(c.toDataURL('image/jpeg', .8), 'JPEG', 105 - w / 2, 19, w, h, undefined, 'FAST');
    c.width = 0;
  }
  return d.output('blob');
}
