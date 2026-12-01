// Messen und Beschriften – gemeinsam für 2D und 3D
export const TOOL_INFO = {
  select: { name: 'Auswählen', hint: 'Ziehen = Ansicht verschieben/drehen · Messung anklicken = auswählen · Umschalt+Ziehen oder Umschalt+Pfeiltasten = Messung verschieben · Entf = löschen' },
  layer: { name: 'Ebene finden', hint: ['Ebene finden: Linie, Text oder Schraffur anklicken · Umschalt+Klick = Ebene sofort ausblenden · Strg+Z = wieder einblenden'] },
  dist: { name: 'Strecke', hint: ['Strecke: Anfangspunkt anklicken', 'Strecke: Endpunkt anklicken (Umschalt = orthogonal)', 'Strecke: Lage der Maßlinie anklicken · Enter/Rechtsklick = Maßlinie direkt auf den Punkten'] },
  chain: { name: 'Kette', hint: ['Kette: ersten Punkt anklicken', 'Kette: weitere Punkte anklicken · Doppelklick/Enter/Rechtsklick = fertig'] },
  angle: { name: 'Winkel', hint: ['Winkel: Scheitelpunkt anklicken', 'Winkel: Punkt auf dem 1. Schenkel anklicken', 'Winkel: Punkt auf dem 2. Schenkel anklicken'] },
  calib: { name: 'Kalibrieren', hint: ['Kalibrieren: Anfang einer bekannten Strecke anklicken (z. B. eine Bemaßung im Plan)', 'Kalibrieren: Ende der bekannten Strecke anklicken'] },
  area: { name: 'Fläche', hint: ['Fläche: ersten Eckpunkt anklicken', 'Fläche: weitere Eckpunkte · Doppelklick/Enter/Rechtsklick = schließen'] },
  note: { name: 'Notiz', hint: ['Notiz: Pfeilspitze setzen (worauf zeigt die Notiz?)', 'Notiz: Position des Textes anklicken'] },
  cloud: { name: 'Wolke', hint: ['Wolke: erste Ecke anklicken', 'Wolke: gegenüberliegende Ecke anklicken'] }
};

const NEED = { dist: 3, angle: 3, note: 2, cloud: 2, calib: 2 };
let idSeq = Date.now() % 100000;

export function sub(a, b) { return { x: a.x - b.x, y: a.y - b.y, z: (a.z || 0) - (b.z || 0) }; }
export function len(v) { return Math.hypot(v.x, v.y, v.z || 0); }
function cross(a, b) { return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x }; }
function dot(a, b) { return a.x * b.x + a.y * b.y + (a.z || 0) * (b.z || 0); }

export function angleDeg(v, a, b) {
  const u = sub(a, v), w = sub(b, v);
  const lu = len(u), lw = len(w);
  if (!(lu > 0 && lw > 0)) return 0;
  return Math.acos(Math.max(-1, Math.min(1, dot(u, w) / (lu * lw)))) * 180 / Math.PI;
}
export function polyArea(P) {
  // Fläche eines (ebenen) Polygons im Raum: Newell
  let n = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length];
    const c = cross({ x: a.x, y: a.y, z: a.z || 0 }, { x: b.x, y: b.y, z: b.z || 0 });
    n.x += c.x; n.y += c.y; n.z += c.z;
  }
  return len(n) / 2;
}
export function polyLen(P, closed) {
  let s = 0;
  for (let i = 0; i < P.length - (closed ? 0 : 1); i++) s += len(sub(P[(i + 1) % P.length], P[i]));
  return s;
}

export class Annotations {
  constructor(host) {
    // host: { view(), fmt, unitToM(), askText(title, def), changed(), redraw(), color() }
    this.host = host;
    this.list = [];
    this.tool = 'select';
    this.pending = [];
    this.hover = null;
    this.selected = null;
    this.undo = [];
    this.redoStack = [];
  }

  setTool(t) { this.tool = t; this.pending = []; this.previewOff = null; this.host.redraw(); }
  hint() {
    const ti = TOOL_INFO[this.tool];
    if (this.tool === 'select') return ti.hint;
    if (this.tool === 'layer') return ti.hint[0];
    const n = Math.min(this.pending.length, ti.hint.length - 1);
    return ti.hint[n];
  }

  snapshot() { this.undo.push(JSON.stringify(this.list)); if (this.undo.length > 100) this.undo.shift(); this.redoStack = []; }
  undoLast() {
    if (this.pending.length) { this.pending.pop(); this.host.redraw(); return; }
    if (!this.undo.length) return;
    this.redoStack.push(JSON.stringify(this.list));
    this.list = JSON.parse(this.undo.pop()); this.selected = null; this.host.changed();
  }
  redo() {
    if (!this.redoStack.length) return;
    this.undo.push(JSON.stringify(this.list));
    this.list = JSON.parse(this.redoStack.pop()); this.host.changed();
  }

  add(a) { this.snapshot(); if (this.host.page && this.host.page() != null) a.page = this.host.page(); a.id = ++idSeq; a.created = new Date().toISOString(); this.list.push(a); this.selected = a.id; this.host.changed(); return a; }
  remove(id) { this.snapshot(); this.list = this.list.filter(a => a.id !== id); if (this.selected === id) this.selected = null; this.host.changed(); }
  clear() { if (!this.list.length) return; this.snapshot(); this.list = []; this.selected = null; this.host.changed(); }
  setText(id, text) { const a = this.list.find(x => x.id === id); if (!a || a.text === text) return; this.snapshot(); a.text = text; this.host.changed(); }
  setColor(id, color) { const a = this.list.find(x => x.id === id); if (!a) return; this.snapshot(); a.color = color; this.host.changed(); }
  // ---------- Verschieben ----------
  beginMove() { this.snapshot(); }
  moveBy(id, d) {
    const a = this.list.find(x => x.id === id); if (!a) return;
    const add = (p) => { p.x += d.x; p.y += d.y; p.z = (p.z || 0) + (d.z || 0); };
    if (a.type === 'note') add(a.pts[1]);
    else if (a.type === 'cloud') { add(a.pts[0]); add(a.pts[1]); }
    else {
      const o = a.off || { x: 0, y: 0, z: 0 };
      o.x += d.x; o.y += d.y; o.z = (o.z || 0) + (d.z || 0);
      if (a.type === 'dist') {
        // Maßlinie bleibt parallel: Anteil in Messrichtung entfernen
        const u = sub(a.pts[1], a.pts[0]); const l = len(u);
        if (l > 0) { const k = (o.x * u.x + o.y * u.y + o.z * u.z) / (l * l); o.x -= k * u.x; o.y -= k * u.y; o.z -= k * u.z; }
      }
      a.off = o;
    }
    this.host.changed(true);
  }

  load(list) { this.list = (list || []).map(a => Object.assign({}, a, { id: a.id || ++idSeq })); idSeq = Math.max(idSeq, ...this.list.map(a => a.id || 0)); this.undo = []; this.redoStack = []; this.selected = null; }

  // Orthogonal-Einschränkung relativ zum letzten Punkt
  constrain(p, shift) {
    if (!shift || !this.pending.length) return p;
    const q = this.pending[this.pending.length - 1];
    const d = sub(p, q);
    const ax = Math.abs(d.x), ay = Math.abs(d.y), az = Math.abs(d.z || 0);
    if (ax >= ay && ax >= az) return { x: p.x, y: q.y, z: q.z || 0 };
    if (ay >= ax && ay >= az) return { x: q.x, y: p.y, z: q.z || 0 };
    return { x: q.x, y: q.y, z: p.z || 0 };
  }

  // Versatz der Maßlinie senkrecht zur Messrichtung
  perpOff(P, d) {
    const o = { x: d.x, y: d.y, z: d.z || 0 };
    const u = sub(P[1], P[0]); const l = len(u);
    if (l > 0) { const k = (o.x * u.x + o.y * u.y + o.z * (u.z || 0)) / (l * l); o.x -= k * u.x; o.y -= k * u.y; o.z -= k * (u.z || 0); }
    return o;
  }
  // dritter Klick bei „Strecke“: Lage der Maßlinie (d = Versatz in Weltkoordinaten)
  async placeDim(d) {
    if (this.tool !== 'dist' || this.pending.length < 2) return;
    const P = this.pending.slice(0, 2); this.pending = []; this.previewOff = null;
    const off = d ? this.perpOff(P, d) : null;
    const a = { type: 'dist', pts: P, text: '', color: this.host.color() };
    if (off && len(off) > 0) a.off = off;
    this.add(a);
  }

  async click(p, shift) {
    if (this.tool === 'select' || this.tool === 'layer' || !p) return;
    if (this.tool === 'dist' && this.pending.length >= 2) return; // Lage wird über placeDim gesetzt
    p = this.constrain(p, shift);
    this.pending.push({ x: p.x, y: p.y, z: p.z || 0 });
    const need = NEED[this.tool];
    if (need && this.pending.length >= need) await this.finish();
    else this.host.redraw();
  }

  async finish() {
    const t = this.tool, P = this.pending;
    const color = this.host.color();
    if (t === 'calib' && P.length >= 2) { this.pending = []; this.host.redraw(); await this.host.calibrate(P[0], P[1]); return; }
    if (t === 'area' && P.length >= 3) { this.pending = []; this.add({ type: 'area', pts: P, text: '', color }); }
    else if (t === 'chain' && P.length >= 2) { this.pending = []; this.add({ type: 'chain', pts: P, text: '', color }); }
    else if (t === 'dist' && P.length >= 2) { this.previewOff = null; await this.placeDim(null); }
    else if (t === 'angle' && P.length >= 3) { this.pending = []; this.add({ type: 'angle', pts: P.slice(0, 3), text: '', color }); }
    else if (t === 'note' && P.length >= 2) {
      this.pending = [];
      this.host.redraw();
      const txt = await this.host.askText('Notiz', '');
      if (txt !== null && txt.trim()) this.add({ type: 'note', pts: P.slice(0, 2), text: txt, color });
      else this.host.redraw();
    } else if (t === 'cloud' && P.length >= 2) {
      this.pending = [];
      this.host.redraw();
      const txt = await this.host.askText('Text zur Wolke (optional)', '');
      if (txt !== null) this.add({ type: 'cloud', pts: P.slice(0, 2), text: txt || '', color });
      else this.host.redraw();
    } else { this.host.redraw(); }
  }

  cancel() { this.previewOff = null; if (this.pending.length) { this.pending = []; this.host.redraw(); return true; } return false; }

  // ---------- Werte ----------
  value(a) {
    const f = this.host.fmt, u = this.host.unitToM(a);
    const P = a.pts;
    const paper = this.host.isPaper && this.host.isPaper(a) ? ' (Papier)' : '';
    switch (a.type) {
      case 'dist': return P.length < 2 ? '' : f.len(len(sub(P[1], P[0])) * u) + paper;
      case 'chain': return 'Σ ' + f.len(polyLen(P, false) * u) + paper;
      case 'angle': return f.ang(angleDeg(P[0], P[1], P[2]));
      case 'area': return 'A = ' + f.area(polyArea(P) * u * u) + paper;
      default: return '';
    }
  }
  details(a) {
    const f = this.host.fmt, u = this.host.unitToM(a);
    const P = a.pts; const out = [];
    const view = this.host.view();
    if (a.type === 'dist') {
      const d = sub(P[1], P[0]);
      if (view && view.kind === '3d') {
        const D = this.host.axes3d(d);
        out.push(['ΔX', f.len(D.x * u)], ['ΔY', f.len(D.y * u)], ['ΔZ', f.len(D.z * u)]);
        const h = Math.hypot(D.x, D.y);
        out.push(['Horizontal', f.len(h * u)]);
        if (h > 1e-12) out.push(['Neigung', f.ang(Math.atan2(Math.abs(D.z), h) * 180 / Math.PI)]);
      } else {
        out.push(['ΔX', f.len(d.x * u)], ['ΔY', f.len(d.y * u)]);
        let w = Math.atan2(d.y, d.x) * 180 / Math.PI; if (w < 0) w += 360;
        out.push(['Richtung', f.ang(w)]);
      }
    } else if (a.type === 'chain') {
      for (let i = 0; i < P.length - 1; i++) out.push([`Teil ${i + 1}`, f.len(len(sub(P[i + 1], P[i])) * u)]);
    } else if (a.type === 'angle') {
      const w = angleDeg(P[0], P[1], P[2]);
      out.push(['Ergänzung', f.ang(360 - w)], ['zu 180°', f.ang(Math.abs(180 - w))]);
    } else if (a.type === 'area') {
      out.push(['Umfang', f.len(polyLen(P, true) * u)], ['Eckpunkte', String(P.length)]);
    }
    return out;
  }

  // ---------- Zeichnen ----------
  draw(ctx, W, H) {
    const view = this.host.view(); if (!view) return;
    this.boxes = new Map(); this.lines = new Map();
    const pg = this.host.page ? this.host.page() : null;
    for (const a of this.list) { if (pg != null && a.page != null && a.page !== pg) continue; this._cur = a.id; this.drawOne(ctx, view, a, a.id === this.selected); }
    this._cur = null;
    // Vorschau
    if (this.tool !== 'select' && this.pending.length) {
      const P = this.pending.slice();
      const dimStep = this.tool === 'dist' && P.length >= 2;
      if (this.hover && !dimStep) P.push(this.hover);
      const color = this.host.color();
      const tmp = { type: this.tool, pts: P, text: '', color, preview: true };
      if (dimStep && this.previewOff) tmp.off = this.perpOff(P, this.previewOff);
      if (this.tool === 'note') tmp.text = '…';
      if (this.tool === 'angle' && P.length < 3) tmp.type = 'polyline';
      if (this.tool === 'calib') tmp.type = 'dist';
      this.drawOne(ctx, view, tmp, false);
    }
  }

  drawOne(ctx, view, a, sel) {
    const S = a.pts.map(p => view.project(p));
    if (S.some(s => !s)) return;
    const col = a.color || '#ff5a1f';
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = col; ctx.fillStyle = col;
    ctx.lineWidth = sel ? 3 : 2;
    if (sel) { ctx.shadowColor = col; ctx.shadowBlur = 8; }
    if (a.preview) ctx.setLineDash([6, 4]);
    const dotAt = (s) => { ctx.beginPath(); ctx.arc(s.x, s.y, sel ? 4 : 3, 0, Math.PI * 2); ctx.fill(); };
    switch (a.type) {
      case 'polyline': {
        ctx.beginPath(); S.forEach((s, i) => i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y)); ctx.stroke();
        S.forEach(dotAt);
        break;
      }
      case 'dist': {
        if (S.length < 2) { S.forEach(dotAt); break; }
        const D = this.offPts(view, a);
        if (D !== S) this.extLines(ctx, S, D);
        ctx.beginPath(); ctx.moveTo(D[0].x, D[0].y); ctx.lineTo(D[1].x, D[1].y); ctx.stroke();
        ctx.setLineDash([]);
        this.ticks(ctx, D[0], D[1]);
        S.forEach(dotAt);
        this.remember(a, [[D[0], D[1]]]);
        this.label(ctx, (D[0].x + D[1].x) / 2, (D[0].y + D[1].y) / 2, this.labelText(a), col, sel, D[0], D[1]);
        break;
      }
      case 'chain': {
        const D = this.offPts(view, a);
        if (D !== S) this.extLines(ctx, S, D);
        ctx.beginPath(); D.forEach((s, i) => i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y)); ctx.stroke();
        ctx.setLineDash([]);
        if (D !== S) for (let i = 0; i < D.length - 1; i++) this.ticks(ctx, D[i], D[i + 1]);
        S.forEach(dotAt);
        this.remember(a, D.slice(0, -1).map((s, i) => [s, D[i + 1]]));
        const u = this.host.unitToM(a), f = this.host.fmt;
        for (let i = 0; i < D.length - 1; i++) {
          const l = len(sub(a.pts[i + 1], a.pts[i])) * u;
          this.label(ctx, (D[i].x + D[i + 1].x) / 2, (D[i].y + D[i + 1].y) / 2, f.len(l), col, false, D[i], D[i + 1], true);
        }
        if (D.length >= 2) { const e = D[D.length - 1]; this.label(ctx, e.x + 14, e.y - 14, this.labelText(a), col, sel); }
        break;
      }
      case 'angle': {
        const [v, p1, p2] = S;
        ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(v.x, v.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
        ctx.setLineDash([]);
        const a1 = Math.atan2(p1.y - v.y, p1.x - v.x), a2 = Math.atan2(p2.y - v.y, p2.x - v.x);
        let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
        const r = Math.min(40, 0.45 * Math.min(Math.hypot(p1.x - v.x, p1.y - v.y), Math.hypot(p2.x - v.x, p2.y - v.y)));
        if (r > 4) {
          ctx.globalAlpha = 0.18; ctx.beginPath(); ctx.moveTo(v.x, v.y); ctx.arc(v.x, v.y, r, a1, a1 + d, d < 0); ctx.closePath(); ctx.fill();
          ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(v.x, v.y, r, a1, a1 + d, d < 0); ctx.stroke();
        }
        S.forEach(dotAt);
        this.remember(a, [[p1, v], [v, p2]]);
        const am = a1 + d / 2, rl = Math.max(r, 20) + 26;
        let lx = v.x + Math.cos(am) * rl, ly = v.y + Math.sin(am) * rl;
        const lo = this.labelOff(view, a, a.pts[0]);
        if (lo) { this.leader(ctx, lx, ly, lx + lo.x, ly + lo.y); lx += lo.x; ly += lo.y; }
        this.label(ctx, lx, ly, this.labelText(a), col, sel);
        break;
      }
      case 'area': {
        ctx.beginPath(); S.forEach((s, i) => i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y)); ctx.closePath();
        ctx.globalAlpha = 0.15; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
        ctx.setLineDash([]);
        S.forEach(dotAt);
        this.remember(a, S.map((s, i) => [s, S[(i + 1) % S.length]]));
        if (S.length >= 3) {
          let cx = 0, cy = 0; S.forEach(s => { cx += s.x; cy += s.y; }); cx /= S.length; cy /= S.length;
          const cw = { x: 0, y: 0, z: 0 }; a.pts.forEach(p => { cw.x += p.x / a.pts.length; cw.y += p.y / a.pts.length; cw.z += (p.z || 0) / a.pts.length; });
          const lo = this.labelOff(view, a, cw);
          if (lo) { this.leader(ctx, cx, cy, cx + lo.x, cy + lo.y); cx += lo.x; cy += lo.y; }
          this.label(ctx, cx, cy, this.labelText(a), col, sel);
        }
        break;
      }
      case 'note': {
        const [t, l] = S;
        ctx.beginPath(); ctx.moveTo(l.x, l.y); ctx.lineTo(t.x, t.y); ctx.stroke();
        ctx.setLineDash([]);
        const ang = Math.atan2(t.y - l.y, t.x - l.x);
        ctx.beginPath(); ctx.moveTo(t.x, t.y);
        ctx.lineTo(t.x - 12 * Math.cos(ang - 0.35), t.y - 12 * Math.sin(ang - 0.35));
        ctx.lineTo(t.x - 12 * Math.cos(ang + 0.35), t.y - 12 * Math.sin(ang + 0.35)); ctx.closePath(); ctx.fill();
        this.remember(a, [[l, t]]);
        this.label(ctx, l.x, l.y, a.text || '', col, sel, null, null, false, true);
        break;
      }
      case 'cloud': {
        const [p, q] = S;
        const x0 = Math.min(p.x, q.x), x1 = Math.max(p.x, q.x), y0 = Math.min(p.y, q.y), y1 = Math.max(p.y, q.y);
        this.cloud(ctx, x0, y0, x1, y1);
        { const c = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]; this.remember(a, c.map((s, i) => [s, c[(i + 1) % 4]])); }
        if (a.text) this.label(ctx, x1 + 8, y0 - 8, a.text, col, sel, null, null, false, true);
        break;
      }
    }
    ctx.restore();
  }

  // versetzte Bildschirmpunkte (Maßlinie) oder S selbst, wenn kein Versatz
  offPts(view, a) {
    const S = a.pts.map(p => view.project(p));
    const o = a.off;
    if (!o || (Math.abs(o.x) + Math.abs(o.y) + Math.abs(o.z || 0)) === 0) return S;
    const D = a.pts.map(p => view.project({ x: p.x + o.x, y: p.y + o.y, z: (p.z || 0) + (o.z || 0) }));
    return D.some(d => !d) ? S : D;
  }
  labelOff(view, a, ref) {
    const o = a.off; if (!o) return null;
    const p = view.project(ref), q = view.project({ x: ref.x + o.x, y: ref.y + o.y, z: (ref.z || 0) + (o.z || 0) });
    if (!p || !q) return null;
    const d = { x: q.x - p.x, y: q.y - p.y };
    return Math.hypot(d.x, d.y) > 0.5 ? d : null;
  }
  extLines(ctx, S, D) {
    ctx.save(); ctx.lineWidth = 1; ctx.setLineDash([4, 3]); ctx.shadowBlur = 0; ctx.globalAlpha = 0.85;
    ctx.beginPath();
    for (let i = 0; i < S.length; i++) {
      const dx = D[i].x - S[i].x, dy = D[i].y - S[i].y, l = Math.hypot(dx, dy); if (l < 1) continue;
      ctx.moveTo(S[i].x + dx / l * 3, S[i].y + dy / l * 3); ctx.lineTo(D[i].x + dx / l * 6, D[i].y + dy / l * 6);
    }
    ctx.stroke(); ctx.restore();
  }
  leader(ctx, x0, y0, x1, y1) {
    ctx.save(); ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.shadowBlur = 0; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); ctx.restore();
  }
  remember(a, segs) { if (this.lines && a.id != null && !a.preview) this.lines.set(a.id, (this.lines.get(a.id) || []).concat(segs)); }

  ticks(ctx, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy); if (l < 1) return;
    const nx = -dy / l * 7, ny = dx / l * 7;
    ctx.beginPath();
    ctx.moveTo(a.x - nx, a.y - ny); ctx.lineTo(a.x + nx, a.y + ny);
    ctx.moveTo(b.x - nx, b.y - ny); ctx.lineTo(b.x + nx, b.y + ny);
    ctx.stroke();
  }

  cloud(ctx, x0, y0, x1, y1) {
    const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    ctx.beginPath();
    for (let e = 0; e < 4; e++) {
      const [ax, ay] = pts[e], [bx, by] = pts[(e + 1) % 4];
      const L = Math.hypot(bx - ax, by - ay);
      const n = Math.max(1, Math.round(L / 18));
      for (let i = 0; i < n; i++) {
        const sx = ax + (bx - ax) * i / n, sy = ay + (by - ay) * i / n;
        const ex = ax + (bx - ax) * (i + 1) / n, ey = ay + (by - ay) * (i + 1) / n;
        const mx = (sx + ex) / 2, my = (sy + ey) / 2, r = Math.hypot(ex - sx, ey - sy) / 2;
        const a0 = Math.atan2(sy - my, sx - mx);
        if (i === 0 && e === 0) ctx.moveTo(sx, sy);
        ctx.arc(mx, my, r, a0, a0 + Math.PI, false);
      }
    }
    ctx.stroke();
  }

  labelText(a) {
    const v = this.value(a);
    if (a.text && v) return a.text + ': ' + v;
    return a.text || v;
  }

  label(ctx, x, y, text, col, sel, A, B, small, multi) {
    if (!text) return;
    ctx.save();
    ctx.shadowBlur = 0; ctx.setLineDash([]);
    const fs = small ? 11 : 13;
    ctx.font = `${small ? '' : '600 '}${fs}px "Segoe UI", Arial, sans-serif`;
    const lines = multi ? String(text).split('\n') : [String(text)];
    const w = Math.max(...lines.map(l => ctx.measureText(l).width)) + 12, lh = fs + 5, h = lh * lines.length + 4;
    let rx = x - w / 2, ry = y - h / 2;
    if (A && B) {
      // neben die Linie versetzen
      const dx = B.x - A.x, dy = B.y - A.y, l = Math.hypot(dx, dy) || 1;
      let nx = -dy / l, ny = dx / l; if (ny > 0) { nx = -nx; ny = -ny; }
      const off = Math.abs(nx) * w / 2 + Math.abs(ny) * h / 2 + 6;
      rx += nx * off; ry += ny * off;
    }
    ctx.globalAlpha = small ? 0.85 : 0.95;
    ctx.fillStyle = small ? 'rgba(20,24,30,0.78)' : col;
    roundRect(ctx, rx, ry, w, h, 4); ctx.fill();
    if (sel) { ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke(); }
    ctx.globalAlpha = 1;
    ctx.fillStyle = small ? '#fff' : textOn(col);
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    lines.forEach((l, i) => ctx.fillText(l, rx + 6, ry + 2 + lh * i + lh / 2));
    ctx.restore();
    if (this.boxes && this._cur != null) { const arr = this.boxes.get(this._cur) || []; arr.push([rx, ry, w, h]); this.boxes.set(this._cur, arr); }
  }

  // Treffer im Bildschirm (für Auswahl) – nutzt die zuletzt gezeichnete Geometrie
  hitTest(sx, sy) {
    if (!this.lines) return null;
    // Beschriftungen zuerst (oben liegend)
    for (let n = this.list.length - 1; n >= 0; n--) {
      const a = this.list[n]; const B = this.boxes && this.boxes.get(a.id); if (!B) continue;
      for (const [x, y, w, h] of B) if (sx >= x - 2 && sx <= x + w + 2 && sy >= y - 2 && sy <= y + h + 2) return a;
    }
    let best = null, bd = 8;
    for (const a of this.list) {
      for (const [p, q] of this.lines.get(a.id) || []) {
        const d = distPtSeg(sx, sy, p, q);
        if (d < bd) { bd = d; best = a; }
      }
    }
    return best;
  }

  toJSON() { return this.list; }
}

function distPtSeg(px, py, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - a.x) * dx + (py - a.y) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(a.x + t * dx - px, a.y + t * dy - py);
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function textOn(hex) {
  const c = hex.replace('#', ''); const r = parseInt(c.substr(0, 2), 16), g = parseInt(c.substr(2, 2), 16), b = parseInt(c.substr(4, 2), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) > 160 ? '#111' : '#fff';
}
