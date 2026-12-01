// Export der Planviewer-Messungen/Beschriftungen als echte PDF-Kommentare (mit Erscheinungsbild)
// in eine Kopie des Original-PDF. Das Original wird nicht verändert.
import {
  PDFDocument, StandardFonts, PDFHexString, PDFString, PDFName,
  pushGraphicsState, popGraphicsState, setStrokingRgbColor, setFillingRgbColor, setLineWidth, setDashPattern,
  moveTo, lineTo, appendBezierCurve, closePath, stroke, fill, fillAndStroke, rectangle, setGraphicsState,
  beginText, endText, setFontAndSize, moveText, showText, setLineCap, setLineJoin, LineCapStyle, LineJoinStyle
} from 'pdf-lib';

const FS = 8;          // Schriftgröße der Beschriftungen in pt
const TICK = 3;        // halbe Strichlänge der Maßbegrenzung in pt

function rgb(hex) {
  const c = String(hex || '#ff5a1f').replace('#', '');
  return [parseInt(c.substr(0, 2), 16) / 255, parseInt(c.substr(2, 2), 16) / 255, parseInt(c.substr(4, 2), 16) / 255];
}
// Nur Zeichen, die Helvetica (WinAnsi) darstellen kann
function ansi(font, s) {
  s = String(s || '').replace(/Σ/g, 'Summe').replace(/[–—]/g, '-').replace(/[„“]/g, '"').replace(/[‚‘’]/g, "'").replace(/ /g, ' ');
  let out = '';
  for (const ch of s) { try { font.encodeText(ch); out += ch; } catch { out += '?'; } }
  return out;
}

class Ops {
  constructor() { this.ops = []; this.minX = Infinity; this.minY = Infinity; this.maxX = -Infinity; this.maxY = -Infinity; }
  ext(x, y, pad = 0) { this.minX = Math.min(this.minX, x - pad); this.maxX = Math.max(this.maxX, x + pad); this.minY = Math.min(this.minY, y - pad); this.maxY = Math.max(this.maxY, y + pad); }
  push(...o) { this.ops.push(...o); }
  line(a, b) { this.push(moveTo(a[0], a[1]), lineTo(b[0], b[1])); this.ext(a[0], a[1], 2); this.ext(b[0], b[1], 2); }
  bbox() { return [this.minX - 2, this.minY - 2, this.maxX + 2, this.maxY + 2]; }
}

export async function exportPdfWithAnnotations({ srcBytes, pdfjsDoc, annotations, valueOf, typeName, author, title }) {
  const doc = await PDFDocument.load(srcBytes, { updateMetadata: false, ignoreEncryption: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontB = await doc.embedFont(StandardFonts.HelveticaBold);
  const ctx = doc.context;
  const gsFill = ctx.register(ctx.obj({ Type: 'ExtGState', ca: 0.15, CA: 1 }));
  const gsLabel = ctx.register(ctx.obj({ Type: 'ExtGState', ca: 0.92, CA: 1 }));
  const pages = doc.getPages();
  const vpCache = new Map();
  const vp = async (n) => { if (!vpCache.has(n)) vpCache.set(n, (await pdfjsDoc.getPage(n)).getViewport({ scale: 1 })); return vpCache.get(n); };
  let count = 0, nm = 0;
  const now = new Date();

  for (const a of annotations) {
    const pageNo = a.page || 1;
    const page = pages[pageNo - 1]; if (!page) continue;
    const v = await vp(pageNo);
    // Welt (Planviewer) → PDF-Benutzerraum
    const P = (p, o) => v.convertToPdfPoint(p.x + (o ? o.x : 0), -(p.y + (o ? o.y : 0)));
    const pts = a.pts.map(p => P(p));
    const off = a.off && (Math.abs(a.off.x) + Math.abs(a.off.y)) > 0 ? a.off : null;
    const D = off ? a.pts.map(p => P(p, off)) : pts;
    const col = rgb(a.color);
    const value = valueOf(a);
    const label = ansi(fontB, a.text && value ? `${a.text}: ${value}` : (a.text || value));
    const contents = `${typeName(a)}${value ? ': ' + value : ''}${a.text && a.type !== 'note' ? ' - ' + a.text : ''}${a.type === 'note' ? ': ' + a.text : ''}`;
    const o = new Ops();
    o.push(pushGraphicsState(), setLineCap(LineCapStyle.Round), setLineJoin(LineJoinStyle.Round), setStrokingRgbColor(...col), setFillingRgbColor(...col), setLineWidth(1));

    // Beschriftungskasten (farbig, weiße Schrift), mittig an (x,y), optional mehrzeilig
    const box = (x, y, text, bold = true, small = false) => {
      if (!text) return;
      const f = bold ? fontB : font, size = small ? FS - 1 : FS;
      const lines = String(text).split('\n').map(l => ansi(f, l));
      const w = Math.max(...lines.map(l => f.widthOfTextAtSize(l, size))) + 6, lh = size * 1.25, h = lh * lines.length + 3;
      const x0 = x - w / 2, y0 = y - h / 2;
      o.push(pushGraphicsState(), setGraphicsState('GSL'), setFillingRgbColor(...(small ? [0.12, 0.13, 0.16] : col)), rectangle(x0, y0, w, h), fill(), popGraphicsState());
      o.push(pushGraphicsState(), setFillingRgbColor(...(small ? [1, 1, 1] : textOn(col))), beginText(), setFontAndSize(bold ? 'F2' : 'F1', size));
      lines.forEach((l, i) => { o.push(moveText(i === 0 ? x0 + 3 : 0, i === 0 ? y0 + h - 2 - size : -lh), showText(f.encodeText(l))); });
      o.push(endText(), popGraphicsState());
      o.ext(x0, y0); o.ext(x0 + w, y0 + h);
    };
    const ticks = (p, q) => {
      const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * TICK, ny = dx / l * TICK;
      o.line([p[0] - nx, p[1] - ny], [p[0] + nx, p[1] + ny]); o.line([q[0] - nx, q[1] - ny], [q[0] + nx, q[1] + ny]);
    };
    const extLines = () => {
      if (!off) return;
      o.push(pushGraphicsState(), setLineWidth(0.5), setDashPattern([2, 1.5], 0));
      for (let i = 0; i < pts.length; i++) o.line(pts[i], D[i]);
      o.push(stroke(), popGraphicsState());
    };
    // Beschriftung neben einer Linie (wie in der Ansicht: auf die „obere“ Seite versetzt)
    const sideLabel = (p, q, text, small) => {
      const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1;
      let nx = -dy / l, ny = dx / l; if (ny < 0) { nx = -nx; ny = -ny; }
      box((p[0] + q[0]) / 2 + nx * (FS + 2), (p[1] + q[1]) / 2 + ny * (FS + 2), text, !small, small);
    };

    let dict;
    switch (a.type) {
      case 'dist': {
        extLines();
        o.line(D[0], D[1]); ticks(D[0], D[1]); o.push(stroke());
        sideLabel(D[0], D[1], label);
        dict = { Subtype: 'Line', L: [D[0][0], D[0][1], D[1][0], D[1][1]] };
        break;
      }
      case 'chain': {
        extLines();
        for (let i = 0; i < D.length - 1; i++) { o.line(D[i], D[i + 1]); ticks(D[i], D[i + 1]); }
        o.push(stroke());
        for (let i = 0; i < D.length - 1; i++) {
          const part = valueOf({ type: 'dist', pts: [a.pts[i], a.pts[i + 1]], page: a.page });
          sideLabel(D[i], D[i + 1], part, true);
        }
        const e = D[D.length - 1]; box(e[0] + 20, e[1] + 10, label);
        dict = { Subtype: 'PolyLine', Vertices: D.flat() };
        break;
      }
      case 'angle': {
        const [vx, p1, p2] = pts;
        o.line(p1, vx); o.line(vx, p2); o.push(stroke());
        const a1 = Math.atan2(p1[1] - vx[1], p1[0] - vx[0]), a2 = Math.atan2(p2[1] - vx[1], p2[0] - vx[0]);
        let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
        const r = Math.min(14, 0.45 * Math.min(Math.hypot(p1[0] - vx[0], p1[1] - vx[1]), Math.hypot(p2[0] - vx[0], p2[1] - vx[1])));
        if (r > 2) {
          const n = 12; o.push(moveTo(vx[0] + r * Math.cos(a1), vx[1] + r * Math.sin(a1)));
          for (let k = 1; k <= n; k++) { const t = a1 + d * k / n; o.push(lineTo(vx[0] + r * Math.cos(t), vx[1] + r * Math.sin(t))); }
          o.push(stroke());
        }
        const am = a1 + d / 2, rl = Math.max(r, 8) + 12;
        let lx = vx[0] + Math.cos(am) * rl, ly = vx[1] + Math.sin(am) * rl;
        if (off) { const q = P(a.pts[0], off); const dx = q[0] - vx[0], dy = q[1] - vx[1]; o.push(pushGraphicsState(), setLineWidth(0.5), setDashPattern([2, 1.5], 0)); o.line([lx, ly], [lx + dx, ly + dy]); o.push(stroke(), popGraphicsState()); lx += dx; ly += dy; }
        box(lx, ly, label);
        dict = { Subtype: 'PolyLine', Vertices: [p1[0], p1[1], vx[0], vx[1], p2[0], p2[1]] };
        break;
      }
      case 'area': {
        o.push(pushGraphicsState(), setGraphicsState('GSF'));
        pts.forEach((p, i) => o.push(i ? lineTo(p[0], p[1]) : moveTo(p[0], p[1]))); o.push(closePath(), fill(), popGraphicsState());
        pts.forEach((p, i) => o.push(i ? lineTo(p[0], p[1]) : moveTo(p[0], p[1]))); o.push(closePath(), stroke());
        pts.forEach(p => o.ext(p[0], p[1], 2));
        let cx = 0, cy = 0; pts.forEach(p => { cx += p[0] / pts.length; cy += p[1] / pts.length; });
        if (off) { const c0 = { x: 0, y: 0, z: 0 }; a.pts.forEach(p => { c0.x += p.x / a.pts.length; c0.y += p.y / a.pts.length; }); const q = P(c0, off); o.push(pushGraphicsState(), setLineWidth(0.5), setDashPattern([2, 1.5], 0)); o.line([cx, cy], q); o.push(stroke(), popGraphicsState()); cx = q[0]; cy = q[1]; }
        box(cx, cy, label);
        dict = { Subtype: 'Polygon', Vertices: pts.flat(), IC: col };
        break;
      }
      case 'note': {
        const [t, l] = pts;
        // Kasten für den Text
        const lines = String(a.text || '').split('\n').map(x => ansi(font, x));
        const w = Math.max(...lines.map(x => font.widthOfTextAtSize(x, FS + 1))) + 8, lh = (FS + 1) * 1.25, h = lh * lines.length + 4;
        const bx = l[0] - w / 2, by = l[1] - h / 2;
        // Hinweislinie + Pfeil bis zum Kasten
        const ang = Math.atan2(t[1] - l[1], t[0] - l[0]);
        o.line(l, t); o.push(stroke());
        o.push(moveTo(t[0], t[1]), lineTo(t[0] - 6 * Math.cos(ang - 0.35), t[1] - 6 * Math.sin(ang - 0.35)), lineTo(t[0] - 6 * Math.cos(ang + 0.35), t[1] - 6 * Math.sin(ang + 0.35)), closePath(), fill());
        o.push(pushGraphicsState(), setFillingRgbColor(1, 1, 1), setLineWidth(1), rectangle(bx, by, w, h), fillAndStroke(), popGraphicsState());
        o.push(pushGraphicsState(), setFillingRgbColor(...col), beginText(), setFontAndSize('F1', FS + 1));
        lines.forEach((x, i) => o.push(moveText(i === 0 ? bx + 4 : 0, i === 0 ? by + h - 2 - (FS + 1) : -lh), showText(font.encodeText(x))));
        o.push(endText(), popGraphicsState());
        o.ext(bx, by); o.ext(bx + w, by + h); o.ext(t[0], t[1], 6);
        dict = { Subtype: 'FreeText', IT: 'FreeTextCallout', CL: [t[0], t[1], l[0], l[1]], DA: PDFString.of(`/Helv ${FS + 1} Tf ${col.map(c => c.toFixed(3)).join(' ')} rg`), RD: [0, 0, 0, 0] };
        break;
      }
      case 'cloud': {
        const [p, q] = pts;
        const x0 = Math.min(p[0], q[0]), x1 = Math.max(p[0], q[0]), y0 = Math.min(p[1], q[1]), y1 = Math.max(p[1], q[1]);
        const C = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
        const K = 0.5523;
        o.push(setLineWidth(1.2), moveTo(x0, y0));
        for (let e = 0; e < 4; e++) {
          const [ax, ay] = C[e], [bx, by] = C[(e + 1) % 4];
          const L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(L / 10));
          const ux = (bx - ax) / L, uy = (by - ay) / L, nx = uy, ny = -ux; // nach außen (Rechteck gegen Uhrzeigersinn)
          for (let i = 0; i < n; i++) {
            const sx = ax + (bx - ax) * i / n, sy = ay + (by - ay) * i / n, ex = ax + (bx - ax) * (i + 1) / n, ey = ay + (by - ay) * (i + 1) / n;
            const r = Math.hypot(ex - sx, ey - sy) / 2, mx = (sx + ex) / 2, my = (sy + ey) / 2;
            // Halbkreis nach außen als zwei Bézierkurven
            o.push(appendBezierCurve(sx + nx * r * K, sy + ny * r * K, mx - ux * r * K + nx * r, my - uy * r * K + ny * r, mx + nx * r, my + ny * r));
            o.push(appendBezierCurve(mx + ux * r * K + nx * r, my + uy * r * K + ny * r, ex + nx * r * K, ey + ny * r * K, ex, ey));
            o.ext(mx + nx * r, my + ny * r, 2);
          }
        }
        o.push(closePath(), stroke());
        o.ext(x0, y0, 4); o.ext(x1, y1, 4);
        if (a.text) { const tw = fontB.widthOfTextAtSize(ansi(fontB, a.text), FS); box(x1 + tw / 2 + 8, y1 + 8, a.text); }
        dict = { Subtype: 'Square', BE: { S: 'C', I: 1 } };
        break;
      }
      default: continue;
    }
    o.push(popGraphicsState());
    const bb = o.bbox();
    const ap = ctx.register(ctx.formXObject(o.ops, {
      BBox: bb,
      Resources: { Font: { F1: font.ref, F2: fontB.ref }, ExtGState: { GSF: gsFill, GSL: gsLabel } }
    }));
    const annot = ctx.obj(Object.assign({
      Type: 'Annot', Rect: bb, C: col, F: 4, Border: [0, 0, 0],
      Contents: PDFHexString.fromText(contents),
      T: PDFHexString.fromText(author),
      Subj: PDFHexString.fromText(typeName(a)),
      NM: PDFHexString.fromText(`planviewer-${now.getTime()}-${++nm}`),
      M: PDFString.fromDate(now), CreationDate: PDFString.fromDate(now),
      AP: { N: ap }
    }, dict));
    // Wolke: Rechteck = Rahmen der Wolke
    if (a.type === 'cloud') annot.set(PDFName.of('RD'), ctx.obj([0, 0, 0, 0]));
    page.node.addAnnot(ctx.register(annot));
    count++;
  }
  if (title) { try { doc.setModificationDate(now); } catch { } }
  const bytes = await doc.save({ useObjectStreams: false });
  return { bytes, count };
}

// Ansicht (Bild) als einseitiges PDF – für DWG/DXF/IFC
export async function exportImagePdf({ pngBytes, widthPx, heightPx, caption, lines }) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const img = await doc.embedPng(pngBytes);
  const W = 1190.55, H = 841.89; // A3 quer
  const page = doc.addPage([W, H]);
  const m = 28, footer = 22;
  const s = Math.min((W - 2 * m) / widthPx, (H - 2 * m - footer) / heightPx);
  const w = widthPx * s, h = heightPx * s;
  page.drawImage(img, { x: (W - w) / 2, y: m + footer + (H - 2 * m - footer - h) / 2, width: w, height: h });
  page.drawText(ansi(font, caption), { x: m, y: m, size: 9, font });
  return await doc.save();
}

function textOn(c) { return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) > 0.63 ? [0.07, 0.07, 0.07] : [1, 1, 1]; }
