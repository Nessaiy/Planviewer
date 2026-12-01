// 2D-Darstellung (Canvas) für DWG/DXF mit Fang
import { FG, OP_MOVE, OP_LINE, OP_ARC, OP_CLOSE, SNAP_END, SNAP_MID, SNAP_CEN, SNAP_QUAD, SNAP_NODE, SNAP_INS } from './cad2d.js';

export const SNAP_NAMES = { end: 'Endpunkt', mid: 'Mittelpunkt', cen: 'Zentrum', quad: 'Quadrant', node: 'Punkt', ins: 'Einfügepunkt', int: 'Schnittpunkt', perp: 'Lot', near: 'Nächster', face: 'Fläche', edge: 'Kante', vertex: 'Ecke' };
const PT_KIND = { [SNAP_END]: 'end', [SNAP_MID]: 'mid', [SNAP_CEN]: 'cen', [SNAP_QUAD]: 'quad', [SNAP_NODE]: 'node', [SNAP_INS]: 'ins' };

function css(c, bg) {
  if (bg === 'mono') return '#000';
  if (c === FG) return bg === 'dark' ? '#ffffff' : '#000000';
  if (bg === 'light') {
    // sehr helle Farben auf hellem Hintergrund abdunkeln (gelb, cyan …)
    let r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    if (lum > 140) { const f = 115 / lum; r = Math.round(r * f); g = Math.round(g * f); b = Math.round(b * f); }
    return `rgb(${r},${g},${b})`;
  }
  return '#' + (c & 0xffffff).toString(16).padStart(6, '0');
}

export class Viewer2D {
  constructor(canvas, onChange) {
    this.kind = '2d';
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.onChange = onChange || (() => {});
    this.scene = null;
    this.view = { cx: 0, cy: 0, z: 1 };
    this.bg = 'dark';
    this.dpr = window.devicePixelRatio || 1;
    this.snapModes = { end: true, mid: true, cen: true, quad: true, node: true, ins: false, int: true, perp: true, near: true };
    this.showText = true;
    this.showFills = true;
    this._raf = 0;
  }

  setScene(scene) {
    this.scene = scene;
    const b = scene.bbox;
    this.origin = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
    const ox = this.origin.x, oy = this.origin.y;
    for (const g of scene.groups) {
      g.path = g.stroke.length ? buildPath(g.stroke, ox, oy) : null;
      g.fillPath = g.fill.length ? buildPath(g.fill, ox, oy) : null;
    }
    this.buildIndex();
    this.zoomExtents();
  }

  buildIndex() {
    const s = this.scene, b = s.bbox;
    const w = Math.max(b.maxX - b.minX, b.maxY - b.minY, 1e-9);
    const N = 256;
    const cs = w / N;
    this.grid = { minX: b.minX - w * 0.5, minY: b.minY - w * 0.5, cs, nx: N * 2, ny: N * 2, segCells: new Map(), ptCells: new Map(), bigSegs: [] };
    const G = this.grid;
    const key = (i, j) => i * 100003 + j;
    const cell = (x, y) => [Math.floor((x - G.minX) / cs), Math.floor((y - G.minY) / cs)];
    const S = s.segs;
    for (let k = 0, n = S.length / 4; k < n; k++) {
      const x1 = S[4 * k], y1 = S[4 * k + 1], x2 = S[4 * k + 2], y2 = S[4 * k + 3];
      const [i0, j0] = cell(Math.min(x1, x2), Math.min(y1, y2));
      const [i1, j1] = cell(Math.max(x1, x2), Math.max(y1, y2));
      if ((i1 - i0 + 1) * (j1 - j0 + 1) > 2000 || i0 < 0 || j0 < 0 || i1 >= G.nx || j1 >= G.ny) { G.bigSegs.push(k); continue; }
      // entlang der Linie nur die berührten Zellen (grob über Abtastung)
      const len = Math.hypot(x2 - x1, y2 - y1);
      const steps = Math.max(1, Math.ceil(len / (cs * 0.5)));
      let last = -1;
      for (let t = 0; t <= steps; t++) {
        const x = x1 + (x2 - x1) * t / steps, y = y1 + (y2 - y1) * t / steps;
        const [i, j] = cell(x, y);
        const kk = key(i, j);
        if (kk === last) continue; last = kk;
        let arr = G.segCells.get(kk); if (!arr) G.segCells.set(kk, arr = []);
        if (arr[arr.length - 1] !== k) arr.push(k);
      }
    }
    const P = s.pts;
    for (let k = 0, n = P.length / 2; k < n; k++) {
      const [i, j] = cell(P[2 * k], P[2 * k + 1]);
      const kk = key(i, j);
      let arr = G.ptCells.get(kk); if (!arr) G.ptCells.set(kk, arr = []);
      arr.push(k);
    }
    G.key = key; G.cell = cell;
  }

  resize() {
    const r = this.canvas.parentElement.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.W = Math.max(1, r.width); this.H = Math.max(1, r.height);
    this.canvas.width = Math.round(this.W * this.dpr); this.canvas.height = Math.round(this.H * this.dpr);
    this.canvas.style.width = this.W + 'px'; this.canvas.style.height = this.H + 'px';
    this.draw();
  }

  zoomExtents() {
    if (!this.scene) return;
    const b = this.scene.bbox;
    const w = Math.max(b.maxX - b.minX, 1e-9), h = Math.max(b.maxY - b.minY, 1e-9);
    this.view.cx = (b.minX + b.maxX) / 2; this.view.cy = (b.minY + b.maxY) / 2;
    this.view.z = Math.min((this.W || 800) / w, (this.H || 600) / h) * 0.92;
    this.changed();
  }
  fitPoints(P) {
    if (!P.length) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of P) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const w = Math.max(x1 - x0, 1e-6), h = Math.max(y1 - y0, 1e-6);
    this.view.cx = (x0 + x1) / 2; this.view.cy = (y0 + y1) / 2;
    const zFit = Math.min(this.W / w, this.H / h) * 0.5;
    const b = this.scene.bbox;
    const zMin = Math.min(this.W / Math.max(b.maxX - b.minX, 1e-9), this.H / Math.max(b.maxY - b.minY, 1e-9));
    this.view.z = Math.max(zMin * 0.9, Math.min(zFit, zMin * 2000));
    this.changed();
  }

  changed() {
    // Bei großen Zeichnungen während Verschieben/Zoomen zunächst das zwischengespeicherte Bild verschieben
    if (this.lastDrawMs > 30 && this.cache && this.cacheView) {
      this.quickDraw();
      clearTimeout(this._full);
      this._full = setTimeout(() => { this.draw(); this.onChange(); }, 140);
    } else this.draw();
    this.onChange();
  }
  quickDraw() {
    const ctx = this.ctx, dpr = this.dpr, v = this.view, c = this.cacheView;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.bgColor(); ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const sc = v.z / c.z;
    const wx = c.cx - (this.W / 2) / c.z, wy = c.cy + (this.H / 2) / c.z; // Welt-Ecke oben links des Zwischenbilds
    const p = this.project({ x: wx, y: wy });
    ctx.imageSmoothingEnabled = sc < 1;
    ctx.drawImage(this.cache, p.x * dpr, p.y * dpr, this.cache.width * sc, this.cache.height * sc);
  }

  project(p) { const v = this.view; return { x: this.W / 2 + (p.x - v.cx) * v.z, y: this.H / 2 - (p.y - v.cy) * v.z }; }
  unproject(sx, sy) { const v = this.view; return { x: v.cx + (sx - this.W / 2) / v.z, y: v.cy - (sy - this.H / 2) / v.z, z: 0 }; }
  pixelSize() { return 1 / this.view.z; }

  zoomAt(sx, sy, f) {
    const p = this.unproject(sx, sy);
    this.view.z *= f;
    this.view.cx = p.x - (sx - this.W / 2) / this.view.z;
    this.view.cy = p.y + (sy - this.H / 2) / this.view.z;
    this.changed();
  }
  pan(dx, dy) { this.view.cx -= dx / this.view.z; this.view.cy += dy / this.view.z; this.changed(); }

  bgColor() { return this.bg === 'dark' ? '#1d2127' : '#ffffff'; }

  draw() {
    const t0 = performance.now();
    this._draw();
    this.lastDrawMs = performance.now() - t0;
    if (this.lastDrawMs > 30) {
      if (!this.cache) this.cache = document.createElement('canvas');
      if (this.cache.width !== this.canvas.width || this.cache.height !== this.canvas.height) { this.cache.width = this.canvas.width; this.cache.height = this.canvas.height; }
      this.cache.getContext('2d').drawImage(this.canvas, 0, 0);
      this.cacheView = Object.assign({}, this.view);
    }
  }

  _draw() {
    const ctx = this.ctx; const dpr = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.bgColor();
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const s = this.scene; if (!s) return;
    const v = this.view, z = v.z;
    const ox = this.origin.x, oy = this.origin.y;
    const a = z * dpr, e = (this.W / 2 - (v.cx - ox) * z) * dpr, f = (this.H / 2 + (v.cy - oy) * z) * dpr;
    ctx.setTransform(a, 0, 0, -a, e, f);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const L = s.layers;
    // Füllungen zuerst
    if (this.showFills) for (const g of s.groups) {
      if (!g.fillPath || !L[g.layer].visible) continue;
      ctx.globalAlpha = g.fillAlpha < 1 ? g.fillAlpha : (this.bg === 'mono' ? 0.35 : 0.85);
      ctx.fillStyle = css(g.color, this.bg);
      ctx.fill(g.fillPath, 'evenodd');
    }
    ctx.globalAlpha = 1;
    const hair = 1 / a;
    for (const g of s.groups) {
      if (!g.path || !L[g.layer].visible) continue;
      ctx.strokeStyle = css(g.color, this.bg);
      ctx.lineWidth = g.width > 0 ? Math.max(g.width, hair) : hair;
      if (g.dash) {
        const sc = g.dashScale || 1;
        const period = g.dash.reduce((q, x) => q + Math.abs(x), 0) * sc;
        if (period * z >= 6) ctx.setLineDash(g.dash.map(x => Math.max(Math.abs(x) * sc, hair * 1.5)));
        else ctx.setLineDash([]);
      } else ctx.setLineDash([]);
      ctx.stroke(g.path);
    }
    ctx.setLineDash([]);
    // Texte im Bildschirmraum
    if (this.showText) this.drawTexts(ctx);
  }

  drawTexts(ctx) {
    const s = this.scene, v = this.view, z = v.z, dpr = this.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = this.W, H = this.H, L = s.layers;
    let lastFont = '', lastFill = '';
    for (const t of s.texts) {
      if (!L[t.li].visible) continue;
      const hp = t.h * z;
      if (hp < 1.2) continue;
      const sx = W / 2 + (t.x - v.cx) * z, sy = H / 2 - (t.y - v.cy) * z;
      const ext = hp * Math.max(1, t.lines.length * t.spacing) + hp * 40;
      if (sx < -ext * 4 || sx > W + ext * 4 || sy < -ext * 4 || sy > H + ext * 4) continue;
      const fill = css(t.col, this.bg);
      if (fill !== lastFill) { ctx.fillStyle = fill; ctx.strokeStyle = fill; lastFill = fill; }
      const c = Math.cos(-t.rot), sn = Math.sin(-t.rot);
      ctx.setTransform(dpr * c * t.wf, dpr * sn * t.wf, -dpr * sn, dpr * c, dpr * sx, dpr * sy);
      const n = t.lines.length, sp = t.spacing * hp;
      let base0;
      switch (t.vAnchor) {
        case 'middle': base0 = hp / 2; break;
        case 'top': base0 = hp; break;
        case 'bottom': base0 = -0.3 * hp; break;
        case 'mtop': base0 = hp; break;
        case 'mmiddle': base0 = hp - (hp + (n - 1) * sp) / 2; break;
        case 'mbottom': base0 = -(n - 1) * sp; break;
        default: base0 = 0;
      }
      if (hp < 3.5) {
        // nur andeuten
        ctx.globalAlpha = 0.5;
        for (let i = 0; i < n; i++) {
          const len = t.lines[i].length * hp * 0.7;
          const x0 = t.hAlign === 0 ? 0 : t.hAlign === 1 ? -len / 2 : -len;
          ctx.fillRect(x0, base0 + i * sp - hp * 0.7, len, Math.max(0.6, hp * 0.6));
        }
        ctx.globalAlpha = 1;
      } else {
        const font = `${(hp / 0.716).toFixed(1)}px Arial, "Segoe UI", sans-serif`;
        if (font !== lastFont) { ctx.font = font; lastFont = font; }
        ctx.textAlign = t.hAlign === 0 ? 'left' : t.hAlign === 1 ? 'center' : 'right';
        ctx.textBaseline = 'alphabetic';
        for (let i = 0; i < n; i++) ctx.fillText(t.lines[i], 0, base0 + i * sp);
      }
    }
  }

  // ---------- Fang ----------
  // from: bereits gesetzter Punkt (für Lot-Fang)
  snapAt(sx, sy, from) {
    const s = this.scene;
    const cur = this.unproject(sx, sy);
    if (!s || !this.snapEnabled) return { p: cur, type: null };
    const G = this.grid, v = this.view;
    const R = 12 / v.z; // Fangradius in Zeichnungseinheiten
    const [i0, j0] = G.cell(cur.x - R, cur.y - R), [i1, j1] = G.cell(cur.x + R, cur.y + R);
    const L = s.layers, M = this.snapModes;
    let best = null, bestD = R;
    const consider = (x, y, type, pri = 0) => {
      const d = Math.hypot(x - cur.x, y - cur.y) - pri * R * 0.15;
      if (d < bestD) { bestD = d; best = { p: { x, y, z: 0 }, type }; }
    };
    const P = s.pts, PT = s.ptType, PL = s.ptLayer;
    const segSet = new Set();
    if ((i1 - i0) * (j1 - j0) < 4000) {
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const kk = G.key(i, j);
        const pc = G.ptCells.get(kk);
        if (pc) for (const k of pc) {
          if (!L[PL[k]].visible) continue;
          const kind = PT_KIND[PT[k]];
          if (!M[kind]) continue;
          consider(P[2 * k], P[2 * k + 1], kind, kind === 'end' || kind === 'cen' ? 1 : 0);
        }
        const sc = G.segCells.get(kk);
        if (sc) for (const k of sc) segSet.add(k);
      }
    }
    for (const k of G.bigSegs) segSet.add(k);
    const S = s.segs, SL = s.segLayer;
    const segs = [];
    for (const k of segSet) {
      if (!L[SL[k]].visible) continue;
      const x1 = S[4 * k], y1 = S[4 * k + 1], x2 = S[4 * k + 2], y2 = S[4 * k + 3];
      const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
      let t = l2 > 0 ? ((cur.x - x1) * dx + (cur.y - y1) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
      const px = x1 + t * dx, py = y1 + t * dy;
      const d = Math.hypot(px - cur.x, py - cur.y);
      if (d <= R) segs.push({ k, x1, y1, x2, y2, d, px, py });
    }
    segs.sort((a, b) => a.d - b.d);
    if (segs.length > 60) segs.length = 60;
    if (M.int) {
      for (let a = 0; a < segs.length; a++) for (let b = a + 1; b < segs.length; b++) {
        const A = segs[a], B = segs[b];
        const r = segInt(A.x1, A.y1, A.x2, A.y2, B.x1, B.y1, B.x2, B.y2);
        if (r) consider(r[0], r[1], 'int', 1);
      }
    }
    if (M.perp && from && segs.length) {
      for (const sg of segs.slice(0, 10)) {
        const dx = sg.x2 - sg.x1, dy = sg.y2 - sg.y1, l2 = dx * dx + dy * dy;
        if (!(l2 > 0)) continue;
        const t = ((from.x - sg.x1) * dx + (from.y - sg.y1) * dy) / l2;
        if (t < -1e-9 || t > 1 + 1e-9) continue;
        consider(sg.x1 + t * dx, sg.y1 + t * dy, 'perp', 0.5);
      }
    }
    if (best) return best;
    if (M.near && segs.length) return { p: { x: segs[0].px, y: segs[0].py, z: 0 }, type: 'near' };
    return { p: cur, type: null };
  }

  layerAt(sx, sy) {
    const s = this.scene; if (!s) return null;
    const cur = this.unproject(sx, sy);
    const G = this.grid, R = 6 / this.view.z;
    const [i, j] = G.cell(cur.x, cur.y);
    const S = s.segs, SL = s.segLayer, L = s.layers;
    let best = null, bd = R;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const sc = G.segCells.get(G.key(i + di, j + dj)); if (!sc) continue;
      for (const k of sc) {
        if (!L[SL[k]].visible) continue;
        const d = distSeg(cur.x, cur.y, S[4 * k], S[4 * k + 1], S[4 * k + 2], S[4 * k + 3]);
        if (d < bd) { bd = d; best = L[SL[k]].name; }
      }
    }
    return best;
  }

  snapshot() { return this.canvas; }

  // ---------- Ebene unter dem Mauszeiger ----------
  _worldTransform(ctx, dpr) {
    const v = this.view, z = v.z, ox = this.origin.x, oy = this.origin.y;
    const a = z * dpr, e = (this.W / 2 - (v.cx - ox) * z) * dpr, f = (this.H / 2 + (v.cy - oy) * z) * dpr;
    ctx.setTransform(a, 0, 0, -a, e, f);
    return a;
  }
  // Liefert den Index der Ebene unter (sx, sy) oder -1.  deep = auch Schraffurlinien prüfen (langsamer, nur bei Klick)
  layerHit(sx, sy, deep) {
    const s = this.scene; if (!s) return -1;
    const L = s.layers, cur = this.unproject(sx, sy), z = this.view.z;
    // 1) Linien/Bögen (Fangsegmente)
    const G = this.grid, R = 6 / z;
    const [i0, j0] = G.cell(cur.x - R, cur.y - R), [i1, j1] = G.cell(cur.x + R, cur.y + R);
    const S = s.segs, SL = s.segLayer;
    let best = -1, bd = R;
    const test = (k) => {
      if (!L[SL[k]].visible) return;
      const d = distSeg(cur.x, cur.y, S[4 * k], S[4 * k + 1], S[4 * k + 2], S[4 * k + 3]);
      if (d < bd) { bd = d; best = SL[k]; }
    };
    if ((i1 - i0 + 1) * (j1 - j0 + 1) < 400) {
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const sc = G.segCells.get(G.key(i, j)); if (sc) for (const k of sc) test(k); }
    }
    for (const k of G.bigSegs) test(k);
    if (best >= 0) return best;
    // 2) Texte (ungefährer Textrahmen)
    if (this.showText) {
      for (let n = s.texts.length - 1; n >= 0; n--) {
        const t = s.texts[n];
        if (!L[t.li].visible || t.h * z < 1.2) continue;
        const dx = cur.x - t.x, dy = cur.y - t.y;
        const c = Math.cos(-t.rot), sn = Math.sin(-t.rot);
        const lx = dx * c - dy * sn, ly = dx * sn + dy * c;
        const h = t.h, nL = t.lines.length, sp = t.spacing * h;
        const w = Math.max(...t.lines.map(l => l.length)) * h * 0.72 * t.wf;
        const x0 = t.hAlign === 0 ? 0 : t.hAlign === 1 ? -w / 2 : -w;
        let top;
        switch (t.vAnchor) { case 'middle': top = h / 2; break; case 'top': case 'mtop': top = 0; break; case 'bottom': top = h * 1.3; break;
          case 'mmiddle': top = (h + (nL - 1) * sp) / 2; break; case 'mbottom': top = h + (nL - 1) * sp; break; default: top = h; }
        const bottom = top - h - (nL - 1) * sp - 0.3 * h;
        const pad = 3 / z;
        if (lx >= x0 - pad && lx <= x0 + w + pad && ly <= top + pad && ly >= bottom - pad) return t.li;
      }
    }
    // 3) Füllflächen / Schraffuren
    const ctx = this.ctx, dpr = this.dpr;
    ctx.save();
    const a = this._worldTransform(ctx, dpr);
    let hit = -1;
    const px = sx * dpr, py = sy * dpr;
    if (deep) {
      ctx.lineWidth = 8 / a * dpr;
      for (let n = s.groups.length - 1; n >= 0 && hit < 0; n--) { const g = s.groups[n]; if (g.path && L[g.layer].visible && ctx.isPointInStroke(g.path, px, py)) hit = g.layer; }
    }
    if (hit < 0 && this.showFills) for (let n = s.groups.length - 1; n >= 0 && hit < 0; n--) { const g = s.groups[n]; if (g.fillPath && L[g.layer].visible && ctx.isPointInPath(g.fillPath, px, py, 'evenodd')) hit = g.layer; }
    ctx.restore();
    return hit;
  }

  // Ebene im Overlay hervorheben
  drawLayerHighlight(ctx, li, color) {
    const s = this.scene; if (!s || li < 0) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.save();
    const a = this._worldTransform(ctx, dpr);
    ctx.strokeStyle = color; ctx.fillStyle = color;
    ctx.lineWidth = 3 * dpr / a; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.globalAlpha = 0.9;
    for (const g of s.groups) {
      if (g.layer !== li) continue;
      if (g.path) ctx.stroke(g.path);
      if (g.fillPath) { ctx.globalAlpha = 0.35; ctx.fill(g.fillPath, 'evenodd'); ctx.globalAlpha = 0.9; }
    }
    ctx.restore();
    // Texte der Ebene markieren
    const v = this.view, z = v.z;
    ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = color; ctx.globalAlpha = 0.35;
    for (const t of s.texts) {
      if (t.li !== li || t.h * z < 1.2) continue;
      const sx = this.W / 2 + (t.x - v.cx) * z, sy = this.H / 2 - (t.y - v.cy) * z;
      if (sx < -500 || sx > this.W + 500 || sy < -500 || sy > this.H + 500) continue;
      const hp = t.h * z, w = Math.max(...t.lines.map(l => l.length)) * hp * 0.72 * t.wf;
      const c = Math.cos(-t.rot), sn = Math.sin(-t.rot);
      ctx.setTransform(dpr * c, dpr * sn, -dpr * sn, dpr * c, dpr * sx, dpr * sy);
      const x0 = t.hAlign === 0 ? 0 : t.hAlign === 1 ? -w / 2 : -w;
      const n = t.lines.length, sp = t.spacing * hp;
      let b0;
      switch (t.vAnchor) { case 'middle': b0 = hp / 2; break; case 'top': case 'mtop': b0 = hp; break; case 'bottom': b0 = -0.3 * hp; break;
        case 'mmiddle': b0 = hp - (hp + (n - 1) * sp) / 2; break; case 'mbottom': b0 = -(n - 1) * sp; break; default: b0 = 0; }
      ctx.fillRect(x0 - 2, b0 - hp * 1.15, w + 4, hp * 1.5 + (n - 1) * sp);
    }
    ctx.restore();
  }

  // Bildschirmverschiebung → Weltverschiebung
  screenDeltaToWorld(dx, dy) { return { x: dx / this.view.z, y: -dy / this.view.z, z: 0 }; }
}

function distSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - x1) * dx + (py - y1) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(x1 + t * dx - px, y1 + t * dy - py);
}
function segInt(x1, y1, x2, y2, x3, y3, x4, y4) {
  const d = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3);
  if (Math.abs(d) < 1e-12) return null;
  const t = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / d;
  const u = ((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) / d;
  const eps = 1e-9;
  if (t < -eps || t > 1 + eps || u < -eps || u > 1 + eps) return null;
  return [x1 + t * (x2 - x1), y1 + t * (y2 - y1)];
}

function buildPath(cmds, ox, oy) {
  const p = new Path2D();
  for (let i = 0; i < cmds.length;) {
    const op = cmds[i];
    if (op === OP_MOVE) { p.moveTo(cmds[i + 1] - ox, cmds[i + 2] - oy); i += 3; }
    else if (op === OP_LINE) { p.lineTo(cmds[i + 1] - ox, cmds[i + 2] - oy); i += 3; }
    else if (op === OP_ARC) { p.arc(cmds[i + 1] - ox, cmds[i + 2] - oy, cmds[i + 3], cmds[i + 4], cmds[i + 5], !!cmds[i + 6]); i += 7; }
    else if (op === OP_CLOSE) { p.closePath(); i += 1; }
    else i += 1;
  }
  return p;
}
