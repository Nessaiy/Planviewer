// Planviewer – Oberfläche
import { Dwg_File_Type, LibreDwg } from '@mlightcad/libredwg-web';
import { IfcAPI } from 'web-ifc';
import { buildScene2D, FG } from './cad2d.js';
import { Viewer2D, SNAP_NAMES } from './viewer2d.js';
import { Viewer3D } from './viewer3d.js';
import { openPdf, ViewerPdf, PT_TO_M } from './viewerpdf.js';
import { Annotations, TOOL_INFO, sub } from './annotations.js';
import { spatialTree, elementInfo, TYPE_DE, HIDE_DEFAULT, decodeIfcString } from './ifcinfo.js';
import { ICONS } from './icons.js';

const pv = window.pv || {
  // Fallback für Tests im Browser ohne Electron
  getInitial: async () => ({ recent: [], version: 'dev', settings: {} }), openDialog: async () => null, readFile: async () => ({ error: 'nicht verfügbar' }),
  pathForFile: () => null, saveAnnotations: async () => ({ ok: false }), loadAnnotationsDialog: async () => null, savePng: async () => ({ ok: false }),
  copyImage: async () => true, copyText: async () => true, setDirty: () => {}, setTitle: (t) => { document.title = t; }, saveUi: () => {}, newWindow: () => {}, showInFolder: () => {}, closeNow: () => {}, onSaveBeforeClose: () => {}
};
window.__pvTest = {};

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : '';

const UNIT_M = { mm: 0.001, cm: 0.01, m: 1, in: 0.0254, ft: 0.3048 };
const INSUNITS = { 1: 'in', 2: 'ft', 4: 'mm', 5: 'cm', 6: 'm' };

const state = {
  file: null, mode: null, viewer: null, dirty: false, version: '', recent: [],
  ui: { dispUnit: 'mm', decimals: 1, bg: 'dark', color: '#ff5a1f', snap: true, snapModes2d: null, snapModes3d: null },
  drawUnit: 'mm', unitAuto: true,
  ifc: null, // { api, tree, storeyOf, hiddenTypes, hiddenStoreys, typeCounts }
  pdf: null, // { pages, page, scales }
  hoverSnap: null, mouse: null, hoverLayer: -1, popLayer: null, lastNudge: 0
};

// ---------- Hilfen ----------
function icons() { $$('i[data-icon]').forEach(i => { i.innerHTML = ICONS[i.dataset.icon] || ''; }); }
let toastT = 0;
function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : ''); clearTimeout(toastT); toastT = setTimeout(() => t.className = '', err ? 5000 : 2200); }
function num(v, d) { return v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }); }
const fmt = {
  len(m) { const u = state.ui.dispUnit; return num(m / UNIT_M[u], state.ui.decimals) + ' ' + u; },
  area(m2) { return num(m2, Math.max(2, state.ui.decimals)) + ' m²'; },
  ang(d) { return num(d, 2) + '°'; },
  coord(v) { return num(v, 2); }
};
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function setLoading(on, text) { $('#loading').classList.toggle('hidden', !on); if (text) $('#loadingText').textContent = text; }
const nextFrame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
function unitToM(a) {
  if (state.mode === '3d') return 1;
  if (state.mode === 'pdf') { const pg = a && a.page ? a.page : state.pdf.page; return PT_TO_M * (state.pdf.scales[pg] || 1); }
  return UNIT_M[state.drawUnit];
}
function pdfScaleOf(pg) { return state.pdf && state.pdf.scales[pg]; }
function fmtScale(v) { return '1:' + (Math.abs(v - Math.round(v)) < 0.005 ? String(Math.round(v)) : num(v, 2)); }

// ---------- Text-Dialog ----------
function askText(title, def) {
  return new Promise(res => {
    $('#mTitle').textContent = title; const inp = $('#mInput'); inp.value = def || '';
    $('#modal').classList.remove('hidden'); setTimeout(() => inp.focus(), 0);
    const done = (v) => { $('#modal').classList.add('hidden'); inp.onkeydown = null; $('#mOk').onclick = null; $('#mCancel').onclick = null; res(v); };
    $('#mOk').onclick = () => done(inp.value);
    $('#mCancel').onclick = () => done(null);
    inp.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); done(inp.value); } else if (e.key === 'Escape') { e.preventDefault(); done(null); } };
  });
}

// ---------- Messungen ----------
const ann = new Annotations({
  view: () => state.viewer,
  fmt, unitToM,
  askText,
  color: () => state.ui.color,
  axes3d: (d) => state.viewer && state.viewer.toIfcAxes ? state.viewer.toIfcAxes(d) : d,
  page: () => state.mode === 'pdf' ? state.pdf.page : null,
  isPaper: (a) => state.mode === 'pdf' && !pdfScaleOf(a && a.page ? a.page : state.pdf.page),
  calibrate: (p, q) => calibrate(p, q),
  changed: (light) => { setDirty(true); if (light) scheduleMeasList(); else renderMeasList(); drawOverlay(); },
  redraw: () => drawOverlay()
});

let measT = 0;
function scheduleMeasList() { clearTimeout(measT); measT = setTimeout(renderMeasList, 250); }
function layerChanged() { setDirty(true); }
function setDirty(d) { state.dirty = d; pv.setDirty(d); updateTitle(); }
function updateTitle() {
  const v = `Planviewer ${state.version}${BUILD ? ' (Build ' + BUILD + ')' : ''}`;
  pv.setTitle(state.file ? `${state.file.name}${state.dirty ? ' *' : ''} – ${v}` : v);
}

// ---------- Overlay ----------
const overlay = $('#overlay');
const octx = overlay.getContext('2d');
let ovRaf = 0;
function drawOverlay() { if (!ovRaf) ovRaf = requestAnimationFrame(() => { ovRaf = 0; paintOverlay(); }); }
function paintOverlay(target) {
  const dpr = window.devicePixelRatio || 1;
  const W = overlay.clientWidth, H = overlay.clientHeight;
  const ctx = target || octx;
  if (!target) {
    if (overlay.width !== Math.round(W * dpr) || overlay.height !== Math.round(H * dpr)) { overlay.width = Math.round(W * dpr); overlay.height = Math.round(H * dpr); }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, overlay.width, overlay.height);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!state.viewer) return;
  if (!target && ann.tool === 'layer' && state.viewer.kind === '2d' && state.hoverLayer >= 0) {
    state.viewer.drawLayerHighlight(ctx, state.hoverLayer, '#3dff7a');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  ann.draw(ctx, W, H);
  if (!target && ann.tool !== 'select' && ann.tool !== 'layer' && state.hoverSnap) drawSnapMarker(ctx, state.hoverSnap);
}
function drawSnapMarker(ctx, s) {
  const p = state.viewer.project(s.p); if (!p) return;
  ctx.save(); ctx.lineWidth = 2; ctx.strokeStyle = '#3dff7a'; ctx.fillStyle = 'rgba(61,255,122,.15)';
  const r = 6; ctx.beginPath();
  switch (s.type) {
    case 'end': case 'vertex': case 'node': case 'ins': ctx.rect(p.x - r, p.y - r, 2 * r, 2 * r); break;
    case 'mid': ctx.moveTo(p.x, p.y - r - 1); ctx.lineTo(p.x + r + 1, p.y + r); ctx.lineTo(p.x - r - 1, p.y + r); ctx.closePath(); break;
    case 'cen': case 'quad': ctx.arc(p.x, p.y, r, 0, Math.PI * 2); break;
    case 'int': ctx.moveTo(p.x - r, p.y - r); ctx.lineTo(p.x + r, p.y + r); ctx.moveTo(p.x + r, p.y - r); ctx.lineTo(p.x - r, p.y + r); break;
    case 'perp': ctx.moveTo(p.x - r, p.y - r); ctx.lineTo(p.x - r, p.y + r); ctx.lineTo(p.x + r, p.y + r); ctx.moveTo(p.x - r, p.y); ctx.lineTo(p.x, p.y); ctx.lineTo(p.x, p.y + r); break;
    case 'near': case 'edge': ctx.moveTo(p.x - r, p.y - r); ctx.lineTo(p.x + r, p.y - r); ctx.lineTo(p.x - r, p.y + r); ctx.lineTo(p.x + r, p.y + r); ctx.closePath(); break;
    case 'face': ctx.arc(p.x, p.y, 3, 0, Math.PI * 2); ctx.fillStyle = '#3dff7a'; break;
    default: ctx.moveTo(p.x - 8, p.y); ctx.lineTo(p.x + 8, p.y); ctx.moveTo(p.x, p.y - 8); ctx.lineTo(p.x, p.y + 8); ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 1;
  }
  ctx.fill(); ctx.stroke(); ctx.restore();
}

// ---------- Datei laden ----------
let libredwg = null, ifcApi = null;
async function getLibreDwg() { if (!libredwg) libredwg = await LibreDwg.create('wasm'); return libredwg; }
async function getIfcApi() {
  if (!ifcApi) { ifcApi = new IfcAPI(); ifcApi.SetWasmPath('wasm/'); await ifcApi.Init(undefined, true); }
  return ifcApi;
}

async function openDialog() {
  if (!(await confirmDiscard())) return;
  const r = await pv.openDialog();
  if (r) await loadPayload(r);
}
async function openPath(p) {
  if (!(await confirmDiscard())) return;
  setLoading(true, 'Lese Datei …'); await nextFrame();
  const r = await pv.readFile(p);
  await loadPayload(r);
}
async function confirmDiscard() {
  if (!state.dirty) return true;
  const r = await askChoice();
  if (r === 'save') { await saveAnnotations(); return true; }
  return r === 'discard';
}
function askChoice() {
  return new Promise(res => {
    $('#mTitle').textContent = 'Änderungen (Messungen/Ebenen) speichern?';
    const inp = $('#mInput'); inp.style.display = 'none';
    $('#modal').classList.remove('hidden');
    const ok = $('#mOk'), ca = $('#mCancel');
    const ot = ok.textContent, ct = ca.textContent;
    ok.textContent = 'Speichern'; ca.textContent = 'Verwerfen';
    const done = (v) => { $('#modal').classList.add('hidden'); inp.style.display = ''; ok.textContent = ot; ca.textContent = ct; ok.onclick = ca.onclick = null; res(v); };
    ok.onclick = () => done('save'); ca.onclick = () => done('discard');
  });
}

async function loadPayload(r) {
  if (!r) { setLoading(false); return; }
  if (r.error) { setLoading(false); toast('Datei konnte nicht gelesen werden: ' + r.error, true); return; }
  state.recent = r.recent || state.recent; renderRecent();
  const ext = r.ext;
  setLoading(true, `Öffne ${r.name} …`); await nextFrame();
  disposeViewer();
  try {
    if (ext === '.ifc') await load3D(r);
    else if (ext === '.pdf') await loadPdf(r);
    else if (ext === '.dwg' || ext === '.dxf') await load2D(r);
    else throw new Error('Dateityp wird nicht unterstützt: ' + ext);
  } catch (e) {
    console.error(e);
    setLoading(false);
    toast(`„${r.name}“ konnte nicht geöffnet werden: ${e.message || e}`, true);
    state.file = null; state.mode = null; updateTitle();
    $('#welcome').classList.remove('hidden');
    return;
  }
  state.file = { path: r.path, name: r.name, ext, size: r.size };
  // gespeicherte Messungen
  const A = r.annotations;
  ann.load(A && A.annotations ? A.annotations : []);
  if (A && A.units) {
    if (A.units.draw && state.mode === '2d') { state.drawUnit = A.units.draw; $('#drawUnit').value = state.drawUnit; }
  }
  if (A) await applyViewState(A);
  updatePdfUi();
  ann.setTool('select'); setToolButtons();
  setDirty(false);
  renderMeasList();
  $('#welcome').classList.add('hidden');
  $('#stFile').textContent = `${r.name} · ${(r.size / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`;
  setLoading(false);
  if (A && (ann.list.length || A.view2d || A.view3d)) {
    const parts = [];
    if (ann.list.length) parts.push(`${ann.list.length} Messung(en)`);
    const nh = A.view2d ? (A.view2d.hiddenLayers || []).length : A.view3d ? (A.view3d.hiddenElements || []).length + (A.view3d.hiddenStoreys || []).length + (A.view3d.hiddenTypes || []).length : 0;
    if (A.view2d && nh) parts.push(`${nh} ausgeblendete Ebene(n)`);
    if (A.view3d && nh) parts.push('ausgeblendete Bauteile/Geschosse');
    if (parts.length) toast('Gespeicherter Stand geladen: ' + parts.join(', '));
  }
  drawOverlay();
}

async function applyViewState(A) {
  const v = state.viewer; if (!v) return;
  if (v.isPdf && A.viewPdf) {
    const P = A.viewPdf;
    if (P.scales) for (const [k, val] of Object.entries(P.scales)) if (+k >= 1 && +k <= state.pdf.pages && val > 0) state.pdf.scales[+k] = val;
    const hid = new Set(P.hiddenLayers || []);
    for (const l of v.ocLayers) if (!l.fixed) l.visible = !hid.has(l.name);
    if (P.page && P.page !== state.pdf.page && P.page <= state.pdf.pages) await goPage(P.page);
    else { v.draw(); renderLayerPanel(); }
    return;
  }
  if (v.kind === '2d' && A.view2d) {
    const hid = new Set(A.view2d.hiddenLayers || []);
    for (const l of v.scene.layers) l.visible = !hid.has(l.name);
    if (typeof A.view2d.showText === 'boolean') v.showText = A.view2d.showText;
    if (typeof A.view2d.showFills === 'boolean') v.showFills = A.view2d.showFills;
    v.draw(); renderLayerPanel();
  } else if (v.kind === '3d' && A.view3d && state.ifc) {
    const I = state.ifc;
    if (A.view3d.hiddenTypes) I.hiddenTypes = new Set(A.view3d.hiddenTypes);
    if (A.view3d.hiddenStoreys) I.hiddenStoreys = new Set(A.view3d.hiddenStoreys);
    v.hidden = new Set((A.view3d.hiddenElements || []).filter(id => v.elements.has(id)));
    v.rebuildVisibility(); renderModelPanel();
  }
}
function viewState() {
  const v = state.viewer; if (!v) return {};
  if (v.isPdf) return { viewPdf: { page: state.pdf.page, scales: state.pdf.scales, hiddenLayers: v.ocLayers.filter(l => !l.fixed && !l.visible).map(l => l.name) } };
  if (v.kind === '2d') return { view2d: { hiddenLayers: v.scene.layers.filter(l => !l.visible).map(l => l.name), showText: v.showText, showFills: v.showFills } };
  const I = state.ifc;
  return { view3d: { hiddenTypes: [...I.hiddenTypes], hiddenStoreys: [...I.hiddenStoreys], hiddenElements: [...v.hidden] } };
}

function disposeViewer() {
  const v = state.viewer;
  if (v) {
    if (v.kind === '3d' || v.isPdf) v.dispose(); else v.canvas.remove();
  }
  state.viewer = null; state.mode = null; state.ifc = null; state.pdf = null;
  layerUndo.length = 0; state.hoverLayer = -1; closeLayerPop();
  $('#viewHost').innerHTML = '';
  $('#props').classList.add('hidden');
  $('#viewCtl').classList.add('hidden');
  ann.hover = null; state.hoverSnap = null;
}

const measureCanvas = document.createElement('canvas').getContext('2d');
function measureText(s, h) { measureCanvas.font = `${100}px Arial`; return measureCanvas.measureText(s).width * (h / 0.716) / 100; }

async function load2D(r) {
  const lib = await getLibreDwg();
  setLoading(true, `Lese ${r.ext === '.dwg' ? 'DWG' : 'DXF'} …`); await nextFrame();
  const bytes = r.data instanceof Uint8Array ? r.data : new Uint8Array(r.data);
  const type = r.ext === '.dwg' ? Dwg_File_Type.DWG : Dwg_File_Type.DXF;
  let dwg;
  try { dwg = lib.dwg_read_data(bytes, type); } catch (e) { dwg = null; }
  if (!dwg) throw new Error(r.ext === '.dwg' ? 'DWG-Format nicht lesbar (beschädigt oder nicht unterstützte Version). Tipp: in DXF exportieren.' : 'DXF nicht lesbar.');
  const db = lib.convert(dwg);
  try { lib.dwg_free(dwg); } catch {}
  setLoading(true, 'Baue Zeichnung auf …'); await nextFrame();
  const scene = buildScene2D(db, { measureText });
  if (!scene.segs.length && !scene.texts.length && !scene.groups.some(g => g.fill.length)) throw new Error('Die Datei enthält keine darstellbaren Elemente im Modellbereich.');
  state.mode = '2d';
  $('#bg').value = state.ui.bg;
  const canvas = document.createElement('canvas');
  $('#viewHost').appendChild(canvas);
  const v = new Viewer2D(canvas, () => drawOverlay());
  v.bg = state.ui.bg;
  v.snapEnabled = state.ui.snap;
  if (state.ui.snapModes2d) Object.assign(v.snapModes, state.ui.snapModes2d);
  state.viewer = v;
  v.resize();
  v.setScene(scene);
  const u = INSUNITS[scene.units];
  state.unitAuto = !!u;
  state.drawUnit = u || 'mm';
  $('#drawUnit').value = state.drawUnit;
  $('#lblDrawUnit').classList.remove('hidden');
  $('#lblDrawUnit').title = u ? `Einheit der Zeichnung (aus der Datei gelesen: ${u})` : 'Einheit der Zeichnung – in der Datei nicht angegeben, bitte prüfen!';
  $('#tabLayers').textContent = 'Ebenen';
  renderLayerPanel();
  renderSnapMenu();
  const uns = Object.entries(scene.stats.unsupported).filter(([k]) => !['VIEWPORT'].includes(k));
  window.__pvTest.scene = scene;
  if (!u) setTimeout(() => toast('Hinweis: Die Datei enthält keine Einheit – angenommen wird mm (oben rechts änderbar).'), 600);
  else if (uns.length) console.info('Nicht dargestellt:', uns);
}

async function loadPdf(r) {
  setLoading(true, 'Lese PDF …'); await nextFrame();
  const bytes = r.data instanceof Uint8Array ? r.data : new Uint8Array(r.data);
  const doc = await openPdf(bytes.slice());
  state.mode = 'pdf';
  const canvas = document.createElement('canvas');
  $('#viewHost').appendChild(canvas);
  const v = new ViewerPdf(canvas, () => drawOverlay());
  v.bg = state.ui.bgPdf || 'light';
  v.snapEnabled = state.ui.snap;
  if (state.ui.snapModes2d) Object.assign(v.snapModes, state.ui.snapModes2d);
  v.busy = (on) => $('#pdfBusy').classList.toggle('hidden', !on);
  state.viewer = v;
  state.pdf = { pages: doc.numPages, page: 1, scales: {} };
  v.resize();
  await v.init(doc);
  setLoading(true, 'Lese Vektorlinien für den Fang …'); await nextFrame();
  await v.setPage(1);
  $('#lblDrawUnit').classList.add('hidden');
  $('#tabLayers').textContent = 'Ebenen';
  $('#bg').value = v.bg;
  renderLayerPanel();
  renderSnapMenu();
  window.__pvTest.vp = v;
  // Maßstab aus dem Plankopf vorschlagen
  const txt = await v.pageText();
  const found = scalesInText(txt);
  r.__scaleHint = found;
  setTimeout(() => {
    if (state.mode !== 'pdf' || pdfScaleOf(1)) return;
    if (found.length === 1) { setPdfScale(found[0], false); toast(`Maßstab ${fmtScale(found[0])} aus dem Plan erkannt – bitte prüfen (unten rechts, oder Kalibrieren)`); }
    else toast(found.length > 1 ? `Mehrere Maßstäbe im Plan (${found.map(fmtScale).join(', ')}) – bitte unten rechts wählen oder kalibrieren` : 'Bitte Maßstab unten rechts einstellen oder an einer bekannten Strecke kalibrieren – bis dahin werden Papiermaße angezeigt');
  }, 700);
  if (!v.scene.segs.length) setTimeout(() => toast('Diese Seite enthält keine Vektorlinien (gescannter Plan?) – Messen geht, aber ohne Fang.'), 4000);
}

// ---------- PDF: Seiten und Maßstab ----------
async function goPage(n) {
  const v = state.viewer; if (!v || !v.isPdf) return;
  n = Math.max(1, Math.min(state.pdf.pages, n));
  if (n === state.pdf.page) return;
  ann.cancel(); ann.selected = null;
  state.pdf.page = n;
  setLoading(true, `Seite ${n} …`); await nextFrame();
  await v.setPage(n);
  setLoading(false);
  if (!state.pdf.scales[n]) {
    const prev = Object.entries(state.pdf.scales).map(([k, val]) => [Math.abs(+k - n), val]).sort((a, b) => a[0] - b[0])[0];
    const found = scalesInText(await v.pageText());
    if (found.length === 1) { setPdfScale(found[0], false); toast(`Seite ${n}: Maßstab ${fmtScale(found[0])} aus dem Plan erkannt – bitte prüfen`); }
    else if (prev) { setPdfScale(prev[1], false); toast(`Seite ${n}: Maßstab ${fmtScale(prev[1])} von anderer Seite übernommen – bitte prüfen`); }
  }
  renderLayerPanel(); updatePdfUi(); renderMeasList(); drawOverlay();
}
function scalesInText(txt) {
  return [...new Set([...txt.matchAll(/\b1\s*:\s*(\d{1,4})\b/g)].map(m => +m[1]).filter(n => [5, 10, 20, 25, 50, 75, 100, 200, 250, 500, 1000, 2000, 2500, 5000].includes(n)))];
}
function setPdfScale(val, allUnset) {
  if (!(val > 0)) return;
  const P = state.pdf;
  P.scales[P.page] = val;
  if (allUnset) for (let k = 1; k <= P.pages; k++) if (!P.scales[k]) P.scales[k] = val;
  setDirty(true); updatePdfUi(); renderMeasList(); drawOverlay();
}
function updatePdfUi() {
  const isPdf = state.mode === 'pdf';
  $('#pdfScaleWrap').classList.toggle('hidden', !isPdf);
  $('#pdfCtl').classList.toggle('hidden', !isPdf || state.pdf.pages < 2);
  if (!isPdf) return;
  const P = state.pdf, sc = P.scales[P.page];
  $('#pdfScale').value = sc ? (Math.abs(sc - Math.round(sc)) < 0.005 ? String(Math.round(sc)) : num(sc, 2)) : '';
  $('#pdfScale').placeholder = 'nicht gesetzt';
  $('#pdfScaleWrap').classList.toggle('warn', !sc);
  $('#pdfPage').textContent = `Seite ${P.page} / ${P.pages}`;
  $('#pdfPrev').disabled = P.page <= 1; $('#pdfNext').disabled = P.page >= P.pages;
}
async function calibrate(p, q) {
  const paper = Math.hypot(q.x - p.x, q.y - p.y) * PT_TO_M;
  if (!(paper > 0)) return;
  const u = state.ui.dispUnit;
  const ans = await askText(`Wie lang ist diese Strecke in Wirklichkeit? (in ${u}, z. B. ${u === 'mm' ? '5240' : u === 'cm' ? '524' : '5,24'})`, '');
  setTool('select'); updateStatus();
  if (ans == null) return;
  const m = String(ans).trim().replace(/\s/g, '').replace(',', '.').match(/^([0-9]*\.?[0-9]+)(mm|cm|m)?$/i);
  if (!m) { toast('Bitte nur eine Zahl eingeben, z. B. 5240 oder 5,24 m', true); return; }
  const real = parseFloat(m[1]) * UNIT_M[(m[2] || u).toLowerCase()];
  const sc = real / paper;
  const P = state.pdf, first = !Object.keys(P.scales).length;
  setPdfScale(sc, first);
  toast(`Kalibriert: Maßstab ${fmtScale(sc)}${first && P.pages > 1 ? ' (für alle Seiten übernommen)' : ''}`);
}

async function load3D(r) {
  const api = await getIfcApi();
  setLoading(true, 'Lese IFC-Modell …'); await nextFrame();
  state.mode = '3d';
  $('#bg').value = state.ui.bg;
  const v = new Viewer3D($('#viewHost'), () => drawOverlay());
  v.setBackground(state.ui.bg === 'dark' ? 'dark' : 'light');
  v.afterRender = () => drawOverlay();
  state.viewer = v;
  v.resize();
  if (state.ui.snapModes3d) Object.assign(v.snapModes, state.ui.snapModes3d);
  const bytes = r.data instanceof Uint8Array ? r.data : new Uint8Array(r.data);
  const res = await v.loadIfc(api, bytes, (i, n) => { $('#loadingText').textContent = `Erzeuge Geometrie … ${Math.round(i / n * 100)} %`; });
  if (!res.elements) throw new Error('Das IFC-Modell enthält keine darstellbare Geometrie.');
  setLoading(true, 'Lese Modellstruktur …'); await nextFrame();
  let tree = null, storeyOf = new Map();
  try { const t = await spatialTree(api, res.modelID); tree = t.tree; storeyOf = t.storeyOf; } catch (e) { console.warn(e); }
  const typeCounts = new Map();
  for (const el of v.elements.values()) typeCounts.set(el.type, (typeCounts.get(el.type) || 0) + 1);
  const hiddenTypes = new Set([...typeCounts.keys()].filter(t => HIDE_DEFAULT.has(t)));
  state.ifc = { api, modelID: res.modelID, tree, storeyOf, typeCounts, hiddenTypes, hiddenStoreys: new Set(), schema: api.GetModelSchema(res.modelID) };
  v.visFilter = (id) => {
    const el = v.elements.get(id);
    if (state.ifc.hiddenTypes.has(el.type)) return false;
    const st = state.ifc.storeyOf.get(id);
    if (st !== undefined && state.ifc.hiddenStoreys.has(st)) return false;
    return true;
  };
  v.rebuildVisibility();
  v.setEdges($('#btnEdges').classList.contains('on'));
  state.drawUnit = 'm';
  $('#lblDrawUnit').classList.add('hidden');
  $('#tabLayers').textContent = 'Modell';
  $('#viewCtl').classList.remove('hidden');
  $('#btnProj').classList.remove('on');
  renderModelPanel();
  renderSnapMenu();
  window.__pvTest.v3 = v;
}

// ---------- Seitenleiste: Ebenen ----------
function renderLayerPanel() {
  const v = state.viewer; const s = v.scene;
  const host = $('#layerPanel');
  if (v.isPdf && !v.ocLayers.some(l => !l.fixed)) {
    host.innerHTML = `<div class="sec">Ebenen</div><div class="empty">Diese PDF enthält keine Ebenen.</div>
      <div class="sec">Seite</div><div class="opts small">${v.scene.segs.length ? (v.scene.segs.length / 4).toLocaleString('de-DE') + ' Vektorlinien für den Fang' : 'Keine Vektorlinien gefunden (gescannter Plan?) – Messen ohne Fang.'}</div>`;
    return;
  }
  const L = s.layers.map((l, i) => ({ l, i })).filter(x => !x.l.fixed && (x.l.count > 0 || x.l.name === '0' || v.isPdf)).sort((a, b) => a.l.name.localeCompare(b.l.name, 'de', { numeric: true }));
  host.innerHTML = `
    <div class="sec"><span class="grow">Ebenen (${L.length})</span>
      <button class="sbtn" id="lyAll" title="Alle Ebenen einblenden">alle</button>
      <button class="sbtn" id="lyNone" title="Alle Ebenen ausblenden">keine</button>
      <button class="sbtn" id="lyInv" title="Sichtbarkeit umkehren">umkehren</button></div>
    <div class="lyinfo"><span class="small">${s.layers.filter(l => !l.visible && (l.count > 0)).length} ausgeblendet</span>
      <button class="sbtn" id="lyFind" title="Ebene finden (E): Linie in der Zeichnung anklicken">Ebene per Klick finden</button></div>
    <input class="filter" id="lyFilter" placeholder="Ebene suchen …" title="Ebenenliste filtern">
    <div id="lyList">${L.map(({ l, i }) => `
      <div class="row" data-i="${i}" title="${esc(l.name)} – ${l.count} Elemente">
        <input type="checkbox" ${l.visible ? 'checked' : ''} title="Ebene ein-/ausblenden">
        <span class="sw" style="background:${l.color === FG ? (state.ui.bg === 'dark' ? '#fff' : '#000') : '#' + (l.color & 0xffffff).toString(16).padStart(6, '0')}"></span>
        <span class="nm">${esc(l.name)}</span><span class="ct">${l.count}</span>
        <span class="act" data-solo="${i}" title="Nur diese Ebene anzeigen">nur</span>
      </div>`).join('')}</div>
    <div class="sec ${v.isPdf ? 'hidden' : ''}">Darstellung</div>
    <div class="opts ${v.isPdf ? 'hidden' : ''}">
      <label title="Texte und Beschriftungen der Zeichnung anzeigen"><input type="checkbox" id="optText" ${v.showText ? 'checked' : ''}> Texte anzeigen</label>
      <label title="Schraffuren und Füllflächen anzeigen"><input type="checkbox" id="optFill" ${v.showFills ? 'checked' : ''}> Füllungen/Schraffuren anzeigen</label>
    </div>
    <div class="sec">Datei</div>
    <div class="opts small" id="fileInfo"></div>`;
  const st = s.stats;
  if (v.isPdf) {
    $('#fileInfo').innerHTML = `${(s.segs.length / 4).toLocaleString('de-DE')} Vektorlinien auf dieser Seite${st.truncated ? ' (gekürzt)' : ''}<br><span class="act" id="showFolder" style="cursor:pointer;color:#ffa25a">Ordner im Explorer öffnen</span>`;
    $('#showFolder').onclick = () => state.file && pv.showInFolder(state.file.path);
  } else {
  const uns = Object.entries(st.unsupported).filter(([k]) => k !== 'VIEWPORT').map(([k, n]) => `${k} (${n})`).join(', ');
  $('#fileInfo').innerHTML = `${st.entities.toLocaleString('de-DE')} Elemente${s.bbox.trimmed ? ' · weit entfernte Einzelobjekte bei „Alles zeigen“ ignoriert' : ''}${uns ? '<br>Nicht dargestellt: ' + esc(uns) : ''}<br><span class="act" id="showFolder" style="cursor:pointer;color:#ffa25a">Ordner im Explorer öffnen</span>`;
  $('#showFolder').onclick = () => state.file && pv.showInFolder(state.file.path);
  }
  host.querySelectorAll('#lyList .row').forEach(row => {
    const i = +row.dataset.i;
    row.querySelector('input').onchange = (e) => { s.layers[i].visible = e.target.checked; v.draw(); drawOverlay(); layerChanged(); updateLayerCount(); };
    row.querySelector('.act').onclick = () => { s.layers.forEach((l, k) => l.visible = k === i); renderLayerPanel(); v.draw(); layerChanged(); };
  });
  $('#lyAll').onclick = () => { s.layers.forEach(l => l.visible = true); renderLayerPanel(); v.draw(); layerChanged(); };
  $('#lyNone').onclick = () => { s.layers.forEach(l => l.visible = false); renderLayerPanel(); v.draw(); layerChanged(); };
  $('#lyInv').onclick = () => { s.layers.forEach(l => l.visible = !l.visible); renderLayerPanel(); v.draw(); layerChanged(); };
  $('#lyFind').onclick = () => { setTool('layer'); updateStatus(); };
  $('#lyFilter').oninput = (e) => { const q = e.target.value.toLowerCase(); host.querySelectorAll('#lyList .row').forEach(r => r.style.display = s.layers[+r.dataset.i].name.toLowerCase().includes(q) ? '' : 'none'); };
  $('#optText').onchange = (e) => { v.showText = e.target.checked; v.draw(); layerChanged(); };
  $('#optFill').onchange = (e) => { v.showFills = e.target.checked; v.draw(); layerChanged(); };
}

function updateLayerCount() {
  const v = state.viewer; if (!v || v.kind !== '2d') return;
  const el = $('#layerPanel .lyinfo .small'); if (el) el.textContent = `${v.scene.layers.filter(l => !l.visible && l.count > 0).length} ausgeblendet`;
}

// ---------- Ebene finden ----------
const layerUndo = [];
function hideLayer(li, quiet) {
  const v = state.viewer; const L = v.scene.layers[li];
  if (!L.visible) return;
  L.visible = false; layerUndo.push(li);
  v.draw(); renderLayerPanel(); layerChanged();
  state.hoverLayer = -1; drawOverlay();
  if (!quiet) toast(`Ebene „${L.name}“ ausgeblendet  (Strg+Z = wieder einblenden)`);
}
function undoLayerHide() {
  const v = state.viewer; if (!v || v.kind !== '2d' || !layerUndo.length) return false;
  const li = layerUndo.pop(); v.scene.layers[li].visible = true;
  v.draw(); renderLayerPanel(); layerChanged(); flashLayerRow(li);
  toast(`Ebene „${v.scene.layers[li].name}“ wieder eingeblendet`);
  return true;
}
function flashLayerRow(li) {
  switchTab('layers');
  const row = $(`#lyList .row[data-i="${li}"]`); if (!row) return;
  row.style.display = '';
  row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash');
  row.scrollIntoView({ block: 'center' });
}
function closeLayerPop() { $('#layerPop').classList.add('hidden'); }
function showLayerPop(li, pos) {
  const v = state.viewer, L = v.scene.layers[li];
  const pop = $('#layerPop');
  pop.innerHTML = `<div class="ln">${esc(L.name)}</div><div class="lc">Ebene · ${L.count.toLocaleString('de-DE')} Elemente</div>
    <div class="lb"><button class="sbtn" id="lpHide" title="Diese Ebene ausblenden (H)">Ausblenden</button>
    <button class="sbtn" id="lpSolo" title="Nur diese Ebene anzeigen">Nur diese</button>
    <button class="sbtn" id="lpList" title="Ebene in der Liste links zeigen">In Liste zeigen</button></div>`;
  pop.classList.remove('hidden');
  const W = stage.clientWidth, H = stage.clientHeight;
  const pw = pop.offsetWidth, ph = pop.offsetHeight;
  pop.style.left = Math.min(pos.x + 14, W - pw - 8) + 'px';
  pop.style.top = Math.min(pos.y + 14, H - ph - 8) + 'px';
  $('#lpHide').onclick = () => { closeLayerPop(); hideLayer(li); };
  $('#lpSolo').onclick = () => { closeLayerPop(); v.scene.layers.forEach((l, k) => l.visible = k === li); v.draw(); renderLayerPanel(); layerChanged(); flashLayerRow(li); };
  $('#lpList').onclick = () => { closeLayerPop(); flashLayerRow(li); };
  state.popLayer = li;
  flashLayerRow(li);
}

// ---------- Seitenleiste: IFC-Modell ----------
function typeLabel(t) { return TYPE_DE[t] ? `${TYPE_DE[t]} <span class="ct">${ifcName(t)}</span>` : ifcName(t); }
function ifcName(t) { const v = state.viewer; const n = v && v.typeNames && v.typeNames.get(t); if (n && /[a-z]/.test(n)) return n; return 'Ifc' + t.slice(3, 4) + t.slice(4).toLowerCase(); }
function renderModelPanel() {
  const v = state.viewer, I = state.ifc;
  const host = $('#layerPanel');
  const types = [...I.typeCounts.entries()].sort((a, b) => b[1] - a[1]);
  const treeRows = [];
  const walk = (n, lvl) => {
    const label = { IFCPROJECT: 'Projekt', IFCSITE: 'Grundstück', IFCBUILDING: 'Gebäude', IFCBUILDINGSTOREY: 'Geschoss', IFCFACILITY: 'Bauwerk', IFCBRIDGE: 'Brücke' }[n.type] || ifcName(n.type);
    const cnt = n.elements.filter(id => v.elements.has(id)).length;
    const isSt = n.type === 'IFCBUILDINGSTOREY';
    const elev = isSt && n.elev != null ? ` <span class="ct">${n.elev >= 0 ? '+' : ''}${num(n.elev, 2)}</span>` : '';
    treeRows.push(`<div class="row" style="--lvl:${lvl}" data-node="${n.id}" title="${esc(label)}${n.name ? ': ' + esc(n.name) : ''}">
      ${isSt ? `<input type="checkbox" data-st="${n.id}" ${I.hiddenStoreys.has(n.id) ? '' : 'checked'} title="Geschoss ein-/ausblenden">` : '<span style="width:13px"></span>'}
      <span class="nm"><span class="ct">${esc(label)}</span> ${esc(n.name || '')}${elev}</span>${cnt ? `<span class="ct">${cnt}</span>` : ''}
      ${isSt ? `<span class="act" data-solo="${n.id}" title="Nur dieses Geschoss anzeigen">nur</span>` : ''}</div>`);
    for (const c of n.children) walk(c, lvl + 1);
  };
  if (I.tree) walk(I.tree, 0);
  host.innerHTML = `
    <div class="sec">Modell</div>
    <div class="opts small">${esc(state.file ? '' : '')}${I.schema} · ${v.elements.size.toLocaleString('de-DE')} Bauteile · ${Math.round(v.triCount).toLocaleString('de-DE')} Dreiecke</div>
    <div class="sec"><span class="grow">Struktur</span></div>
    <div class="tree">${treeRows.join('') || '<div class="empty">keine Strukturinformation</div>'}</div>
    <div class="sec"><span class="grow">Bauteiltypen</span><button class="sbtn" id="tyAll" title="Alle Typen einblenden">alle</button></div>
    <div id="tyList">${types.map(([t, n]) => `
      <div class="row" data-t="${t}" title="${ifcName(t)}">
        <input type="checkbox" ${I.hiddenTypes.has(t) ? '' : 'checked'} title="Typ ein-/ausblenden">
        <span class="nm">${typeLabel(t)}</span><span class="ct">${n}</span>
        <span class="act" data-solo="1" title="Nur diesen Typ anzeigen">nur</span>
      </div>`).join('')}</div>
    <div class="sec">Schnitt</div>
    <div class="clipbox">
      <div class="line"><select id="clipAxis" title="Schnittebene – blendet den Teil des Modells vor der Ebene aus">
        <option value="">kein Schnitt</option><option value="z">waagerecht (Höhe Z)</option><option value="x">senkrecht (X)</option><option value="y">senkrecht (Y)</option></select>
        <label class="small" title="Andere Seite der Schnittebene ausblenden"><input type="checkbox" id="clipFlip"> umkehren</label></div>
      <div class="line"><input type="range" id="clipPos" min="0" max="1000" value="500" title="Lage der Schnittebene verschieben"><span id="clipVal" class="small"></span></div>
    </div>
    <div class="sec">Ausgeblendet</div>
    <div class="opts"><button class="sbtn" id="btnShowAll" title="Alle von Hand ausgeblendeten Bauteile wieder einblenden">Alle Bauteile einblenden</button></div>`;
  host.querySelectorAll('[data-st]').forEach(cb => cb.onchange = (e) => {
    const id = +cb.dataset.st; if (e.target.checked) I.hiddenStoreys.delete(id); else I.hiddenStoreys.add(id); v.rebuildVisibility(); layerChanged();
  });
  host.querySelectorAll('.tree [data-solo]').forEach(a => a.onclick = () => {
    const id = +a.dataset.solo; I.hiddenStoreys.clear();
    host.querySelectorAll('[data-st]').forEach(cb => { const sid = +cb.dataset.st; if (sid !== id) I.hiddenStoreys.add(sid); });
    v.rebuildVisibility(); renderModelPanel(); v.zoomExtents(); layerChanged();
  });
  host.querySelectorAll('#tyList .row').forEach(row => {
    const t = row.dataset.t;
    row.querySelector('input').onchange = (e) => { if (e.target.checked) I.hiddenTypes.delete(t); else I.hiddenTypes.add(t); v.rebuildVisibility(); layerChanged(); };
    row.querySelector('.act').onclick = () => { I.hiddenTypes = new Set([...I.typeCounts.keys()].filter(x => x !== t)); v.rebuildVisibility(); renderModelPanel(); layerChanged(); };
  });
  $('#tyAll').onclick = () => { I.hiddenTypes.clear(); v.rebuildVisibility(); renderModelPanel(); layerChanged(); };
  const clipUpd = () => {
    const ax = $('#clipAxis').value, t = +$('#clipPos').value / 1000, fl = $('#clipFlip').checked;
    v.setClip(ax || null, t, fl);
    if (ax && v.bbox) {
      const b = v.bbox; let val;
      if (ax === 'z') val = b.min.y + (b.max.y - b.min.y) * t; else if (ax === 'x') val = b.min.x + (b.max.x - b.min.x) * t; else val = -(b.max.z - (b.max.z - b.min.z) * t);
      $('#clipVal').textContent = fmt.len(val);
    } else $('#clipVal').textContent = '';
  };
  const c = v.clip || {};
  if (c.axis) { $('#clipAxis').value = c.axis; $('#clipPos').value = Math.round((c.t || 0.5) * 1000); $('#clipFlip').checked = !!c.flip; }
  $('#clipAxis').onchange = clipUpd; $('#clipPos').oninput = clipUpd; $('#clipFlip').onchange = clipUpd;
  clipUpd();
  $('#btnShowAll').onclick = () => { v.hidden.clear(); v.rebuildVisibility(); layerChanged(); };
}

// ---------- Eigenschaften (IFC) ----------
async function showProps(id) {
  const v = state.viewer, I = state.ifc;
  v.select(id);
  if (id == null) { $('#props').classList.add('hidden'); resizeAll(); return; }
  const el = v.elements.get(id);
  $('#props').classList.remove('hidden'); resizeAll();
  $('#propBody').innerHTML = '<div class="empty">Lese Eigenschaften …</div>';
  const info = await elementInfo(I.api, I.modelID, id);
  if (v.selectedId !== id) return;
  const name = (info.attrs.find(a => a[0] === 'Name') || [])[1] || '';
  const sz = [el.max[0] - el.min[0], el.max[2] - el.min[2], el.max[1] - el.min[1]];
  const rows = (arr) => arr.map(([k, val]) => `<tr><td>${esc(k)}</td><td>${esc(val)}</td></tr>`).join('');
  $('#propBody').innerHTML = `
    <div class="ptitle">${esc(name || TYPE_DE[el.type] || ifcName(el.type))}</div>
    <div class="psub">${TYPE_DE[el.type] ? esc(TYPE_DE[el.type]) + ' · ' : ''}${ifcName(el.type)} · #${id}</div>
    <div class="pbtns">
      <button class="sbtn" id="pZoom" title="Ansicht auf dieses Bauteil zoomen">Zoomen</button>
      <button class="sbtn" id="pHide" title="Dieses Bauteil ausblenden (H)">Ausblenden</button>
      <button class="sbtn" id="pIso" title="Nur dieses Bauteil anzeigen (I)">Isolieren</button>
      <button class="sbtn" id="pShow" title="Alle von Hand ausgeblendeten Bauteile wieder einblenden">Alle einblenden</button>
      <button class="sbtn" id="pCopy" title="Alle Eigenschaften als Text kopieren">Kopieren</button>
    </div>
    <div class="pgrp"><div class="ph">Allgemein</div><table>${rows(info.attrs)}${info.material.length ? `<tr><td>Material</td><td>${esc(info.material.join(', '))}</td></tr>` : ''}
      <tr><td>Abmessung X × Y × Z (Hüllquader)</td><td>${fmt.len(sz[0])} × ${fmt.len(sz[1])} × ${fmt.len(sz[2])}</td></tr></table></div>
    ${info.psets.map(p => `<div class="pgrp"><div class="ph" title="Ein-/ausklappen">${esc(p.name)}</div><table>${rows(p.rows)}</table></div>`).join('')}`;
  $$('.pgrp .ph').forEach(h => h.onclick = () => h.parentElement.classList.toggle('closed'));
  $('#pZoom').onclick = () => v.fitElement(id);
  $('#pHide').onclick = () => hideSelected();
  $('#pIso').onclick = () => isolateSelected();
  $('#pShow').onclick = () => { v.hidden.clear(); v.rebuildVisibility(); layerChanged(); };
  $('#pCopy').onclick = () => {
    const lines = [`${name} (${ifcName(el.type)}, #${id})`, ...info.attrs.map(a => `${a[0]}\t${a[1]}`)];
    if (info.material.length) lines.push('Material\t' + info.material.join(', '));
    for (const p of info.psets) { lines.push('', p.name); for (const r of p.rows) lines.push(`${r[0]}\t${r[1]}`); }
    pv.copyText(lines.join('\n')); toast('Eigenschaften kopiert');
  };
}
function hideSelected() { const v = state.viewer; if (v && v.kind === '3d' && v.selectedId != null) { v.hidden.add(v.selectedId); v.rebuildVisibility(); showProps(null); layerChanged(); } }
function isolateSelected() {
  const v = state.viewer; if (!v || v.kind !== '3d' || v.selectedId == null) return;
  const id = v.selectedId; for (const k of v.elements.keys()) if (k !== id) v.hidden.add(k); v.hidden.delete(id);
  v.rebuildVisibility(); v.fitElement(id); layerChanged();
}

// ---------- Messliste ----------
const TYPE_NAMES = { calib: 'Kalibrierung', dist: 'Strecke', chain: 'Kette', angle: 'Winkel', area: 'Fläche', note: 'Notiz', cloud: 'Wolke' };
function renderMeasList() {
  $('#measCount').textContent = ann.list.length;
  const host = $('#measList');
  if (!ann.list.length) { host.innerHTML = `<div class="empty">Noch keine Messungen.<br>Werkzeug oben wählen (z. B. <b>Strecke</b>, Taste M) und Punkte in der Ansicht anklicken.</div>`; return; }
  host.innerHTML = ann.list.map((a, i) => {
    const det = ann.details(a);
    return `<div class="meas ${a.id === ann.selected ? 'sel' : ''}" data-id="${a.id}" style="--c:${a.color}" title="Klicken = hinzoomen · Doppelklick = Farbe übernehmen">
      <div class="top"><span class="ty">${i + 1}. ${TYPE_NAMES[a.type] || a.type}${state.mode === 'pdf' && a.page && state.pdf.pages > 1 ? ' · S.' + a.page : ''}</span><span class="val">${esc(ann.value(a) || (a.type === 'cloud' ? '☁' : ''))}</span>
      <button class="del" title="Löschen (Entf)">×</button></div>
      <input class="txt" value="${esc(a.text || '')}" placeholder="${a.type === 'note' ? 'Notiztext' : 'Bemerkung (wird mit angezeigt)'}" title="Bemerkung/Text – wird in der Ansicht mit angezeigt">
      ${det.length ? `<div class="det">${det.map(([k, v]) => `<span>${esc(k)}</span><b>${esc(v)}</b>`).join('')}</div>` : ''}
    </div>`;
  }).join('');
  host.querySelectorAll('.meas').forEach(el => {
    const id = +el.dataset.id;
    el.onclick = (e) => {
      if (e.target.closest('.del') || e.target.closest('input')) return;
      ann.selected = id; renderMeasList(); zoomToAnn(id); drawOverlay();
    };
    el.ondblclick = (e) => { if (e.target.closest('input')) return; ann.setColor(id, state.ui.color); };
    el.querySelector('.del').onclick = () => ann.remove(id);
    const inp = el.querySelector('.txt');
    inp.onchange = () => ann.setText(id, inp.value);
    inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') inp.blur(); };
  });
}
async function zoomToAnn(id) {
  const a = ann.list.find(x => x.id === id); if (!a || !state.viewer) return;
  if (state.mode === 'pdf' && a.page && a.page !== state.pdf.page) await goPage(a.page);
  state.viewer.fitPoints(a.pts);
}

async function saveAnnotations() {
  if (!state.file) return false;
  const data = Object.assign({ app: 'Planviewer', version: state.version, file: state.file.name, savedAt: new Date().toISOString(), kind: state.mode, units: { draw: state.drawUnit, disp: state.ui.dispUnit }, annotations: ann.list }, viewState());
  const r = await pv.saveAnnotations(state.file.path, JSON.stringify(data, null, 1));
  if (r && r.ok) { setDirty(false); toast('Gespeichert (Messungen und Ebenen)' + (r.note ? ' – ' + r.note : '')); return true; }
  return false;
}
function copyList() {
  if (!ann.list.length) { toast('Keine Messungen vorhanden'); return; }
  const lines = ['Nr.\tArt\tWert\tBemerkung'];
  ann.list.forEach((a, i) => {
    lines.push(`${i + 1}\t${TYPE_NAMES[a.type]}${a.page ? ' (S. ' + a.page + ')' : ''}\t${ann.value(a)}\t${(a.text || '').replace(/\n/g, ' ')}`);
    for (const [k, v] of ann.details(a)) lines.push(`\t  ${k}\t${v}\t`);
  });
  pv.copyText(lines.join('\n'));
  toast('Messliste in die Zwischenablage kopiert (Tabelle für Excel/Word)');
}

// ---------- Bild ----------
function composeImage() {
  const v = state.viewer; if (!v) return null;
  const src = v.snapshot();
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(src, 0, 0);
  paintOverlay(ctx);
  // Fußzeile
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const txt = `${state.file ? state.file.name : ''} · ${new Date().toLocaleDateString('de-DE')} · Planviewer`;
  ctx.font = '11px "Segoe UI", Arial'; const w = ctx.measureText(txt).width + 12;
  ctx.fillStyle = 'rgba(20,23,28,.7)'; ctx.fillRect(6, c.height / dpr - 24, w, 18);
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(txt, 12, c.height / dpr - 15);
  return c.toDataURL('image/png');
}
async function copyImage() { const d = composeImage(); if (!d) return; await pv.copyImage(d); toast('Bild in die Zwischenablage kopiert'); }
async function savePng() {
  const d = composeImage(); if (!d) return;
  const base = state.file ? state.file.name.replace(/\.[^.]+$/, '') : 'Ansicht';
  const r = await pv.savePng(base + '_Messung.png', d);
  if (r && r.ok) toast('Bild gespeichert');
}

// ---------- Werkzeuge ----------
function setTool(t) {
  if (!state.viewer && t !== 'select') { toast('Bitte zuerst eine Datei öffnen'); return; }
  if (t === 'calib' && state.mode !== 'pdf') return;
  if (t === 'layer' && state.viewer.kind !== '2d') { toast('„Ebene finden“ gibt es nur bei DWG/DXF. Im 3D-Modell Bauteil anklicken → Ausblenden.'); return; }
  closeLayerPop(); state.hoverLayer = -1;
  ann.setTool(t);
  setToolButtons();
}
function setToolButtons() {
  $$('.tool').forEach(b => b.classList.toggle('active', b.dataset.tool === ann.tool));
  $('#stage').classList.toggle('tool-active', ann.tool !== 'select' && ann.tool !== 'layer');
  $('#stage').classList.toggle('tool-layer', ann.tool === 'layer');
  $('#stHint').textContent = state.viewer ? ann.hint() : '';
  if (ann.tool === 'select') { state.hoverSnap = null; ann.hover = null; $('#stSnap').textContent = ''; }
  drawOverlay();
}

function renderSnapMenu() {
  const v = state.viewer; const m = $('#snapMenu');
  if (!v) { m.innerHTML = ''; return; }
  const keys = v.kind === '2d' ? ['end', 'mid', 'cen', 'int', 'perp', 'quad', 'node', 'ins', 'near'] : ['vertex', 'mid', 'edge', 'face'];
  const label = { vertex: 'Ecke', mid: 'Kantenmitte', edge: 'Kante', face: 'Fläche' };
  m.innerHTML = `<div class="mh">Fangarten ${v.kind === '2d' ? '2D' : '3D'}</div>` + keys.map(k => `<label class="mi"><input type="checkbox" data-k="${k}" ${v.snapModes[k] ? 'checked' : ''}> ${v.kind === '3d' ? label[k] : SNAP_NAMES[k]}</label>`).join('');
  m.querySelectorAll('input').forEach(cb => cb.onchange = () => {
    v.snapModes[cb.dataset.k] = cb.checked;
    if (v.kind === '2d') state.ui.snapModes2d = Object.assign({}, v.snapModes); else state.ui.snapModes3d = Object.assign({}, v.snapModes);
    pv.saveUi(state.ui);
  });
}
function toggleSnap(on) {
  state.ui.snap = on === undefined ? !state.ui.snap : on;
  $('#btnSnap').classList.toggle('on', state.ui.snap);
  if (state.viewer && state.viewer.kind === '2d') state.viewer.snapEnabled = state.ui.snap;
  pv.saveUi(state.ui);
  toast('Objektfang ' + (state.ui.snap ? 'ein' : 'aus'));
}

// ---------- Maus ----------
const stage = $('#stage');
let down = null;
function evPos(e) { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

function computeSnap(pos, shift) {
  const v = state.viewer; if (!v) return null;
  const from = ann.pending.length ? ann.pending[ann.pending.length - 1] : null;
  let s;
  if (v.kind === '2d') s = v.snapAt(pos.x, pos.y, from);
  else {
    if (!state.ui.snap) { const h = v.pick(pos.x, pos.y); s = h ? { p: { x: h.point.x, y: h.point.y, z: h.point.z }, type: 'face', id: h.id } : null; }
    else s = v.snapAt(pos.x, pos.y);
  }
  if (s && shift && ann.pending.length) s = { p: ann.constrain(s.p, true), type: s.type ? s.type : null, ortho: true };
  return s;
}

stage.addEventListener('pointerdown', (e) => {
  const v = state.viewer;
  if (!v || e.button !== 0 || !e.shiftKey || ann.tool === 'layer' || ann.pending.length) return;
  const pos = evPos(e);
  const hit = ann.hitTest(pos.x, pos.y);
  if (!hit) return;
  e.stopPropagation(); e.preventDefault();
  ann.selected = hit.id; renderMeasList();
  ann.beginMove();
  down = { mode: 'move', id: hit.id, x: pos.x, y: pos.y, lastX: pos.x, lastY: pos.y, btn: 0, moved: false, ref: hit.pts[0] };
  if (v.controls) v.controls.enabled = false;
  stage.setPointerCapture(e.pointerId);
  stage.classList.add('moving');
}, true);
stage.addEventListener('pointerdown', (e) => {
  if (!state.viewer) return;
  if (!e.target.closest('#layerPop')) closeLayerPop(); else return;
  const pos = evPos(e);
  down = { x: pos.x, y: pos.y, btn: e.button, t: performance.now(), moved: false, lastX: pos.x, lastY: pos.y };
  if (state.viewer.kind === '2d') { stage.setPointerCapture(e.pointerId); }
});
stage.addEventListener('pointermove', (e) => {
  const v = state.viewer; if (!v) return;
  const pos = evPos(e); state.mouse = pos;
  if (down && down.mode === 'move') {
    const d = v.screenDeltaToWorld(pos.x - down.lastX, pos.y - down.lastY, down.ref);
    down.lastX = pos.x; down.lastY = pos.y; down.moved = true;
    ann.moveBy(down.id, d);
    return;
  }
  if (down) {
    const dx = pos.x - down.lastX, dy = pos.y - down.lastY;
    if (!down.moved && Math.hypot(pos.x - down.x, pos.y - down.y) > 4) { down.moved = true; if (v.kind === '2d') stage.classList.add('panning'); }
    if (down.moved && v.kind === '2d') v.pan(dx, dy);
    down.lastX = pos.x; down.lastY = pos.y;
    if (down.moved) return;
  }
  updateHover(pos, e.shiftKey);
});
function updateHover(pos, shift) {
  const v = state.viewer; if (!v || !pos) return;
  // Koordinaten
  if (v.kind === '2d') {
    const p = ann.tool !== 'select' ? null : v.unproject(pos.x, pos.y);
    const q = p || (state.hoverSnap ? state.hoverSnap.p : v.unproject(pos.x, pos.y));
    if (v.isPdf) { const k = unitToM() / UNIT_M[state.ui.dispUnit]; $('#stCoord').textContent = `X ${fmt.coord(q.x * k)}   Y ${fmt.coord(-q.y * k)} ${state.ui.dispUnit}`; }
    else $('#stCoord').textContent = `X ${fmt.coord(q.x)}   Y ${fmt.coord(q.y)}`;
    $('#stLayer').textContent = (() => { const l = v.layerAt(pos.x, pos.y); return l ? 'Ebene: ' + l : ''; })();
  }
  if (ann.tool === 'layer' && v.kind === '2d') {
    const li = v.layerHit(pos.x, pos.y, false);
    if (li !== state.hoverLayer) { state.hoverLayer = li; drawOverlay(); }
    $('#stSnap').textContent = li >= 0 ? 'Ebene: ' + v.scene.layers[li].name : '';
    return;
  }
  if (ann.tool !== 'select') {
    const s = computeSnap(pos, shift);
    state.hoverSnap = s;
    ann.hover = s ? s.p : null;
    $('#stSnap').textContent = s && s.type ? (SNAP_NAMES[s.type] || s.type) + (s.ortho ? ' · orthogonal' : '') : (s && s.ortho ? 'orthogonal' : '');
    if (v.kind === '3d') {
      if (s) { const d = v.toIfcAxes(s.p); $('#stCoord').textContent = `X ${fmt.coord(d.x)}   Y ${fmt.coord(d.y)}   Z ${fmt.coord(d.z)} m`; }
      else $('#stCoord').textContent = '';
    }
    drawOverlay();
  } else { $('#stSnap').textContent = ''; }
}
stage.addEventListener('pointerup', async (e) => {
  const v = state.viewer; if (!v || !down) return;
  const pos = evPos(e);
  const d = down; down = null;
  stage.classList.remove('panning');
  if (d.mode === 'move') { stage.classList.remove('moving'); if (v.controls) v.controls.enabled = true; renderMeasList(); scrollMeasIntoView(d.id); return; }
  if (d.moved) { updateHover(pos, e.shiftKey); return; }
  if (d.btn === 0) await onClick(pos, e);
  else if (d.btn === 2) {
    if ((ann.tool === 'area' || ann.tool === 'chain') && ann.pending.length) { await ann.finish(); updateStatus(); }
    else if (ann.tool !== 'select' && ann.pending.length) { ann.cancel(); updateStatus(); }
  }
});
stage.addEventListener('contextmenu', (e) => e.preventDefault());
stage.addEventListener('dblclick', async (e) => {
  const v = state.viewer; if (!v) return;
  if (ann.tool === 'area' || ann.tool === 'chain') {
    // Doppelklick hat bereits zwei Punkte gesetzt → doppelte entfernen
    const P = ann.pending;
    while (P.length >= 2 && Math.hypot(P[P.length - 1].x - P[P.length - 2].x, P[P.length - 1].y - P[P.length - 2].y, (P[P.length - 1].z || 0) - (P[P.length - 2].z || 0)) < 1e-9) P.pop();
    await ann.finish(); updateStatus(); return;
  }
  if (ann.tool === 'select' && v.kind === '3d') {
    const h = v.pick(evPos(e).x, evPos(e).y);
    if (h) v.orbitAround(h.point);
  }
});
stage.addEventListener('auxclick', (e) => { if (e.button === 1 && e.detail === 2 && state.viewer) state.viewer.zoomExtents(); });
stage.addEventListener('wheel', (e) => {
  const v = state.viewer; if (!v || v.kind !== '2d') return;
  e.preventDefault();
  const pos = evPos(e);
  const f = Math.pow(1.0015, -e.deltaY * (e.deltaMode === 1 ? 33 : 1));
  v.zoomAt(pos.x, pos.y, f);
  updateHover(pos, e.shiftKey);
}, { passive: false });
stage.addEventListener('pointerleave', () => { state.hoverSnap = null; ann.hover = null; drawOverlay(); });

async function onClick(pos, e) {
  const v = state.viewer;
  if (ann.tool === 'layer' && v.kind === '2d') {
    const li = v.layerHit(pos.x, pos.y, true);
    if (li < 0) { closeLayerPop(); toast('Hier liegt keine Linie – bitte genauer auf eine Linie, einen Text oder eine Schraffur klicken'); return; }
    if (v.scene.layers[li].fixed) { closeLayerPop(); toast(v.ocLayers && v.ocLayers.length > 1 ? 'Diese Linie liegt auf keiner PDF-Ebene und kann nicht ausgeblendet werden' : 'Diese PDF enthält keine Ebenen'); return; }
    if (e.shiftKey) { closeLayerPop(); hideLayer(li); return; }
    showLayerPop(li, pos);
    return;
  }
  if (ann.tool === 'select') {
    const hit = ann.hitTest(pos.x, pos.y);
    if (hit) { ann.selected = hit.id; renderMeasList(); drawOverlay(); switchTab('meas'); scrollMeasIntoView(hit.id); return; }
    if (ann.selected) { ann.selected = null; renderMeasList(); drawOverlay(); }
    if (v.kind === '3d') { const h = v.pick(pos.x, pos.y); showProps(h ? h.id : null); }
    return;
  }
  const s = computeSnap(pos, e.shiftKey);
  if (!s) { toast('Kein Bauteil unter dem Mauszeiger'); return; }
  await ann.click(s.p, false);
  updateStatus();
  updateHover(pos, e.shiftKey);
}
function updateStatus() { $('#stHint').textContent = state.viewer ? ann.hint() : ''; }
function scrollMeasIntoView(id) { const el = $(`#measList .meas[data-id="${id}"]`); if (el) el.scrollIntoView({ block: 'nearest' }); }

// ---------- Tastatur ----------
window.addEventListener('keydown', async (e) => {
  if (!$('#modal').classList.contains('hidden')) return;
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') { if (e.key === 'Escape') e.target.blur(); return; }
  const k = e.key.toLowerCase();
  if (e.ctrlKey && k === 'o') { e.preventDefault(); openDialog(); return; }
  if (e.ctrlKey && k === 'n') { e.preventDefault(); pv.newWindow(); return; }
  if (e.ctrlKey && k === 's') { e.preventDefault(); saveAnnotations(); return; }
  if (e.ctrlKey && k === 'z') { e.preventDefault(); if (ann.tool === 'layer' && undoLayerHide()) return; ann.undoLast(); updateStatus(); return; }
  if (e.shiftKey && e.key.startsWith('Arrow') && ann.selected && state.viewer) {
    e.preventDefault();
    const step = e.ctrlKey ? 20 : 2;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    const a = ann.list.find(x => x.id === ann.selected); if (!a) return;
    const now = performance.now(); if (!state.lastNudge || now - state.lastNudge > 800) ann.beginMove(); state.lastNudge = now;
    ann.moveBy(a.id, state.viewer.screenDeltaToWorld(dx, dy, a.pts[0]));
    return;
  }
  if (e.ctrlKey && k === 'y') { e.preventDefault(); ann.redo(); return; }
  if (e.ctrlKey && e.shiftKey && k === 'c') { e.preventDefault(); copyImage(); return; }
  if (e.key === 'F1') { e.preventDefault(); $('#help').classList.remove('hidden'); return; }
  if (e.key === 'F3') { e.preventDefault(); toggleSnap(); return; }
  if (e.ctrlKey || e.altKey) return;
  if (e.key === 'Escape') {
    if (!$('#help').classList.contains('hidden')) { $('#help').classList.add('hidden'); return; }
    if (!$('#layerPop').classList.contains('hidden')) { closeLayerPop(); return; }
    if (!ann.cancel()) { setTool('select'); if (ann.selected) { ann.selected = null; renderMeasList(); drawOverlay(); } }
    updateStatus(); return;
  }
  if (e.key === 'Enter') { if (ann.pending.length) { await ann.finish(); updateStatus(); } return; }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (ann.selected) ann.remove(ann.selected);
    else if (state.viewer && state.viewer.kind === '3d' && e.key === 'Delete') hideSelected();
    return;
  }
  if (e.key === 'Shift') { if (state.mouse) updateHover(state.mouse, true); return; }
  if (state.mode === 'pdf' && (e.key === 'PageDown' || e.key === 'PageUp')) { e.preventDefault(); goPage(state.pdf.page + (e.key === 'PageDown' ? 1 : -1)); return; }
  if (!state.viewer) return;
  if (k === 'h' && ann.tool === 'layer' && state.popLayer != null && !$('#layerPop').classList.contains('hidden')) { closeLayerPop(); hideLayer(state.popLayer); return; }
  const map = { m: 'dist', k: 'chain', w: 'angle', a: 'area', n: 'note', r: 'cloud', e: 'layer' };
  if (map[k]) { setTool(map[k]); updateStatus(); return; }
  if (k === 'f' || e.key === 'Home') { state.viewer.zoomExtents(); return; }
  if (state.viewer.kind === '3d') {
    if (k === 'h') hideSelected();
    if (k === 'i') isolateSelected();
    if (k === 'p') $('#btnProj').click();
  }
});
window.addEventListener('keyup', (e) => { if (e.key === 'Shift' && state.mouse) updateHover(state.mouse, false); });

// ---------- Oberfläche verdrahten ----------
function switchTab(t) { $$('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === t)); $$('.tabpage').forEach(p => p.classList.toggle('active', p.id === 'page-' + t)); }
function renderRecent() {
  const items = state.recent.map(p => { const n = p.split(/[\\/]/).pop(); const d = p.slice(0, p.length - n.length); return `<div class="mi" data-p="${esc(p)}" title="${esc(p)}">${esc(n)}<small>${esc(d)}</small></div>`; }).join('');
  $('#recentMenu').innerHTML = items ? `<div class="mh">Zuletzt geöffnet</div>${items}` : '<div class="mi small">Noch keine Dateien</div>';
  $('#welcomeRecent').innerHTML = items ? `<div class="mh small" style="padding:0 10px 4px">Zuletzt geöffnet</div>${items}` : '';
  $$('#recentMenu .mi[data-p], #welcomeRecent .mi[data-p]').forEach(el => el.onclick = () => { closeMenus(); openPath(el.dataset.p); });
}
function closeMenus() { $$('.menu').forEach(m => m.classList.remove('open')); }
function resizeAll() { if (state.viewer) state.viewer.resize(); drawOverlay(); }

function applyUi() {
  $('#dispUnit').value = state.ui.dispUnit; $('#decimals').value = state.ui.decimals; $('#bg').value = state.ui.bg; $('#annColor').value = state.ui.color;
  $('#btnSnap').classList.toggle('on', state.ui.snap);
}

async function init() {
  icons();
  const ini = await pv.getInitial();
  state.version = ini.version; state.recent = ini.recent || [];
  Object.assign(state.ui, ini.settings || {});
  applyUi(); renderRecent(); updateTitle(); renderMeasList();
  $('#aboutLine').textContent = `Planviewer ${state.version}${BUILD ? ' · Build ' + BUILD : ''} · Ingenieurbüro Kuhlmann GbR · DWG/DXF über LibreDWG (GPL), PDF über pdf.js, IFC über web-ifc, Darstellung three.js`;

  $('#btnOpen').onclick = openDialog; $('#btnOpen2').onclick = openDialog;
  $('#btnNewWin').onclick = () => pv.newWindow();
  $('#btnRecent').onclick = (e) => { e.stopPropagation(); const m = $('#recentMenu'); const o = m.classList.contains('open'); closeMenus(); if (!o) m.classList.add('open'); };
  $('#btnSnapMenu').onclick = (e) => { e.stopPropagation(); const m = $('#snapMenu'); const o = m.classList.contains('open'); closeMenus(); if (!o) { renderSnapMenu(); m.classList.add('open'); } };
  $('#snapMenu').onclick = (e) => e.stopPropagation();
  document.addEventListener('click', closeMenus);
  $('#btnSnap').onclick = () => toggleSnap();
  $$('.tool').forEach(b => b.onclick = () => { setTool(b.dataset.tool); updateStatus(); });
  $('#btnFit').onclick = () => state.viewer && state.viewer.zoomExtents();
  $('#btnCopyImg').onclick = copyImage; $('#btnPng').onclick = savePng; $('#btnSave').onclick = saveAnnotations;
  $('#btnCopyList').onclick = copyList;
  $('#btnClearMeas').onclick = () => ann.clear();
  $('#btnLoadMeas').onclick = async () => { const r = await pv.loadAnnotationsDialog(); if (r && r.annotations) { ann.snapshot(); ann.list.push(...r.annotations.map(a => Object.assign({}, a, { id: undefined }))); ann.load(ann.list); setDirty(true); renderMeasList(); drawOverlay(); toast(`${r.annotations.length} Messung(en) geladen`); } else if (r && r.error) toast(r.error, true); };
  $$('.tab').forEach(b => b.onclick = () => switchTab(b.dataset.tab));
  $('#dispUnit').onchange = (e) => { state.ui.dispUnit = e.target.value; pv.saveUi(state.ui); renderMeasList(); drawOverlay(); };
  $('#decimals').onchange = (e) => { state.ui.decimals = +e.target.value; pv.saveUi(state.ui); renderMeasList(); drawOverlay(); };
  $('#drawUnit').onchange = (e) => { state.drawUnit = e.target.value; setDirty(true); renderMeasList(); drawOverlay(); };
  $('#annColor').oninput = (e) => { state.ui.color = e.target.value; pv.saveUi(state.ui); if (ann.selected) ann.setColor(ann.selected, state.ui.color); };
  $('#bg').onchange = (e) => {
    const v = state.viewer;
    if (v && v.isPdf) { state.ui.bgPdf = e.target.value; pv.saveUi(state.ui); v.bg = state.ui.bgPdf; v.draw(); return; }
    state.ui.bg = e.target.value; pv.saveUi(state.ui);
    if (!v) return;
    if (v.kind === '2d') { v.bg = state.ui.bg; v.draw(); renderLayerPanel(); } else v.setBackground(state.ui.bg === 'dark' ? 'dark' : 'light');
  };
  $('#btnHelp').onclick = () => $('#help').classList.remove('hidden');
  $('#helpClose').onclick = () => $('#help').classList.add('hidden');
  $('#help').onclick = (e) => { if (e.target.id === 'help') $('#help').classList.add('hidden'); };
  $('#pdfPrev').onclick = () => goPage(state.pdf.page - 1);
  $('#pdfNext').onclick = () => goPage(state.pdf.page + 1);
  $('#pdfScale').onchange = (e) => {
    const val = parseFloat(String(e.target.value).replace(/^1\s*:\s*/, '').replace(/\./g, '').replace(',', '.'));
    if (val > 0) { const first = !Object.keys(state.pdf.scales).length; setPdfScale(val, first); toast(`Maßstab ${fmtScale(val)}${first && state.pdf.pages > 1 ? ' für alle Seiten' : ' für diese Seite'} gesetzt`); }
    else updatePdfUi();
  };
  $('#btnCalib').onclick = () => { setTool('calib'); updateStatus(); };
  $$('#viewCtl [data-view]').forEach(b => b.onclick = () => state.viewer && state.viewer.viewPreset && state.viewer.viewPreset(b.dataset.view));
  $('#btnProj').onclick = () => { const v = state.viewer; if (!v || v.kind !== '3d') return; const on = !$('#btnProj').classList.contains('on'); $('#btnProj').classList.toggle('on', on); v.setProjection(on ? 'ortho' : 'persp'); };
  $('#btnEdges').onclick = () => { const on = !$('#btnEdges').classList.contains('on'); $('#btnEdges').classList.toggle('on', on); if (state.viewer && state.viewer.setEdges) state.viewer.setEdges(on); };
  $('#btnCloseProps').onclick = () => showProps(null);

  // Ziehen & Ablegen
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; $('#dropHint').classList.remove('hidden'); });
  window.addEventListener('dragleave', (e) => { dragDepth--; if (dragDepth <= 0) { dragDepth = 0; $('#dropHint').classList.add('hidden'); } });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault(); dragDepth = 0; $('#dropHint').classList.add('hidden');
    const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (!f) return;
    const p = pv.pathForFile(f);
    if (p) openPath(p);
    else { const buf = new Uint8Array(await f.arrayBuffer()); loadPayload({ path: f.name, name: f.name, ext: '.' + f.name.split('.').pop().toLowerCase(), data: buf, size: f.size }); }
  });

  new ResizeObserver(() => resizeAll()).observe(stage);
  pv.onSaveBeforeClose(async () => { const ok = await saveAnnotations(); if (ok) pv.closeNow(); });
  if (ini.file) openPath(ini.file);
  // Testzugriff
  Object.assign(window.__pvTest, { state, ann, loadPayload, setTool, onClick, computeSnap, composeImage, showProps, viewState, applyViewState });
}
init();
