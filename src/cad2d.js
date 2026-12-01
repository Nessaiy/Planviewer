// Umwandlung einer DWG/DXF-Datenbank (libredwg-web) in eine 2D-Szene
// Ergebnis ist unabhängig vom Canvas: Pfadbefehle als Zahlenfolgen, Fangpunkte, Segmente, Texte.
import { aciToInt } from './aci.js';

export const FG = -7;          // "Vordergrundfarbe" (ACI 7): weiß auf dunkel, schwarz auf hell
export const OP_MOVE = 0, OP_LINE = 1, OP_ARC = 2, OP_CLOSE = 3, OP_ELL = 4;
export const SNAP_END = 1, SNAP_MID = 2, SNAP_CEN = 3, SNAP_QUAD = 4, SNAP_NODE = 5, SNAP_INS = 6;

const TAU = Math.PI * 2;
const MAX_DEPTH = 24;

class GrowF64 {
  constructor(n = 1024) { this.a = new Float64Array(n); this.n = 0; }
  push(...v) {
    if (this.n + v.length > this.a.length) { const b = new Float64Array(Math.max(this.a.length * 2, this.n + v.length)); b.set(this.a); this.a = b; }
    for (let i = 0; i < v.length; i++) this.a[this.n++] = v[i];
  }
  get() { return this.a.subarray(0, this.n); }
}
class GrowI32 {
  constructor(n = 1024) { this.a = new Int32Array(n); this.n = 0; }
  push(v) { if (this.n >= this.a.length) { const b = new Int32Array(this.a.length * 2); b.set(this.a); this.a = b; } this.a[this.n++] = v; }
  get() { return this.a.subarray(0, this.n); }
}

// ---------- MTEXT-Formatierung entfernen ----------
export function decodeSpecial(s) {
  return s
    .replace(/%%[cC]/g, 'Ø').replace(/%%[dD]/g, '°').replace(/%%[pP]/g, '±')
    .replace(/%%[uUoOkK]/g, '').replace(/%%%/g, '%')
    .replace(/%%(\d{3})/g, (m, n) => String.fromCharCode(parseInt(n, 10)))
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
}
export function plainMText(s) {
  if (!s) return [''];
  let t = s;
  t = t.replace(/\\U\+([0-9A-Fa-f]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  t = t.replace(/\\S([^;]*?)[\^#\/]([^;]*?);/g, '$1/$2');           // Brüche/Stapel
  t = t.replace(/\\[fFcCHhWwTtQqAap][^;]*;/g, '');                     // Schrift, Farbe, Höhe, Breite …
  t = t.replace(/\\[LlOoKkNn]/g, '');
  t = t.replace(/\\[Xx]/g, '\n');
  t = t.replace(/\\~/g, ' ');
  t = t.replace(/\\P/g, '\n');
  t = t.replace(/\\\\/g, '\u0001').replace(/\\\{/g, '\u0002').replace(/\\\}/g, '\u0003');
  t = t.replace(/[{}]/g, '');
  t = t.replace(/\u0001/g, '\\').replace(/\u0002/g, '{').replace(/\u0003/g, '}');
  t = t.replace(/\^I/g, '    ').replace(/\^J/g, '\n');
  return decodeSpecial(t).split('\n');
}

// ---------- Affine 2D-Matrix [a,b,c,d,e,f]:  x' = a x + c y + e ; y' = b x + d y + f ----------
const I = [1, 0, 0, 1, 0, 0];
function mul(m, n) { // m ∘ n
  return [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
}
function T(x, y) { return [1, 0, 0, 1, x, y]; }
function R(a) { const c = Math.cos(a), s = Math.sin(a); return [c, s, -s, c, 0, 0]; }
function S(x, y) { return [x, 0, 0, y, 0, 0]; }
function ocs(ext) { return (ext && ext.z < 0) ? S(-1, 1) : I; }
function det(m) { return m[0] * m[3] - m[1] * m[2]; }
function isSim(m) { return Math.abs(m[0] * m[0] + m[1] * m[1] - (m[2] * m[2] + m[3] * m[3])) < 1e-9 * (m[0] * m[0] + m[1] * m[1] + 1e-30) && Math.abs(m[0] * m[2] + m[1] * m[3]) < 1e-9 * (m[0] * m[0] + m[1] * m[1] + 1e-30); }

// ---------- Splines ----------
function nurbs(cp, knots, degree, weights, nSeg) {
  const n = cp.length - 1, p = degree;
  if (!knots || knots.length !== n + p + 2) return cp.map(q => [q.x, q.y]);
  const out = [];
  const u0 = knots[p], u1 = knots[n + 1];
  for (let i = 0; i <= nSeg; i++) {
    let u = u0 + (u1 - u0) * i / nSeg;
    if (i === nSeg) u = u1 - 1e-10 * (u1 - u0);
    let k = p;
    while (k < n && u >= knots[k + 1]) k++;
    const d = [];
    for (let j = 0; j <= p; j++) {
      const q = cp[k - p + j]; const w = weights && weights.length ? (weights[k - p + j] || 1) : 1;
      d.push([q.x * w, q.y * w, w]);
    }
    for (let r = 1; r <= p; r++) for (let j = p; j >= r; j--) {
      const idx = k - p + j;
      const den = knots[idx + p - r + 1] - knots[idx];
      const a = den === 0 ? 0 : (u - knots[idx]) / den;
      d[j] = [(1 - a) * d[j - 1][0] + a * d[j][0], (1 - a) * d[j - 1][1] + a * d[j][1], (1 - a) * d[j - 1][2] + a * d[j][2]];
    }
    out.push([d[p][0] / d[p][2], d[p][1] / d[p][2]]);
  }
  return out;
}

// Bogen aus Polylinien-Ausbuchtung (bulge)
function bulgeArc(x1, y1, x2, y2, b) {
  const th = 4 * Math.atan(b);
  const dx = x2 - x1, dy = y2 - y1, c = Math.hypot(dx, dy);
  if (c < 1e-12) return null;
  const r = c / (2 * Math.sin(th / 2));
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  const h = r * Math.cos(th / 2);
  const nx = -dy / c, ny = dx / c;
  const cx = mx + nx * h, cy = my + ny * h;
  const a0 = Math.atan2(y1 - cy, x1 - cx), a1 = Math.atan2(y2 - cy, x2 - cx);
  return { cx, cy, r: Math.abs(r), a0, a1, ccw: b > 0 };
}

export function buildScene2D(db, opts = {}) {
  const measure = opts.measureText || ((s, h) => s.length * h * 0.75);
  const header = db.header || {};
  const LTSCALE = header.LTSCALE || 1;

  // Layer
  const layers = [];
  const layerIdx = new Map();
  for (const l of (db.tables.LAYER && db.tables.LAYER.entries) || []) {
    let col;
    const ci = l.colorIndex;
    if (ci !== undefined && Math.abs(ci) >= 1 && Math.abs(ci) <= 255) col = Math.abs(ci) === 7 ? FG : aciToInt(ci);
    else if (typeof l.color === 'number') col = l.color;
    else col = FG;
    layerIdx.set(l.name.toUpperCase(), layers.length);
    layers.push({ name: l.name, color: col, visible: !(l.off || l.frozen || (ci !== undefined && ci < 0)), ltype: l.lineType || 'Continuous', count: 0 });
  }
  function getLayer(name) {
    const k = (name || '0').toUpperCase();
    if (!layerIdx.has(k)) { layerIdx.set(k, layers.length); layers.push({ name: name || '0', color: FG, visible: true, ltype: 'Continuous', count: 0 }); }
    return layerIdx.get(k);
  }
  getLayer('0');

  // Linientypen
  const ltypes = new Map();
  for (const lt of (db.tables.LTYPE && db.tables.LTYPE.entries) || []) {
    const pat = (lt.pattern || []).map(p => p.elementLength).filter(v => typeof v === 'number');
    if (pat.length >= 2 && pat.some(v => v !== 0)) ltypes.set(lt.name.toUpperCase(), pat);
  }

  // Blöcke
  const blocks = new Map();
  for (const b of (db.tables.BLOCK_RECORD && db.tables.BLOCK_RECORD.entries) || []) blocks.set(b.name, b);

  // Ausgabe
  const groups = new Map();
  const groupList = [];
  const texts = [];
  const segs = new GrowF64(1 << 16); const segL = new GrowI32(1 << 14);
  const pts = new GrowF64(1 << 14); const ptT = []; const ptL = new GrowI32(1 << 13);
  const infinite = []; // XLINE/RAY (für Ausdehnung ignoriert)
  const stats = { entities: 0, unsupported: {} };

  function group(layer, color, ltype, width, fillAlpha) {
    const key = layer + '|' + color + '|' + (ltype || '') + '|' + (width || 0) + '|' + (fillAlpha || 0);
    let g = groups.get(key);
    if (!g) {
      g = { layer, color, dash: ltype ? ltype.pat : null, dashScale: ltype ? ltype.scale : 1, width: width || 0, stroke: [], fill: [], fillAlpha: fillAlpha || 1 };
      groups.set(key, g); groupList.push(g);
    }
    return g;
  }

  function resolve(e, ctx) {
    let li = ctx.inBlock && (!e.layer || e.layer === '0') ? ctx.layer : getLayer(e.layer);
    const L = layers[li];
    let col;
    const ci = e.colorIndex;
    if (ci === undefined || ci === 256 || ci === null) col = L.color;
    else if (ci === 0) col = ctx.inBlock ? ctx.color : FG;
    else if (Math.abs(ci) >= 1 && Math.abs(ci) <= 255) col = Math.abs(ci) === 7 ? FG : aciToInt(ci);
    else if (typeof e.color === 'number' && e.color >= 0) col = e.color;
    else col = L.color;
    let ltName = e.lineType;
    if (!ltName || /^bylayer$/i.test(ltName)) ltName = L.ltype;
    else if (/^byblock$/i.test(ltName)) ltName = ctx.ltype || 'Continuous';
    const pat = ltName ? ltypes.get(String(ltName).toUpperCase()) : null;
    const lt = pat ? { name: ltName, pat, scale: LTSCALE * (e.lineTypeScale || 1) } : null;
    return { li, col, lt, ltName };
  }

  function addSeg(x1, y1, x2, y2, li) { segs.push(x1, y1, x2, y2); segL.push(li); }
  function addPt(x, y, t, li) { pts.push(x, y); ptT.push(t); ptL.push(li); }
  function tp(M, x, y) { return [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]]; }

  // Polylinie (bereits transformierte Punkte)
  function emitPoly(P, closed, g, li, snap = true) {
    if (P.length < 2) return;
    const s = g.stroke;
    s.push(OP_MOVE, P[0][0], P[0][1]);
    for (let i = 1; i < P.length; i++) s.push(OP_LINE, P[i][0], P[i][1]);
    if (closed) s.push(OP_CLOSE);
    if (!snap) return;
    const n = P.length;
    for (let i = 0; i < n - 1 + (closed ? 1 : 0); i++) {
      const a = P[i], b = P[(i + 1) % n];
      addSeg(a[0], a[1], b[0], b[1], li);
      addPt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, SNAP_MID, li);
    }
    for (let i = 0; i < n; i++) addPt(P[i][0], P[i][1], SNAP_END, li);
  }

  // Kreisbogen im lokalen System (ccw = gegen Uhrzeigersinn im lokalen System)
  function emitArc(M, cx, cy, r, a0, a1, ccw, g, li, isCircle, snap = true, cont = false) {
    if (!(r > 0)) return;
    let sweep;
    if (isCircle) { a0 = 0; a1 = TAU; sweep = TAU; }
    else {
      if (!ccw) { const t = a0; a0 = a1; a1 = t; }  // auf CCW normieren, Richtung merken
      sweep = a1 - a0; while (sweep <= 0) sweep += TAU; while (sweep > TAU + 1e-12) sweep -= TAU;
    }
    const s = g.stroke;
    const [cxw, cyw] = tp(M, cx, cy);
    const d = det(M);
    if (isSim(M)) {
      const sc = Math.sqrt(Math.abs(d));
      const rw = r * sc;
      const pa = tp(M, cx + r * Math.cos(a0), cy + r * Math.sin(a0));
      let w0 = Math.atan2(pa[1] - cyw, pa[0] - cxw);
      let w1 = d > 0 ? w0 + sweep : w0 - sweep;
      // Bei nicht-ccw-Originalrichtung Startpunkt umkehren, damit Polylinien zusammenhängend bleiben
      if (!isCircle && !ccw) {
        const pb = tp(M, cx + r * Math.cos(a1), cy + r * Math.sin(a1));
        const b0 = Math.atan2(pb[1] - cyw, pb[0] - cxw);
        w0 = b0; w1 = d > 0 ? b0 - sweep : b0 + sweep;
        if (!cont) s.push(OP_MOVE, pb[0], pb[1]);
        s.push(OP_ARC, cxw, cyw, rw, w0, w1, d > 0 ? 1 : 0);
      } else {
        if (!cont) s.push(OP_MOVE, cxw + rw * Math.cos(w0), cyw + rw * Math.sin(w0));
        s.push(OP_ARC, cxw, cyw, rw, w0, w1, d > 0 ? 0 : 1);
      }
      if (isCircle) s.push(OP_CLOSE);
    } else {
      const n = Math.max(16, Math.ceil(sweep / TAU * 128));
      const P = [];
      for (let i = 0; i <= n; i++) { const a = a0 + sweep * i / n; P.push(tp(M, cx + r * Math.cos(a), cy + r * Math.sin(a))); }
      if (!isCircle && !ccw) P.reverse();
      if (cont) { for (const p of P) s.push(OP_LINE, p[0], p[1]); }
      else { s.push(OP_MOVE, P[0][0], P[0][1]); for (let i = 1; i < P.length; i++) s.push(OP_LINE, P[i][0], P[i][1]); }
      if (isCircle) s.push(OP_CLOSE);
    }
    if (!snap) return;
    // Fangsegmente (Tessellierung) und Fangpunkte
    const n = Math.max(isCircle ? 16 : 2, Math.ceil(sweep / TAU * 64));
    let prev = null;
    for (let i = 0; i <= n; i++) {
      const a = a0 + sweep * i / n;
      const p = tp(M, cx + r * Math.cos(a), cy + r * Math.sin(a));
      if (prev) addSeg(prev[0], prev[1], p[0], p[1], li);
      prev = p;
    }
    addPt(cxw, cyw, SNAP_CEN, li);
    if (isCircle) {
      for (let k = 0; k < 4; k++) { const p = tp(M, cx + r * Math.cos(k * Math.PI / 2), cy + r * Math.sin(k * Math.PI / 2)); addPt(p[0], p[1], SNAP_QUAD, li); }
    } else {
      const p0 = tp(M, cx + r * Math.cos(a0), cy + r * Math.sin(a0));
      const p1 = tp(M, cx + r * Math.cos(a0 + sweep), cy + r * Math.sin(a0 + sweep));
      const pm = tp(M, cx + r * Math.cos(a0 + sweep / 2), cy + r * Math.sin(a0 + sweep / 2));
      addPt(p0[0], p0[1], SNAP_END, li); addPt(p1[0], p1[1], SNAP_END, li); addPt(pm[0], pm[1], SNAP_MID, li);
    }
  }

  // Polylinie mit Ausbuchtungen (lokale Koordinaten)
  function emitBulgePoly(M, V, closed, g, li, snap = true) {
    const n = V.length;
    if (n < 2) { return; }
    const hasBulge = V.some(v => v.bulge);
    if (!hasBulge) { emitPoly(V.map(v => tp(M, v.x, v.y)), closed, g, li, snap); return; }
    const s = g.stroke;
    const p0 = tp(M, V[0].x, V[0].y);
    s.push(OP_MOVE, p0[0], p0[1]);
    const cnt = closed ? n : n - 1;
    for (let i = 0; i < cnt; i++) {
      const a = V[i], b = V[(i + 1) % n];
      const pb = tp(M, b.x, b.y);
      if (a.bulge && Math.abs(a.bulge) > 1e-9) {
        const arc = bulgeArc(a.x, a.y, b.x, b.y, a.bulge);
        if (arc) {
          emitArc(M, arc.cx, arc.cy, arc.r, arc.a0, arc.a1, arc.ccw, g, li, false, snap, true);
          // Endpunkt sicherstellen
          s.push(OP_LINE, pb[0], pb[1]);
          continue;
        }
      }
      s.push(OP_LINE, pb[0], pb[1]);
      if (snap) {
        const pa = tp(M, a.x, a.y);
        addSeg(pa[0], pa[1], pb[0], pb[1], li);
        addPt((pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, SNAP_MID, li);
      }
    }
    if (closed) s.push(OP_CLOSE);
    if (snap) for (const v of V) { const p = tp(M, v.x, v.y); addPt(p[0], p[1], SNAP_END, li); }
  }

  function ellipsePoints(M, e, nFull = 128) {
    const c = e.center, mj = e.majorAxisEndPoint, ratio = e.axisRatio || 1;
    let s0 = e.startAngle || 0, s1 = e.endAngle;
    if (s1 === undefined || s1 === null) s1 = TAU;
    let sweep = s1 - s0; while (sweep <= 0) sweep += TAU; if (sweep > TAU) sweep = TAU;
    const n = Math.max(12, Math.ceil(sweep / TAU * nFull));
    const ux = mj.x, uy = mj.y, vx = -uy * ratio, vy = ux * ratio;
    const P = [];
    for (let i = 0; i <= n; i++) { const t = s0 + sweep * i / n; P.push(tp(M, c.x + ux * Math.cos(t) + vx * Math.sin(t), c.y + uy * Math.cos(t) + vy * Math.sin(t))); }
    return { P, full: Math.abs(sweep - TAU) < 1e-6 };
  }

  // ---------- Text ----------
  function addText(M, x, y, rot, h, lines, hAlign, vAnchor, wf, li, col, opt = {}) {
    if (!lines || !lines.length || !(h > 0)) return;
    if (lines.every(l => !l.trim())) return;
    const p = tp(M, x, y);
    const dx = M[0] * Math.cos(rot) + M[2] * Math.sin(rot), dy = M[1] * Math.cos(rot) + M[3] * Math.sin(rot);
    const ux = -Math.sin(rot), uy = Math.cos(rot);
    const hx = M[0] * ux + M[2] * uy, hy = M[1] * ux + M[3] * uy;
    let r = Math.atan2(dy, dx);
    const hw = h * Math.hypot(hx, hy);
    const wScale = Math.hypot(dx, dy) / Math.max(1e-12, Math.hypot(hx, hy));
    texts.push({ x: p[0], y: p[1], rot: r, h: hw, lines, hAlign, vAnchor, wf: (wf || 1) * wScale, li, col, spacing: opt.spacing || 1.6667, maxW: opt.maxW || 0 });
  }

  function wrapLines(lines, h, width) {
    if (!(width > 0)) return lines;
    const out = [];
    for (const line of lines) {
      if (measure(line, h) <= width * 1.02) { out.push(line); continue; }
      const words = line.split(' ');
      let cur = '';
      for (const w of words) {
        const test = cur ? cur + ' ' + w : w;
        if (cur && measure(test, h) > width * 1.02) { out.push(cur); cur = w; } else cur = test;
      }
      out.push(cur);
    }
    return out;
  }

  function textEntity(e, M, li, col, attrib) {
    const tb = attrib ? e.text : e;
    if (!tb) return;
    const str = decodeSpecial(String(tb.text || ''));
    const ha = tb.halign || 0, va = tb.valign || 0;
    let x = tb.startPoint.x, y = tb.startPoint.y;
    const useEnd = (ha !== 0 || va !== 0) && tb.endPoint && (tb.endPoint.x !== 0 || tb.endPoint.y !== 0 || (tb.startPoint.x === 0 && tb.startPoint.y === 0));
    let hAlign = 0, vAnchor = 'alphabetic';
    if (useEnd && ha !== 3 && ha !== 5) { x = tb.endPoint.x; y = tb.endPoint.y; }
    if (ha === 1 || ha === 4) hAlign = 1; else if (ha === 2) hAlign = 2;
    if (ha === 4) vAnchor = 'middle';
    if (va === 1) vAnchor = 'bottom'; else if (va === 2) vAnchor = 'middle'; else if (va === 3) vAnchor = 'top';
    let rot = tb.rotation || 0;
    let h = tb.textHeight || 1;
    if ((ha === 3 || ha === 5) && tb.endPoint) { rot = Math.atan2(tb.endPoint.y - y, tb.endPoint.x - x); }
    const Mo = mul(M, ocs(tb.extrusionDirection));
    addText(Mo, x, y, rot, h, [str], hAlign, vAnchor, tb.xScale || 1, li, col);
  }

  function mtextEntity(e, M, li, col) {
    const h = e.textHeight || 1;
    let rot = e.rotation || 0;
    if (e.direction && (Math.abs(e.direction.x) > 1e-12 || Math.abs(e.direction.y) > 1e-12)) rot = Math.atan2(e.direction.y, e.direction.x);
    const ap = e.attachmentPoint || 1;
    const hAlign = (ap - 1) % 3;
    const row = Math.floor((ap - 1) / 3);
    let lines = plainMText(e.text);
    lines = wrapLines(lines, h, e.rectWidth);
    const spacing = 1.6667 * (e.lineSpacing || 1);
    const vAnchor = row === 0 ? 'mtop' : row === 1 ? 'mmiddle' : 'mbottom';
    addText(mul(M, ocs(e.extrusionDirection)), e.insertionPoint.x, e.insertionPoint.y, rot, h, lines, hAlign, vAnchor, 1, li, col, { spacing });
  }

  // ---------- Schraffur ----------
  function hatchLoops(e) {
    const loops = [];
    for (const bp of e.boundaryPaths || []) {
      const P = [];
      if (bp.vertices) {
        const V = bp.vertices; const n = V.length;
        for (let i = 0; i < n; i++) {
          const a = V[i]; P.push([a.x, a.y]);
          if (a.bulge && (i < n - 1 || bp.isClosed)) {
            const b = V[(i + 1) % n];
            const arc = bulgeArc(a.x, a.y, b.x, b.y, a.bulge);
            if (arc) {
              let sw = arc.ccw ? arc.a1 - arc.a0 : arc.a0 - arc.a1; while (sw <= 0) sw += TAU;
              const k = Math.max(4, Math.ceil(sw / TAU * 64));
              for (let j = 1; j < k; j++) { const t = arc.a0 + (arc.ccw ? 1 : -1) * sw * j / k; P.push([arc.cx + arc.r * Math.cos(t), arc.cy + arc.r * Math.sin(t)]); }
            }
          }
        }
      } else if (bp.edges) {
        for (const ed of bp.edges) {
          if (ed.type === 1) { if (!P.length) P.push([ed.start.x, ed.start.y]); P.push([ed.end.x, ed.end.y]); }
          else if (ed.type === 2) {
            let a0 = ed.startAngle, a1 = ed.endAngle; const ccw = ed.isCCW !== false;
            // Winkel in DXF-Schraffurkanten in Grad oder Bogenmaß – libredwg liefert Bogenmaß
            if (Math.abs(a0) > TAU + 0.01 || Math.abs(a1) > TAU + 0.01) { a0 *= Math.PI / 180; a1 *= Math.PI / 180; }
            let sw = a1 - a0; while (sw <= 0) sw += TAU; if (sw > TAU) sw = TAU;
            const k = Math.max(4, Math.ceil(sw / TAU * 64));
            for (let j = 0; j <= k; j++) {
              let t = a0 + sw * j / k; if (!ccw) t = -t;
              P.push([ed.center.x + ed.radius * Math.cos(t), ed.center.y + ed.radius * Math.sin(t)]);
            }
          } else if (ed.type === 3) {
            const ux = ed.end.x, uy = ed.end.y, ratio = ed.lengthOfMinorAxis;
            const vx = -uy * ratio, vy = ux * ratio;
            let a0 = ed.startAngle, a1 = ed.endAngle; const ccw = ed.isCCW !== false;
            let sw = a1 - a0; while (sw <= 0) sw += TAU; if (sw > TAU) sw = TAU;
            const k = Math.max(6, Math.ceil(sw / TAU * 64));
            for (let j = 0; j <= k; j++) { let t = a0 + sw * j / k; if (!ccw) t = -t; P.push([ed.center.x + ux * Math.cos(t) + vx * Math.sin(t), ed.center.y + uy * Math.cos(t) + vy * Math.sin(t)]); }
          } else if (ed.type === 4) {
            const cp = (ed.controlPoints || []);
            if (cp.length >= 2) {
              const w = cp.map(c => c.weight || 1);
              for (const q of nurbs(cp, ed.knots, ed.degree || 3, w, Math.max(16, cp.length * 8))) P.push(q);
            } else for (const q of ed.fitDatum || []) P.push([q.x, q.y]);
          }
        }
      }
      if (P.length >= 3) loops.push(P);
    }
    return loops;
  }

  let hatchLineBudget = 400000;
  function hatchEntity(e, M, li, col) {
    const Mo = mul(M, ocs(e.extrusionDirection));
    const loops = hatchLoops(e);
    if (!loops.length) return;
    const solid = e.solidFill === 1 || /^solid$/i.test(e.patternName || '');
    if (solid || !(e.definitionLines && e.definitionLines.length)) {
      const g = group(li, col, null, 0, solid ? 1 : 0.25);
      for (const L of loops) {
        const P = L.map(p => tp(Mo, p[0], p[1]));
        g.fill.push(OP_MOVE, P[0][0], P[0][1]);
        for (let i = 1; i < P.length; i++) g.fill.push(OP_LINE, P[i][0], P[i][1]);
        g.fill.push(OP_CLOSE);
      }
      return;
    }
    // Musterlinien erzeugen (Scanline je Linienfamilie, gerade-ungerade-Regel)
    const g = group(li, col, null, 0, 0);
    const edges = [];
    for (const L of loops) for (let i = 0; i < L.length; i++) { const a = L[i], b = L[(i + 1) % L.length]; edges.push(a[0], a[1], b[0], b[1]); }
    let est = 0;
    const fams = [];
    for (const dl of e.definitionLines) {
      const th = dl.angle || 0;
      const dx = Math.cos(th), dy = Math.sin(th), nx = -dy, ny = dx;
      const sp = dl.offset.x * nx + dl.offset.y * ny;
      if (!(Math.abs(sp) > 1e-9)) continue;
      let smin = Infinity, smax = -Infinity;
      for (const L of loops) for (const p of L) { const s = p[0] * nx + p[1] * ny; if (s < smin) smin = s; if (s > smax) smax = s; }
      const cnt = (smax - smin) / Math.abs(sp);
      est += cnt;
      fams.push({ dl, dx, dy, nx, ny, sp, smin, smax });
    }
    if (est > 6000 || est > hatchLineBudget) {
      const gf = group(li, col, null, 0, 0.22);
      for (const L of loops) { const P = L.map(p => tp(Mo, p[0], p[1])); gf.fill.push(OP_MOVE, P[0][0], P[0][1]); for (let i = 1; i < P.length; i++) gf.fill.push(OP_LINE, P[i][0], P[i][1]); gf.fill.push(OP_CLOSE); }
      return;
    }
    hatchLineBudget -= est;
    for (const f of fams) {
      const { dl, dx, dy, nx, ny, sp, smin, smax } = f;
      const b0s = dl.base.x * nx + dl.base.y * ny;
      const kmin = Math.ceil((smin - b0s) / sp), kmax = Math.floor((smax - b0s) / sp);
      const k0 = Math.min(kmin, kmax), k1 = Math.max(kmin, kmax);
      const dash = (dl.dashLengths || []).filter(v => typeof v === 'number');
      const period = dash.reduce((a, v) => a + Math.abs(v), 0);
      for (let k = k0; k <= k1; k++) {
        const s = b0s + k * sp;
        const ts = [];
        for (let i = 0; i < edges.length; i += 4) {
          const s1 = edges[i] * nx + edges[i + 1] * ny, s2 = edges[i + 2] * nx + edges[i + 3] * ny;
          if ((s1 < s && s2 >= s) || (s2 < s && s1 >= s)) {
            const u = (s - s1) / (s2 - s1);
            const x = edges[i] + u * (edges[i + 2] - edges[i]), y = edges[i + 1] + u * (edges[i + 3] - edges[i + 1]);
            ts.push(x * dx + y * dy);
          }
        }
        if (ts.length < 2) continue;
        ts.sort((a, b) => a - b);
        const ox = dl.base.x + k * dl.offset.x, oy = dl.base.y + k * dl.offset.y;
        const t0 = ox * dx + oy * dy;
        const pt = (t) => tp(Mo, nx * s + dx * t, ny * s + dy * t);
        for (let i = 0; i + 1 < ts.length; i += 2) {
          const ta = ts[i], tb = ts[i + 1];
          if (!(period > 0) || dash.length < 2) {
            const A = pt(ta), B = pt(tb); g.stroke.push(OP_MOVE, A[0], A[1], OP_LINE, B[0], B[1]);
            continue;
          }
          let n0 = Math.floor((ta - t0) / period);
          let t = t0 + n0 * period, guard = 0;
          while (t < tb && guard++ < 5000) {
            for (const dlen of dash) {
              const len = Math.abs(dlen) || period * 0.01;
              const t2 = t + len;
              if (dlen >= 0) {
                const a = Math.max(t, ta), b = Math.min(t2, tb);
                if (b > a) { const A = pt(a), B = pt(b); g.stroke.push(OP_MOVE, A[0], A[1], OP_LINE, B[0], B[1]); }
              }
              t = dlen === 0 ? t : t2;
              if (dlen === 0) t += 0;
              if (t >= tb) break;
            }
          }
        }
      }
    }
  }

  // ---------- Hauptschleife ----------
  const entBoxes = []; // Ausdehnung je Hauptelement (für robuste Gesamtausdehnung)
  function walk(list, ctx) {
    if (ctx.depth > MAX_DEPTH) return;
    for (const e of list) {
      if (!e || e.isVisible === false) continue;
      const s0 = segs.n, t0 = texts.length, p0 = pts.n;
      try { entity(e, ctx); } catch (err) { stats.errors = (stats.errors || 0) + 1; }
      if (ctx.depth === 0) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        const A = segs.a;
        for (let i = s0; i < segs.n; i += 2) { const x = A[i], y = A[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (segs.n === s0) { const B = pts.a; for (let i = p0; i < pts.n; i += 2) { const x = B[i], y = B[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
        for (let i = t0; i < texts.length; i++) { const t = texts[i]; if (t.x < x0) x0 = t.x; if (t.x > x1) x1 = t.x; if (t.y < y0) y0 = t.y; if (t.y > y1) y1 = t.y; }
        if (x0 <= x1 && isFinite(x0) && isFinite(x1) && isFinite(y0) && isFinite(y1)) entBoxes.push(x0, y0, x1, y1);
      }
    }
  }

  function entity(e, ctx) {
    stats.entities++;
    const M = ctx.M;
    const { li, col, lt } = resolve(e, ctx);
    layers[li].count++;
    const cw = e.constantWidth > 0 ? e.constantWidth * Math.sqrt(Math.abs(det(M))) : 0;
    const g = () => group(li, col, lt, 0);
    switch (e.type) {
      case 'LINE': {
        const a = tp(M, e.startPoint.x, e.startPoint.y), b = tp(M, e.endPoint.x, e.endPoint.y);
        emitPoly([a, b], false, g(), li);
        break;
      }
      case 'LWPOLYLINE': {
        const closed = !!((e.flag & 1) || (e.flag & 512));
        const Mo = mul(M, ocs(e.extrusionDirection));
        emitBulgePoly(Mo, e.vertices || [], closed, cw ? group(li, col, lt, cw) : g(), li);
        break;
      }
      case 'POLYLINE2D': case 'POLYLINE3D': {
        let V = (e.vertices || []);
        if (e.flag & 64) { // Polyface: nur Kanten der Flächen
          const verts = V.filter(v => !(v.flag & 128) || (v.flag & 64));
          const faces = V.filter(v => (v.flag & 128) && !(v.flag & 64));
          for (const f of faces) {
            const idx = [f.polyfaceIndex0, f.polyfaceIndex1, f.polyfaceIndex2, f.polyfaceIndex3].filter(i => i);
            const P = idx.map(i => verts[Math.abs(i) - 1]).filter(Boolean).map(v => tp(M, v.x, v.y));
            if (P.length >= 2) emitPoly(P, true, g(), li);
          }
          break;
        }
        if (e.flag & 4) { const sf = V.filter(v => v.flag & 8); if (sf.length >= 2) V = sf; }
        else V = V.filter(v => !(v.flag & 16));
        const closed = !!(e.flag & 1);
        const Mo = e.type === 'POLYLINE2D' ? mul(M, ocs(e.extrusionDirection)) : M;
        emitBulgePoly(Mo, V.map(v => ({ x: v.x, y: v.y, bulge: e.type === 'POLYLINE2D' ? v.bulge : 0 })), closed, g(), li);
        break;
      }
      case 'ARC': {
        const Mo = mul(M, ocs(e.extrusionDirection));
        emitArc(Mo, e.center.x, e.center.y, e.radius, e.startAngle, e.endAngle, true, g(), li, false);
        break;
      }
      case 'CIRCLE': {
        const Mo = mul(M, ocs(e.extrusionDirection));
        emitArc(Mo, e.center.x, e.center.y, e.radius, 0, TAU, true, g(), li, true);
        break;
      }
      case 'ELLIPSE': {
        const { P, full } = ellipsePoints(M, e);
        const gg = g();
        emitPoly(P, full, gg, li, false);
        for (let i = 0; i < P.length - 1; i++) addSeg(P[i][0], P[i][1], P[i + 1][0], P[i + 1][1], li);
        const c = tp(M, e.center.x, e.center.y); addPt(c[0], c[1], SNAP_CEN, li);
        if (!full) { addPt(P[0][0], P[0][1], SNAP_END, li); addPt(P[P.length - 1][0], P[P.length - 1][1], SNAP_END, li); }
        break;
      }
      case 'SPLINE': {
        let P;
        if (e.controlPoints && e.controlPoints.length >= 2 && e.knots && e.knots.length) P = nurbs(e.controlPoints, e.knots, e.degree || 3, e.weights, Math.max(24, e.controlPoints.length * 10));
        else P = (e.fitPoints && e.fitPoints.length ? e.fitPoints : e.controlPoints || []).map(q => [q.x, q.y]);
        P = P.map(p => tp(M, p[0], p[1]));
        if (P.length >= 2) {
          emitPoly(P, !!(e.flag & 1), g(), li, false);
          for (let i = 0; i < P.length - 1; i++) addSeg(P[i][0], P[i][1], P[i + 1][0], P[i + 1][1], li);
          addPt(P[0][0], P[0][1], SNAP_END, li); addPt(P[P.length - 1][0], P[P.length - 1][1], SNAP_END, li);
        }
        break;
      }
      case 'POINT': {
        const p = tp(M, e.position.x, e.position.y);
        if (!/^defpoints$/i.test(layers[li].name)) addPt(p[0], p[1], SNAP_NODE, li);
        break;
      }
      case 'TEXT': textEntity(e, M, li, col, false); break;
      case 'ATTRIB': if (!(e.flags & 1)) textEntity(e, M, li, col, true); break;
      case 'MTEXT': mtextEntity(e, M, li, col); break;
      case 'ATTDEF': break; // Attributdefinitionen werden in Einfügungen nicht angezeigt
      case 'INSERT': {
        const blk = blocks.get(e.name);
        const bp = blk ? blk.basePoint || { x: 0, y: 0 } : { x: 0, y: 0 };
        const ip = tp(M, e.insertionPoint.x, e.insertionPoint.y);
        addPt(ip[0], ip[1], SNAP_INS, li);
        if (blk && blk.entities && blk.entities.length) {
          const cols = Math.max(1, e.columnCount || 1), rows = Math.max(1, e.rowCount || 1);
          const base = mul(M, ocs(e.extrusionDirection));
          for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
            let m = mul(base, T(e.insertionPoint.x, e.insertionPoint.y));
            m = mul(m, R(e.rotation || 0));
            m = mul(m, T(c * (e.columnSpacing || 0), r * (e.rowSpacing || 0)));
            m = mul(m, S(e.xScale || 1, e.yScale || 1));
            m = mul(m, T(-bp.x, -bp.y));
            walk(blk.entities, { M: m, inBlock: true, layer: li, color: col, ltype: lt ? lt.name : ctx.ltype, depth: ctx.depth + 1 });
          }
        }
        if (e.attribs) for (const a of e.attribs) { if (a && a.isVisible !== false) { const r2 = resolve(a, ctx); if (!(a.flags & 1)) textEntity(a, M, r2.li, r2.col, true); } }
        break;
      }
      case 'DIMENSION': {
        const blk = e.name && blocks.get(e.name);
        if (blk && blk.entities && blk.entities.length) {
          walk(blk.entities, { M, inBlock: true, layer: li, color: col, ltype: ctx.ltype, depth: ctx.depth + 1 });
        } else if (e.subDefinitionPoint1 && e.subDefinitionPoint2) {
          const a = tp(M, e.subDefinitionPoint1.x, e.subDefinitionPoint1.y), b = tp(M, e.subDefinitionPoint2.x, e.subDefinitionPoint2.y);
          emitPoly([a, b], false, g(), li);
          if (e.textPoint) addText(M, e.textPoint.x, e.textPoint.y, e.textRotation || 0, 2.5, [String(Math.round((e.measurement || Math.hypot(b[0] - a[0], b[1] - a[1])) * 100) / 100)], 1, 'middle', 1, li, col);
        }
        break;
      }
      case 'LEADER': {
        const P = (e.vertices || []).map(v => tp(M, v.x, v.y));
        emitPoly(P, false, g(), li);
        break;
      }
      case 'MULTILEADER': {
        for (const sec of e.leaderSections || []) {
          for (const ll of sec.leaderLines || []) {
            const P = (ll.vertices || []).map(v => tp(M, v.x, v.y));
            if (sec.lastLeaderLinePoint) P.push(tp(M, sec.lastLeaderLinePoint.x, sec.lastLeaderLinePoint.y));
            emitPoly(P, false, g(), li);
          }
          if (sec.lastLeaderLinePoint && sec.doglegVector && sec.doglegLength) {
            const a = sec.lastLeaderLinePoint;
            emitPoly([tp(M, a.x, a.y), tp(M, a.x + sec.doglegVector.x * sec.doglegLength, a.y + sec.doglegVector.y * sec.doglegLength)], false, g(), li);
          }
        }
        if (e.textContent && e.textAnchor) {
          const h = e.textHeight || 2.5;
          let rot = 0; if (e.textDirection) rot = Math.atan2(e.textDirection.y, e.textDirection.x);
          const lines = wrapLines(plainMText(e.textContent), h, e.textWidth || 0);
          addText(M, e.textAnchor.x, e.textAnchor.y, rot, h, lines, 0, 'mtop', 1, li, col, { spacing: 1.6667 * (e.textLineSpacingFactor || 1) });
        }
        break;
      }
      case 'SOLID': case 'TRACE': {
        const c = [e.corner1, e.corner2, e.corner4 || e.corner3, e.corner3].filter(Boolean);
        const Mo = mul(M, ocs(e.extrusionDirection));
        const P = c.map(p => tp(Mo, p.x, p.y));
        const gf = group(li, col, null, 0, 1);
        gf.fill.push(OP_MOVE, P[0][0], P[0][1]); for (let i = 1; i < P.length; i++) gf.fill.push(OP_LINE, P[i][0], P[i][1]); gf.fill.push(OP_CLOSE);
        break;
      }
      case '3DFACE': {
        const c = [e.corner1, e.corner2, e.corner3, e.corner4].filter(Boolean);
        emitPoly(c.map(p => tp(M, p.x, p.y)), true, g(), li);
        break;
      }
      case 'HATCH': hatchEntity(e, M, li, col); break;
      case 'XLINE': case 'RAY': {
        const p = e.firstPoint || e.basePoint || e.startPoint; const d = e.unitDirection || e.direction;
        if (!p || !d) break;
        infinite.push({ M, p, d, ray: e.type === 'RAY', li, col, lt });
        break;
      }
      case 'MLINE': {
        const V = e.vertices || [];
        const P = V.map(v => tp(M, (v.vertex || v).x, (v.vertex || v).y)).filter(p => isFinite(p[0]));
        if (P.length >= 2) emitPoly(P, false, g(), li);
        break;
      }
      case 'WIPEOUT': case 'VIEWPORT': case 'IMAGE': case 'OLE2FRAME': case '3DSOLID': case 'REGION': case 'BODY':
        stats.unsupported[e.type] = (stats.unsupported[e.type] || 0) + 1; break;
      case 'ACAD_TABLE': {
        const blk = e.name && blocks.get(e.name);
        if (blk && blk.entities) walk(blk.entities, { M: mul(M, T(0, 0)), inBlock: true, layer: li, color: col, ltype: ctx.ltype, depth: ctx.depth + 1 });
        else stats.unsupported[e.type] = (stats.unsupported[e.type] || 0) + 1;
        break;
      }
      default:
        stats.unsupported[e.type] = (stats.unsupported[e.type] || 0) + 1;
    }
  }

  walk(db.entities || [], { M: I, inBlock: false, layer: 0, color: FG, ltype: null, depth: 0 });

  // ---------- Ausdehnung (robust gegen Ausreißer, je Hauptelement) ----------
  // Schraffur-/Füllflächen in Ausdehnung einbeziehen
  let bbox = { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  const nb = entBoxes.length / 4;
  if (nb) {
    const xs = new Float64Array(nb * 2), ys = new Float64Array(nb * 2);
    for (let i = 0; i < nb; i++) { xs[2 * i] = entBoxes[4 * i]; xs[2 * i + 1] = entBoxes[4 * i + 2]; ys[2 * i] = entBoxes[4 * i + 1]; ys[2 * i + 1] = entBoxes[4 * i + 3]; }
    const full = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (let i = 0; i < xs.length; i++) { if (xs[i] < full.minX) full.minX = xs[i]; if (xs[i] > full.maxX) full.maxX = xs[i]; if (ys[i] < full.minY) full.minY = ys[i]; if (ys[i] > full.maxY) full.maxY = ys[i]; }
    bbox = full;
    if (nb >= 8) {
      const sx = Float64Array.from(xs).sort(), sy = Float64Array.from(ys).sort();
      const q = (a, p) => a[Math.min(a.length - 1, Math.max(0, Math.floor(p * (a.length - 1))))];
      const core = { minX: q(sx, 0.05), maxX: q(sx, 0.95), minY: q(sy, 0.05), maxY: q(sy, 0.95) };
      const w = Math.max(core.maxX - core.minX, core.maxY - core.minY, 1e-9);
      const lim = { minX: core.minX - 3 * w, maxX: core.maxX + 3 * w, minY: core.minY - 3 * w, maxY: core.maxY + 3 * w };
      const b2 = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
      let dropped = 0;
      for (let i = 0; i < nb; i++) {
        const x0 = entBoxes[4 * i], y0 = entBoxes[4 * i + 1], x1 = entBoxes[4 * i + 2], y1 = entBoxes[4 * i + 3];
        if (x0 >= lim.minX && x1 <= lim.maxX && y0 >= lim.minY && y1 <= lim.maxY) {
          if (x0 < b2.minX) b2.minX = x0; if (x1 > b2.maxX) b2.maxX = x1; if (y0 < b2.minY) b2.minY = y0; if (y1 > b2.maxY) b2.maxY = y1;
        } else dropped++;
      }
      if (dropped && isFinite(b2.minX)) { bbox = b2; bbox.trimmed = dropped; }
    }
  }
  const diag = Math.hypot(bbox.maxX - bbox.minX, bbox.maxY - bbox.minY) || 1;
  // Unendliche Linien als lange Segmente
  for (const inf of infinite) {
    const L = diag * 20;
    const a = tp(inf.M, inf.p.x - (inf.ray ? 0 : inf.d.x * L), inf.p.y - (inf.ray ? 0 : inf.d.y * L));
    const b = tp(inf.M, inf.p.x + inf.d.x * L, inf.p.y + inf.d.y * L);
    const gg = group(inf.li, inf.col, inf.lt, 0);
    gg.stroke.push(OP_MOVE, a[0], a[1], OP_LINE, b[0], b[1]);
    addSeg(a[0], a[1], b[0], b[1], inf.li);
  }

  return {
    layers, groups: groupList, texts,
    segs: segs.get(), segLayer: segL.get(),
    pts: pts.get(), ptType: Uint8Array.from(ptT), ptLayer: ptL.get(),
    bbox, units: header.INSUNITS || 0, stats
  };
}

function chunkMin(a) { const r = []; for (let i = 0; i < a.length; i += 50000) { let m = Infinity; for (let j = i; j < Math.min(a.length, i + 50000); j++) if (a[j] < m) m = a[j]; r.push(m); } return r.length ? r : [0]; }
function chunkMax(a) { const r = []; for (let i = 0; i < a.length; i += 50000) { let m = -Infinity; for (let j = i; j < Math.min(a.length, i + 50000); j++) if (a[j] > m) m = a[j]; r.push(m); } return r.length ? r : [0]; }
