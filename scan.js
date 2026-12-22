// Bildverarbeitung, Texterkennung und PDF. Alles läuft auf dem Gerät.
const url = p => new URL(p, document.baseURI).href;
const cv = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.round(w), height: Math.round(h) });
const toBlob = (c, q = .85) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(Error('Bild')), 'image/jpeg', q));
const skripte = {};
const skript = p => skripte[p] ??= new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = url(p); s.onload = ok;
  s.onerror = () => { delete skripte[p]; no(Error('Datei fehlt: ' + p)); }; document.head.append(s);
});

// Bilder liegen als ArrayBuffer im Speicher. Safari verliert Blobs aus der Datenbank mitunter nach einem Neustart.
const alsBild = x => x instanceof Blob ? x : new Blob([x], { type: new Uint8Array(x)[0] === 137 ? 'image/png' : 'image/jpeg' });
const bildAus = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(Error('Bild nicht lesbar')); i.src = src; });
const alsText = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(alsBild(b)); });
async function ladeBild(quelle, max = 2200) {
  const blob = alsBild(quelle), u = URL.createObjectURL(blob);
  try {
    const i = await bildAus(u).catch(async () => bildAus(await alsText(blob)));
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

// Sucht die größte helle, papierartige Fläche und liefert ihre vier Ecken (0..1), sonst null.
function findeEcken(src) {
  const f = 240 / Math.max(src.width, src.height), w = Math.max(8, Math.round(src.width * f)), h = Math.max(8, Math.round(src.height * f)), n = w * h, k = cv(w, h), x = k.getContext('2d');
  x.filter = 'none'; x.drawImage(src, 0, 0, w, h);
  const D = x.getImageData(0, 0, w, h).data, g = new Uint8Array(n), hist = new Float64Array(256);
  // Farbige Flächen (Holz, Stoff) zählen dunkler als weißes Papier gleicher Helligkeit.
  for (let i = 0; i < n; i++) { const r = D[i * 4], gr = D[i * 4 + 1], b = D[i * 4 + 2]; g[i] = Math.max(0, (r + gr + b) / 3 - (Math.max(r, gr, b) - Math.min(r, gr, b)) * .6); hist[g[i]]++; }
  let ges = 0, sB = 0, wB = 0, best = -1, grenze = 128; for (let i = 0; i < 256; i++) ges += i * hist[i];
  for (let i = 0; i < 256; i++) { wB += hist[i]; if (!wB || wB === n) continue; sB += i * hist[i]; const d = sB / wB - (ges - sB) / (n - wB), v = wB * (n - wB) * d * d; if (v > best) { best = v; grenze = i; } }
  const seen = new Uint8Array(n), stapel = new Int32Array(n); let fl = 0, e = null;
  for (let s0 = 0; s0 < n; s0++) {
    if (seen[s0] || g[s0] <= grenze) continue;
    let top = 0, z = 0, c = [[1e9], [-1e9], [-1e9], [1e9]]; stapel[top++] = s0; seen[s0] = 1;
    while (top) {
      const p = stapel[--top], px = p % w, py = (p / w) | 0, a = px + py, b = px - py; z++;
      if (a < c[0][0]) c[0] = [a, px, py]; if (b > c[1][0]) c[1] = [b, px, py]; if (a > c[2][0]) c[2] = [a, px, py]; if (b < c[3][0]) c[3] = [b, px, py];
      for (const [q, ok] of [[p - 1, px > 0], [p + 1, px < w - 1], [p - w, py > 0], [p + w, py < h - 1]]) if (ok && !seen[q] && g[q] > grenze) { seen[q] = 1; stapel[top++] = q; }
    }
    if (z > fl) { fl = z; e = c.map(t => [t[1], t[2]]); }
  }
  if (!e) return null;
  let quad = 0; for (let i = 0; i < 4; i++) { const [x0, y0] = e[i], [x1, y1] = e[(i + 1) % 4]; quad += x0 * y1 - x1 * y0; } quad = Math.abs(quad) / 2;
  // Nur übernehmen, wenn die Fläche groß genug ist und wirklich ein Viereck füllt.
  if (quad < n * .06 || fl < quad * .72 || fl > quad * 1.25) return null;
  if (quad > n * .96) return [[0, 0], [1, 0], [1, 1], [0, 1]];
  const mx = e.reduce((s, p) => s + p[0], 0) / 4, my = e.reduce((s, p) => s + p[1], 0) / 4, g1 = v => Math.min(1, Math.max(0, v));
  return e.map(([px, py]) => [g1((px + .5 + (mx - px) * .012) / w), g1((py + .5 + (my - py) * .012) / h)]);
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
    // Papierhelligkeit je Kachel bestimmen und herausrechnen, damit Schatten verschwinden und das Papier weiß wird.
    const K = 40, kw = Math.ceil(w / K) + 1, kh = Math.ceil(h / K) + 1, roh = new Float32Array(kw * kh), G = new Uint8Array(w * h);
    for (let i = 0, o = 0; i < G.length; i++, o += 4) G[i] = (D[o] * 77 + D[o + 1] * 150 + D[o + 2] * 29) >> 8;
    for (let ky = 0; ky < kh; ky++) for (let kx = 0; kx < kw; kx++) {
      const hist = new Uint16Array(256), xa = Math.max(0, kx * K - K), xb = Math.min(w, kx * K + K), ya = Math.max(0, ky * K - K), yb = Math.min(h, ky * K + K); let m = 0, z = 0, v = 255;
      for (let y = ya; y < yb; y += 3) for (let x = xa; x < xb; x += 3) { hist[G[y * w + x]]++; m++; }
      while (v > 0 && (z += hist[v]) < m * .25) v--;
      roh[ky * kw + kx] = Math.max(70, v);
    }
    for (let y = 0, i = 0; y < h; y++) {
      const fy = y / K, ky = fy | 0, ty = fy - ky;
      for (let x = 0; x < w; x++, i++) {
        const fx = x / K, kx = fx | 0, tx = fx - kx, a0 = ky * kw + kx, b0 = a0 + kw;
        const papier = (roh[a0] * (1 - tx) + roh[a0 + 1] * tx) * (1 - ty) + (roh[b0] * (1 - tx) + roh[b0 + 1] * tx) * ty;
        D[i * 4] = D[i * 4 + 1] = D[i * 4 + 2] = (G[i] / papier - .3) * 255 / .58;
      }
    }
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

// Legt eine Belegseite auf ein weißes DIN-A4-Blatt (200 dpi). Der Vermerk steht unter dem Beleg und verdeckt nichts.
const A4 = [1654, 2339];
async function a4Blatt(quelle, v) {
  await Promise.race([Promise.all([document.fonts.load('500 40px Ubuntu'), document.fonts.load('40px Ubuntu')]), new Promise(ok => setTimeout(ok, 1500))]).catch(() => { });
  const [W, H] = A4, R = 110, c = cv(W, H), x = c.getContext('2d'), innen = W - 2 * R, breite = innen - 90, zeilen = [], F = '38px Ubuntu,sans-serif';
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.font = F;
  for (const [k, w] of v?.zeilen || []) {
    let z = k + ': ';
    for (let wort of String(w || '–').split(/\s+/)) {
      while (x.measureText(wort).width > breite && wort.length > 4) { zeilen.push(z + wort.slice(0, 30)); z = ''; wort = wort.slice(30); }
      if (x.measureText(z + wort).width > breite) { zeilen.push(z); z = ''; }
      z += wort + ' ';
    }
    zeilen.push(z);
  }
  const hoehe = v ? 130 + zeilen.length * 52 : 0, platz = H - 2 * R - (v ? hoehe + 50 : 0), bild = await ladeBild(quelle, 2200);
  const f = Math.min(innen / bild.width, platz / bild.height, 1.4), bw = bild.width * f, bh = bild.height * f;
  x.imageSmoothingQuality = 'high'; x.drawImage(bild, (W - bw) / 2, R, bw, bh); bild.width = bild.height = 0;
  if (v) {
    x.translate(R, R + bh + 50); x.strokeStyle = x.fillStyle = '#1b3e78'; x.lineWidth = 6; x.strokeRect(3, 3, innen - 6, hoehe - 6); x.lineWidth = 2; x.strokeRect(13, 13, innen - 26, hoehe - 26);
    x.font = '500 52px Ubuntu,sans-serif'; x.fillText(v.titel, 45, 76, breite); x.font = F; zeilen.forEach((z, i) => x.fillText(z, 45, 134 + i * 52));
  }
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

// Baut ein PDF aus JPEG-Seiten in DIN A4, ohne Zusatzbibliothek, damit der Versand nie an einer fehlenden Datei scheitert.
async function pdfAusJpg(titel, jpgs, [w, h]) {
  const enc = new TextEncoder(), teile = [], pos = [0]; let laenge = 0;
  const dazu = t => { const b = typeof t === 'string' ? enc.encode(t) : t; teile.push(b); laenge += b.length; };
  const obj = (n, kopf, strom) => { pos[n] = laenge; dazu(`${n} 0 obj\n${kopf}\n`); if (strom) { dazu('stream\n'); dazu(strom); dazu('\nendstream\n'); } dazu('endobj\n'); };
  const hexa = '<FEFF' + titel.split('').map(c => c.charCodeAt(0).toString(16).padStart(4, '0')).join('') + '>', S = i => 4 + i * 3;
  dazu('%PDF-1.4\n'); dazu(new Uint8Array([37, 226, 227, 207, 211, 10]));
  obj(1, '<</Type/Catalog/Pages 2 0 R>>'); obj(2, `<</Type/Pages/Count ${jpgs.length}/Kids[${jpgs.map((_, i) => S(i) + ' 0 R').join(' ')}]>>`); obj(3, `<</Title ${hexa}/Producer(Aussenposten)>>`);
  for (let i = 0; i < jpgs.length; i++) {
    const jpg = new Uint8Array(await jpgs[i].arrayBuffer()), n = S(i), inhalt = enc.encode('q 595.28 0 0 841.89 0 0 cm /B Do Q');
    obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.28 841.89]/Resources<</XObject<</B ${n + 1} 0 R>>>>/Contents ${n + 2} 0 R>>`);
    obj(n + 1, `<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>`, jpg);
    obj(n + 2, `<</Length ${inhalt.length}>>`, inhalt);
  }
  const x = laenge;
  dazu(`xref\n0 ${pos.length}\n0000000000 65535 f \n${pos.slice(1).map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${pos.length}/Root 1 0 R/Info 3 0 R>>\nstartxref\n${x}\n%%EOF\n`);
  return new Blob(teile, { type: 'application/pdf' });
}

// Genau ein Beleg je Datei, jede Seite DIN A4.
async function belegPdf({ titel, seiten, vermerk }) {
  const jpgs = [];
  for (let i = 0; i < seiten.length; i++) { const c = await a4Blatt(seiten[i], i ? null : vermerk); jpgs.push(await toBlob(c, .82)); c.width = c.height = 0; }
  return pdfAusJpg(titel, jpgs, A4);
}
