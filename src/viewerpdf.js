// PDF-Darstellung mit pdf.js – baut auf Viewer2D auf (Zoom, Verschieben, Fang, Ebene finden)
// Welt-Koordinaten = Seitenkoordinaten in Punkt (1/72 Zoll) auf dem Papier, y nach oben.
import { Viewer2D } from './viewer2d.js';
import { SNAP_END, SNAP_MID } from './cad2d.js';
import * as pdfjs from 'pdfjs-dist';

pdfjs.GlobalWorkerOptions.workerSrc = 'pdfjs/pdf.worker.min.mjs';
export const PT_TO_M = 0.0254 / 72;   // 1 pt Papier in Metern
const OPS = pdfjs.OPS;
const MAX_SEGS = 3000000;

export async function openPdf(bytes) {
  const task = pdfjs.getDocument({
    data: bytes, cMapUrl: 'pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: 'pdfjs/standard_fonts/',
    wasmUrl: 'pdfjs/wasm/', iccUrl: 'pdfjs/iccs/', isEvalSupported: false, enableXfa: false
  });
  return task.promise;
}

export class ViewerPdf extends Viewer2D {
  constructor(canvas, onChange) {
    super(canvas, onChange);
    this.isPdf = true;
    this.bg = 'light';
    this.bmp = null;
    this.renderTask = null;
    this.busy = null;
  }

  async init(doc) {
    this.doc = doc;
    this.pageCount = doc.numPages;
    this.ocConfig = await doc.getOptionalContentConfig();
    // PDF-Ebenen (Optional Content Groups)
    this.ocLayers = [];
    this.ocIndex = new Map();
    if (this.ocConfig) for (const [id, g] of this.ocConfig) {
      this.ocIndex.set(id, this.ocLayers.length);
      this.ocLayers.push({ name: g.name || id, id, visible: this.ocConfig.isVisible({ type: 'OCG', id }), color: 0x808080, count: 0 });
    }
    this.noLayer = this.ocLayers.length;
    this.ocLayers.push({ name: '(ohne PDF-Ebene)', id: null, fixed: true, visible: true, color: 0x808080, count: 0 });
  }

  async setPage(n, keepView) {
    if (this.renderTask) { try { this.renderTask.cancel(); } catch {} this.renderTask = null; }
    this.pageNo = n;
    this.page = await this.doc.getPage(n);
    this.vp1 = this.page.getViewport({ scale: 1 });
    const scene = await this.extract();
    const keep = keepView && this.scene ? Object.assign({}, this.view) : null;
    this.bmp = null;
    this.setScene(scene);
    if (keep) { this.view = keep; this.changed(); }
  }

  // Vektorlinien der Seite für Fang und „Ebene finden“
  async extract() {
    const ol = await this.page.getOperatorList();
    const VT = this.vp1.transform;  // PDF → Ansicht (Maßstab 1, y nach unten)
    const segs = [], segL = [], pts = [], ptT = [], ptL = [];
    for (const l of this.ocLayers) l.count = 0;
    let ctm = [1, 0, 0, 1, 0, 0];
    const stack = [], formStack = [];
    const mc = [];   // Ebenen-Stapel
    let curLayer = this.noLayer;
    const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
    const strokeOps = new Set([OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
    let total = 0;
    const fn = ol.fnArray, args = ol.argsArray;
    for (let i = 0; i < fn.length && total < MAX_SEGS; i++) {
      const op = fn[i], a = args[i];
      switch (op) {
        case OPS.save: stack.push(ctm); break;
        case OPS.restore: if (stack.length) ctm = stack.pop(); break;
        case OPS.transform: ctm = mul(ctm, a); break;
        case OPS.paintFormXObjectBegin: formStack.push(ctm); if (a && a[0]) ctm = mul(ctm, a[0]); break;
        case OPS.paintFormXObjectEnd: if (formStack.length) ctm = formStack.pop(); break;
        case OPS.beginMarkedContent: mc.push(curLayer); break;
        case OPS.beginMarkedContentProps: {
          mc.push(curLayer);
          if (a && a[0] === 'OC' && a[1]) {
            const p = a[1];
            const id = typeof p === 'string' ? p : (p.id || (p.ids && p.ids[0]));
            if (id && this.ocIndex.has(id)) curLayer = this.ocIndex.get(id);
          }
          break;
        }
        case OPS.endMarkedContent: curLayer = mc.length ? mc.pop() : this.noLayer; break;
        case OPS.constructPath: {
          if (!a || !strokeOps.has(a[0])) break;
          const data = a[1] && a[1][0];
          if (!data) break;
          const M = mul(VT, ctm);
          const tp = (x, y) => [M[0] * x + M[2] * y + M[4], -(M[1] * x + M[3] * y + M[5])];
          let cx = 0, cy = 0, sx = 0, sy = 0, started = false;
          const L = curLayer;
          const line = (p, q, mid) => {
            if (p[0] === q[0] && p[1] === q[1]) return;
            segs.push(p[0], p[1], q[0], q[1]); segL.push(L); total++;
            if (mid) { pts.push((p[0] + q[0]) / 2, (p[1] + q[1]) / 2); ptT.push(SNAP_MID); ptL.push(L); }
          };
          const endPt = (p) => { pts.push(p[0], p[1]); ptT.push(SNAP_END); ptL.push(L); };
          for (let k = 0; k < data.length;) {
            const d = data[k++];
            if (d === 0) { cx = data[k++]; cy = data[k++]; sx = cx; sy = cy; started = true; endPt(tp(cx, cy)); }
            else if (d === 1) { const nx = data[k++], ny = data[k++]; const p = tp(cx, cy), q = tp(nx, ny); line(p, q, true); endPt(q); cx = nx; cy = ny; }
            else if (d === 2) {
              const x1 = data[k++], y1 = data[k++], x2 = data[k++], y2 = data[k++], x3 = data[k++], y3 = data[k++];
              let prev = tp(cx, cy);
              for (let s = 1; s <= 8; s++) {
                const t = s / 8, u = 1 - t;
                const x = u * u * u * cx + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3;
                const y = u * u * u * cy + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3;
                const q = tp(x, y); line(prev, q, false); prev = q;
              }
              endPt(prev); cx = x3; cy = y3;
            } else if (d === 3) {
              const x1 = data[k++], y1 = data[k++], x2 = data[k++], y2 = data[k++];
              let prev = tp(cx, cy);
              for (let s = 1; s <= 6; s++) { const t = s / 6, u = 1 - t; const q = tp(u * u * cx + 2 * u * t * x1 + t * t * x2, u * u * cy + 2 * u * t * y1 + t * t * y2); line(prev, q, false); prev = q; }
              cx = x2; cy = y2;
            } else if (d === 4) { if (started) { line(tp(cx, cy), tp(sx, sy), true); cx = sx; cy = sy; } }
            else break;
          }
          this.ocLayers[L].count++;
          break;
        }
      }
    }
    const w = this.vp1.width, h = this.vp1.height;
    return {
      layers: this.ocLayers, groups: [], texts: [],
      segs: Float64Array.from(segs), segLayer: Int32Array.from(segL),
      pts: Float64Array.from(pts), ptType: Uint8Array.from(ptT), ptLayer: Int32Array.from(ptL),
      bbox: { minX: 0, minY: -h, maxX: w, maxY: 0 }, units: 0,
      stats: { entities: total, unsupported: {}, truncated: total >= MAX_SEGS }
    };
  }

  // PDF-Rechteck (Benutzerraum) der aktuellen Seite → Weltkoordinaten
  rectToWorld(r) {
    const a = this.vp1.convertToViewportPoint(r[0], r[1]), b = this.vp1.convertToViewportPoint(r[2], r[3]);
    return { x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0: -Math.max(a[1], b[1]), y1: -Math.min(a[1], b[1]) };
  }

  // Text der Seite (z. B. für Maßstab im Plankopf)
  async pageText() {
    try { const tc = await this.page.getTextContent(); return tc.items.map(i => i.str).join(' '); } catch { return ''; }
  }

  syncLayers() {
    if (!this.ocConfig) return '';
    let sig = '';
    for (const l of this.ocLayers) {
      if (l.id == null) continue;
      if (this.ocConfig.isVisible({ type: 'OCG', id: l.id }) !== l.visible) this.ocConfig.setVisibility(l.id, l.visible);
      sig += l.visible ? '1' : '0';
    }
    return sig;
  }

  bgColor() { return this.bg === 'dark' ? '#121417' : '#5b6068'; }

  _draw() {
    const ctx = this.ctx, dpr = this.dpr, v = this.view;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.bgColor(); ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (!this.page) return;
    // Papier
    const p0 = this.project({ x: 0, y: 0 }), p1 = this.project({ x: this.vp1.width, y: -this.vp1.height });
    ctx.fillStyle = this.bg === 'dark' ? '#000' : '#fff';
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 12;
    ctx.fillRect(p0.x * dpr, p0.y * dpr, (p1.x - p0.x) * dpr, (p1.y - p0.y) * dpr);
    ctx.shadowBlur = 0;
    const key = this.renderKey();
    const b = this.bmp;
    if (b) {
      const sc = v.z / b.view.z;
      const tl = this.project({ x: b.view.cx - (b.W / 2) / b.view.z, y: b.view.cy + (b.H / 2) / b.view.z });
      ctx.save();
      ctx.beginPath(); ctx.rect(p0.x * dpr, p0.y * dpr, (p1.x - p0.x) * dpr, (p1.y - p0.y) * dpr); ctx.clip();
      ctx.filter = this.bg === 'dark' ? 'invert(1) hue-rotate(180deg)' : this.bg === 'mono' ? 'grayscale(1) contrast(1.4)' : 'none';
      ctx.imageSmoothingEnabled = sc < 1;
      ctx.drawImage(b.canvas, tl.x * dpr, tl.y * dpr, b.canvas.width * sc, b.canvas.height * sc);
      ctx.restore();
    }
    if (!b || b.key !== key) this.scheduleRender();
  }
  // Ansicht ist billig zu zeichnen – kein Zwischenspeicher nötig
  changed() { this.draw(); this.onChange(); }
  draw() { this._draw(); this.lastDrawMs = 0; }

  renderKey() { const v = this.view; return [v.cx.toFixed(3), v.cy.toFixed(3), v.z.toPrecision(8), this.W, this.H, this.dpr, this.syncLayers(), this.pageNo, this.showAnnots !== false].join('|'); }

  scheduleRender() {
    clearTimeout(this._rt);
    this._rt = setTimeout(() => this.render(), this.bmp ? 120 : 0);
  }

  async render() {
    if (!this.page) return;
    if (this.renderTask) { try { this.renderTask.cancel(); } catch {} }
    const v = Object.assign({}, this.view), W = this.W, H = this.H, dpr = this.dpr, key = this.renderKey();
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(W * dpr)); c.height = Math.max(1, Math.round(H * dpr));
    const viewport = this.page.getViewport({ scale: v.z * dpr });
    const transform = [1, 0, 0, 1, (W / 2 - v.cx * v.z) * dpr, (H / 2 + v.cy * v.z) * dpr];
    const task = this.page.render({ canvas: c, canvasContext: c.getContext('2d'), viewport, transform, optionalContentConfigPromise: Promise.resolve(this.ocConfig), annotationMode: this.showAnnots === false ? pdfjs.AnnotationMode.DISABLE : pdfjs.AnnotationMode.ENABLE });
    this.renderTask = task;
    if (this.busy) this.busy(true);
    try { await task.promise; }
    catch (e) { if (e && e.name === 'RenderingCancelledException') return; console.warn(e); }
    finally { if (this.renderTask === task) { this.renderTask = null; if (this.busy) this.busy(false); } }
    this.bmp = { canvas: c, view: v, W, H, key };
    this._draw();
    this.onChange();
  }

  drawLayerHighlight(ctx, li, color) {
    const s = this.scene; if (!s || li < 0) return;
    const S = s.segs, SL = s.segLayer, v = this.view, z = v.z, W = this.W, H = this.H;
    const dpr = window.devicePixelRatio || 1;
    ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.globalAlpha = 0.85;
    ctx.beginPath();
    let n = 0;
    for (let k = 0; k < SL.length && n < 400000; k++) {
      if (SL[k] !== li) continue;
      const x1 = W / 2 + (S[4 * k] - v.cx) * z, y1 = H / 2 - (S[4 * k + 1] - v.cy) * z;
      const x2 = W / 2 + (S[4 * k + 2] - v.cx) * z, y2 = H / 2 - (S[4 * k + 3] - v.cy) * z;
      if ((x1 < 0 && x2 < 0) || (x1 > W && x2 > W) || (y1 < 0 && y2 < 0) || (y1 > H && y2 > H)) continue;
      ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); n++;
    }
    ctx.stroke(); ctx.restore();
  }

  snapshot() { return this.canvas; }

  dispose() {
    clearTimeout(this._rt);
    if (this.renderTask) { try { this.renderTask.cancel(); } catch {} }
    try { this.doc.destroy(); } catch {}
    this.canvas.remove();
  }
}
