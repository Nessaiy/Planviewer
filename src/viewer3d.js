// 3D-Darstellung für IFC (three.js + web-ifc)
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

class GrowF32 { constructor(n = 1 << 16) { this.a = new Float32Array(n); this.n = 0; }
  reserve(k) { if (this.n + k > this.a.length) { const b = new Float32Array(Math.max(this.a.length * 2, this.n + k)); b.set(this.a.subarray(0, this.n)); this.a = b; } }
  get() { return this.a.slice(0, this.n); } }
class GrowU32 { constructor(n = 1 << 16) { this.a = new Uint32Array(n); this.n = 0; }
  reserve(k) { if (this.n + k > this.a.length) { const b = new Uint32Array(Math.max(this.a.length * 2, this.n + k)); b.set(this.a.subarray(0, this.n)); this.a = b; } }
  get() { return this.a.slice(0, this.n); } }

export class Viewer3D {
  constructor(container, onChange) {
    this.kind = '3d';
    this.container = container;
    this.onChange = onChange || (() => {});
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
    this.renderer.setPixelRatio(window.devicePixelRatio || 1);
    this.renderer.localClippingEnabled = false;
    container.appendChild(this.renderer.domElement);
    this.canvas = this.renderer.domElement;
    this.canvas.className = 'view3d';
    this.scene = new THREE.Scene();
    this.bg = 'dark';
    this.setBackground('dark');
    this.persp = new THREE.PerspectiveCamera(45, 1, 0.01, 10000);
    this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -10000, 10000);
    this.camera = this.persp;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x505060, 1.6));
    this.headlight = new THREE.DirectionalLight(0xffffff, 1.3);
    this.scene.add(this.headlight); this.scene.add(this.headlight.target);
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.highlight = new THREE.Group(); this.scene.add(this.highlight);
    this.makeControls();
    this.raycaster = new THREE.Raycaster();
    this.raycaster.firstHitOnly = true;
    this.buckets = []; this.elements = new Map(); this.hidden = new Set(); this.typeNames = new Map();
    this.edgesVisible = true;
    this.clip = { axis: null, value: 0, flip: false };
    this.snapModes = { vertex: true, mid: true, edge: true, face: true };
    this._dirty = true;
    const loop = () => { if (this._disposed) return; requestAnimationFrame(loop); this.renderIfNeeded(); };
    loop();
  }

  makeControls() {
    const old = this.controls;
    const target = old ? old.target.clone() : new THREE.Vector3();
    if (old) old.dispose();
    const c = new OrbitControls(this.camera, this.canvas);
    c.enableDamping = false;
    c.zoomToCursor = true;
    c.screenSpacePanning = true;
    c.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
    c.target.copy(target);
    c.addEventListener('change', () => { this._dirty = true; this.onChange(); });
    this.controls = c;
  }

  setBackground(bg) {
    this.bg = bg;
    this.scene.background = new THREE.Color(bg === 'dark' ? 0x1d2127 : 0xf4f5f7);
    if (this.edgeMat) this.edgeMat.color.set(bg === 'dark' ? 0x0b0d10 : 0x30343a);
    this._dirty = true;
  }

  resize() {
    const r = this.container.getBoundingClientRect();
    this.W = Math.max(1, r.width); this.H = Math.max(1, r.height);
    this.renderer.setSize(this.W, this.H);
    this.persp.aspect = this.W / this.H; this.persp.updateProjectionMatrix();
    this.updateOrtho();
    this._dirty = true; this.renderIfNeeded(); this.onChange();
  }
  updateOrtho() {
    const o = this.ortho; const h = this.orthoH || 10;
    o.left = -h * this.W / this.H / 2; o.right = h * this.W / this.H / 2; o.top = h / 2; o.bottom = -h / 2;
    o.updateProjectionMatrix();
  }

  setProjection(kind) {
    const t = this.controls.target.clone();
    if (kind === 'ortho' && this.camera !== this.ortho) {
      const d = this.persp.position.distanceTo(t);
      this.orthoH = 2 * d * Math.tan(THREE.MathUtils.degToRad(this.persp.fov / 2));
      this.ortho.position.copy(this.persp.position); this.ortho.quaternion.copy(this.persp.quaternion);
      this.ortho.zoom = 1; this.camera = this.ortho; this.updateOrtho();
    } else if (kind === 'persp' && this.camera !== this.persp) {
      const h = (this.orthoH || 10) / this.ortho.zoom;
      const d = h / 2 / Math.tan(THREE.MathUtils.degToRad(this.persp.fov / 2));
      const dir = new THREE.Vector3(); this.ortho.getWorldDirection(dir);
      this.persp.position.copy(t).addScaledVector(dir, -d); this.persp.quaternion.copy(this.ortho.quaternion);
      this.camera = this.persp;
    }
    this.makeControls(); this.controls.target.copy(t); this.controls.update();
    this._dirty = true; this.onChange();
  }

  renderIfNeeded() {
    if (!this._dirty) return;
    this._dirty = false;
    const cam = this.camera;
    if (this.bbox) {
      const d = cam.position.distanceTo(this.controls.target);
      if (cam.isPerspectiveCamera) {
        cam.near = Math.max(this.diag * 1e-5, d / 2000);
        cam.far = d * 10 + this.diag * 20;
        cam.updateProjectionMatrix();
      } else {
        cam.near = -this.diag * 50; cam.far = this.diag * 50; cam.updateProjectionMatrix();
      }
    }
    this.headlight.position.copy(cam.position);
    this.headlight.target.position.copy(this.controls.target);
    this.renderer.render(this.scene, cam);
    if (this.afterRender) this.afterRender();
  }
  redraw() { this._dirty = true; }

  // ---------- Modell aufbauen ----------
  async loadIfc(ifcApi, data, progress) {
    const modelID = ifcApi.OpenModel(data, { COORDINATE_TO_ORIGIN: true, CIRCLE_SEGMENTS: 16 });
    this.ifcApi = ifcApi; this.modelID = modelID;
    const buckets = new Map();
    const elements = this.elements;
    const edgePos = new GrowF32(1 << 18), edgeIds = new GrowU32(1 << 16);
    const mat = new THREE.Matrix4(), nmat = new THREE.Matrix3();
    const v = new THREE.Vector3(), nrm = new THREE.Vector3();
    let triTotal = 0;
    let lastT = performance.now();
    const typeCache = new Map();
    const pending = [];
    ifcApi.StreamAllMeshes(modelID, (mesh, index, total) => {
      const id = mesh.expressID;
      let el = elements.get(id);
      if (!el) { el = { id, ranges: [], edges: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }; elements.set(id, el); }
      const geoms = mesh.geometries;
      for (let gi = 0; gi < geoms.size(); gi++) {
        const pg = geoms.get(gi);
        const geom = ifcApi.GetGeometry(modelID, pg.geometryExpressID);
        const verts = ifcApi.GetVertexArray(geom.GetVertexData(), geom.GetVertexDataSize());
        const idx = ifcApi.GetIndexArray(geom.GetIndexData(), geom.GetIndexDataSize());
        const c = pg.color;
        const key = `${Math.round(c.x * 255)},${Math.round(c.y * 255)},${Math.round(c.z * 255)},${Math.round(c.w * 100)}`;
        let b = buckets.get(key);
        if (!b) { b = { key, color: c, pos: new GrowF32(), nor: new GrowF32(), ids: new GrowF32(), idx: new GrowU32() }; buckets.set(key, b); }
        mat.fromArray(pg.flatTransformation);
        nmat.getNormalMatrix(mat);
        const nv = verts.length / 6;
        const base = b.pos.n / 3;
        b.pos.reserve(nv * 3); b.nor.reserve(nv * 3); b.ids.reserve(nv);
        const localPos = new Float32Array(nv * 3);
        for (let i = 0; i < nv; i++) {
          v.set(verts[6 * i], verts[6 * i + 1], verts[6 * i + 2]).applyMatrix4(mat);
          nrm.set(verts[6 * i + 3], verts[6 * i + 4], verts[6 * i + 5]).applyMatrix3(nmat).normalize();
          b.pos.a[b.pos.n++] = v.x; b.pos.a[b.pos.n++] = v.y; b.pos.a[b.pos.n++] = v.z;
          b.nor.a[b.nor.n++] = nrm.x; b.nor.a[b.nor.n++] = nrm.y; b.nor.a[b.nor.n++] = nrm.z;
          b.ids.a[b.ids.n++] = id;
          localPos[3 * i] = v.x; localPos[3 * i + 1] = v.y; localPos[3 * i + 2] = v.z;
          if (v.x < el.min[0]) el.min[0] = v.x; if (v.y < el.min[1]) el.min[1] = v.y; if (v.z < el.min[2]) el.min[2] = v.z;
          if (v.x > el.max[0]) el.max[0] = v.x; if (v.y > el.max[1]) el.max[1] = v.y; if (v.z > el.max[2]) el.max[2] = v.z;
        }
        const start = b.idx.n;
        b.idx.reserve(idx.length);
        for (let i = 0; i < idx.length; i++) b.idx.a[b.idx.n++] = base + idx[i];
        el.ranges.push([key, start, idx.length]);
        triTotal += idx.length / 3;
        // Körperkanten (Kantenwinkel > 25°)
        const e0 = edgePos.n / 6;
        featureEdges(localPos, idx, edgePos);
        const e1 = edgePos.n / 6;
        edgeIds.reserve(e1 - e0);
        for (let k = e0; k < e1; k++) edgeIds.a[edgeIds.n++] = id;
        el.edges.push([e0, e1 - e0]);
        if (geom.delete) geom.delete();
      }
      if (progress && performance.now() - lastT > 200) { lastT = performance.now(); progress(index + 1, total); }
    });

    // Typen der Elemente
    for (const [id, el] of elements) {
      let t = ifcApi.GetLineType(modelID, id);
      el.typeCode = t;
      if (!typeCache.has(t)) typeCache.set(t, String(ifcApi.GetNameFromTypeCode(t) || 'IFCUNKNOWN'));
      const nm = typeCache.get(t);
      el.type = nm.toUpperCase();
      this.typeNames.set(el.type, /[a-z]/.test(nm) ? nm : nm);
    }

    // Puffer → three.js
    const bucketList = [];
    const bmap = new Map();
    for (const b of buckets.values()) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(b.pos.get(), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(b.nor.get(), 3));
      g.setAttribute('eid', new THREE.BufferAttribute(b.ids.get(), 1));
      const fullIdx = b.idx.get();
      g.setIndex(new THREE.BufferAttribute(fullIdx.slice(), 1));
      const transparent = b.color.w < 0.99;
      const m = new THREE.MeshLambertMaterial({ color: new THREE.Color(b.color.x, b.color.y, b.color.z), transparent, opacity: b.color.w, side: THREE.DoubleSide, depthWrite: !transparent, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      const mesh = new THREE.Mesh(g, m);
      mesh.renderOrder = transparent ? 2 : 0;
      mesh.userData.bucket = b.key;
      this.root.add(mesh);
      const entry = { key: b.key, mesh, fullIdx, transparent };
      bucketList.push(entry); bmap.set(b.key, entry);
    }
    this.buckets = bucketList; this.bucketMap = bmap;
    // Kanten
    const eg = new THREE.BufferGeometry();
    this.edgePos = edgePos.get(); this.edgeIds = edgeIds.get();
    eg.setAttribute('position', new THREE.BufferAttribute(this.edgePos, 3));
    this.edgeMat = new THREE.LineBasicMaterial({ color: this.bg === 'dark' ? 0x0b0d10 : 0x30343a, transparent: true, opacity: 0.85 });
    this.edges = new THREE.LineSegments(eg, this.edgeMat);
    this.edges.renderOrder = 1;
    this.edges.visible = this.edgesVisible;
    this.root.add(this.edges);
    this.triCount = triTotal;

    // Ausdehnung
    const box = new THREE.Box3();
    for (const b of bucketList) { b.mesh.geometry.computeBoundingBox(); box.union(b.mesh.geometry.boundingBox); }
    this.bbox = box; this.diag = box.getSize(new THREE.Vector3()).length() || 1;
    this.buildEdgeGrid();
    this.rebuildVisibility();
    this.viewPreset('iso');
    return { modelID, elements: elements.size, triangles: triTotal };
  }

  dispose() {
    this._disposed = true;
    for (const b of this.buckets) { b.mesh.geometry.disposeBoundsTree && b.mesh.geometry.disposeBoundsTree(); b.mesh.geometry.dispose(); b.mesh.material.dispose(); }
    if (this.edges) { this.edges.geometry.dispose(); }
    this.root.clear(); this.highlight.clear();
    if (this.ifcApi && this.modelID !== undefined) { try { this.ifcApi.CloseModel(this.modelID); } catch {} }
    this.renderer.dispose();
    this.canvas.remove();
  }

  buildEdgeGrid() {
    const P = this.edgePos; const n = P.length / 6;
    const cs = Math.max(this.diag / 200, 1e-4);
    const map = new Map();
    const key = (i, j, k) => (i * 73856093) ^ (j * 19349663) ^ (k * 83492791);
    for (let s = 0; s < n; s++) {
      const x0 = Math.min(P[6 * s], P[6 * s + 3]), x1 = Math.max(P[6 * s], P[6 * s + 3]);
      const y0 = Math.min(P[6 * s + 1], P[6 * s + 4]), y1 = Math.max(P[6 * s + 1], P[6 * s + 4]);
      const z0 = Math.min(P[6 * s + 2], P[6 * s + 5]), z1 = Math.max(P[6 * s + 2], P[6 * s + 5]);
      const i0 = Math.floor(x0 / cs), i1 = Math.floor(x1 / cs), j0 = Math.floor(y0 / cs), j1 = Math.floor(y1 / cs), k0 = Math.floor(z0 / cs), k1 = Math.floor(z1 / cs);
      if ((i1 - i0 + 1) * (j1 - j0 + 1) * (k1 - k0 + 1) > 512) {
        // lange Kante: entlang abtasten
        const L = Math.hypot(x1 - x0, y1 - y0, z1 - z0); const st = Math.ceil(L / cs) + 1;
        for (let t = 0; t <= st; t++) {
          const x = P[6 * s] + (P[6 * s + 3] - P[6 * s]) * t / st, y = P[6 * s + 1] + (P[6 * s + 4] - P[6 * s + 1]) * t / st, z = P[6 * s + 2] + (P[6 * s + 5] - P[6 * s + 2]) * t / st;
          const kk = key(Math.floor(x / cs), Math.floor(y / cs), Math.floor(z / cs));
          let a = map.get(kk); if (!a) map.set(kk, a = []); if (a[a.length - 1] !== s) a.push(s);
        }
        continue;
      }
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) {
        const kk = key(i, j, k); let a = map.get(kk); if (!a) map.set(kk, a = []); a.push(s);
      }
    }
    this.egrid = { cs, map, key };
  }

  // ---------- Sichtbarkeit ----------
  isVisible(id) {
    if (this.hidden.has(id)) return false;
    if (this.visFilter && !this.visFilter(id)) return false;
    return true;
  }
  rebuildVisibility() {
    const perBucket = new Map(this.buckets.map(b => [b.key, []]));
    const edgeRanges = [];
    let visCount = 0;
    for (const el of this.elements.values()) {
      if (!this.isVisible(el.id)) continue;
      visCount++;
      for (const r of el.ranges) perBucket.get(r[0]).push(r);
      for (const e of el.edges) edgeRanges.push(e);
    }
    for (const b of this.buckets) {
      const rs = perBucket.get(b.key);
      let n = 0; for (const r of rs) n += r[2];
      const idx = new Uint32Array(n); let o = 0;
      for (const r of rs) { idx.set(b.fullIdx.subarray(r[1], r[1] + r[2]), o); o += r[2]; }
      const g = b.mesh.geometry;
      if (g.boundsTree) g.disposeBoundsTree();
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      b.mesh.visible = n > 0;
      if (n > 0) g.computeBoundsTree({ indirect: true });
    }
    // Kanten
    let ne = 0; for (const e of edgeRanges) ne += e[1];
    const eidx = new Uint32Array(ne * 2); let o = 0;
    for (const [s, c] of edgeRanges) for (let k = s; k < s + c; k++) { eidx[o++] = 2 * k; eidx[o++] = 2 * k + 1; }
    this.edges.geometry.setIndex(new THREE.BufferAttribute(eidx, 1));
    this.visCount = visCount;
    this.updateHighlight();
    this._dirty = true;
  }

  setEdges(on) { this.edgesVisible = on; if (this.edges) this.edges.visible = on; this._dirty = true; }

  // ---------- Auswahl ----------
  select(id) { this.selectedId = id; this.updateHighlight(); }
  updateHighlight() {
    this.highlight.clear();
    const id = this.selectedId;
    if (id == null || !this.elements.has(id) || !this.isVisible(id)) { this._dirty = true; return; }
    const el = this.elements.get(id);
    const pos = [];
    for (const [key, s, c] of el.ranges) {
      const b = this.bucketMap.get(key); const P = b.mesh.geometry.attributes.position.array;
      for (let i = s; i < s + c; i++) { const k = b.fullIdx[i]; pos.push(P[3 * k], P[3 * k + 1], P[3 * k + 2]); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const m = new THREE.MeshBasicMaterial({ color: 0x2f8cff, transparent: true, opacity: 0.55, depthTest: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 3;
    this.highlight.add(mesh);
    this._dirty = true;
  }

  // ---------- Schnitt ----------
  setClip(axis, t, flip) {
    // axis: null | 'x' | 'y' | 'z' (IFC-Achsen), t: 0..1 innerhalb der Ausdehnung
    this.clip = { axis, t, flip };
    if (!axis || !this.bbox) { this.renderer.clippingPlanes = []; this.clipPlane = null; this._dirty = true; return; }
    const b = this.bbox;
    let n, val;
    if (axis === 'z') { n = new THREE.Vector3(0, -1, 0); val = b.min.y + (b.max.y - b.min.y) * t; }       // IFC Z = three Y
    else if (axis === 'x') { n = new THREE.Vector3(-1, 0, 0); val = b.min.x + (b.max.x - b.min.x) * t; }
    else { n = new THREE.Vector3(0, 0, 1); val = b.max.z - (b.max.z - b.min.z) * t; }                         // IFC Y = −three Z
    if (flip) n.negate();
    const plane = new THREE.Plane(n, 0);
    plane.constant = -n.dot(new THREE.Vector3(axis === 'x' ? val : 0, axis === 'z' ? val : 0, axis === 'y' ? val : 0));
    this.renderer.clippingPlanes = [plane];
    this.clipPlane = plane;
    this._dirty = true;
  }

  // ---------- Kamera ----------
  viewPreset(name) {
    if (!this.bbox) return;
    const c = this.bbox.getCenter(new THREE.Vector3());
    const dirs = { iso: [1, 0.8, 1.15], top: [0, 1, 0.0001], front: [0, 0, 1], back: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0], bottom: [0, -1, 0.0001] };
    const d = new THREE.Vector3(...(dirs[name] || dirs.iso)).normalize();
    this.fitBox(this.bbox, d, c);
  }
  fitBox(box, dir, center) {
    const c = center || box.getCenter(new THREE.Vector3());
    const r = box.getSize(new THREE.Vector3()).length() / 2 || 1;
    const fov = THREE.MathUtils.degToRad(this.persp.fov);
    const aspect = this.W / this.H || 1;
    const dist = r / Math.sin(Math.min(fov / 2, Math.atan(Math.tan(fov / 2) * aspect))) * 1.05;
    if (!dir) { dir = new THREE.Vector3(); this.camera.getWorldDirection(dir); dir.negate(); }
    this.persp.position.copy(c).addScaledVector(dir, dist);
    this.persp.up.set(0, 1, 0);
    this.persp.lookAt(c);
    if (Math.abs(dir.y) > 0.999) { this.persp.up.set(0, 0, -1); this.persp.lookAt(c); }
    this.orthoH = r * 2.1; this.ortho.zoom = 1;
    this.ortho.position.copy(c).addScaledVector(dir, this.diag * 2);
    this.ortho.up.copy(this.persp.up); this.ortho.lookAt(c);
    this.updateOrtho();
    this.controls.target.copy(c);
    this.controls.update();
    this._dirty = true; this.onChange();
  }
  zoomExtents() { this.fitBox(this.visibleBox() || this.bbox, null); }
  visibleBox() {
    const box = new THREE.Box3(); let any = false;
    for (const el of this.elements.values()) if (this.isVisible(el.id) && el.min[0] <= el.max[0]) { box.expandByPoint(new THREE.Vector3(...el.min)); box.expandByPoint(new THREE.Vector3(...el.max)); any = true; }
    return any ? box : null;
  }
  fitElement(id) {
    const el = this.elements.get(id); if (!el) return;
    const box = new THREE.Box3(new THREE.Vector3(...el.min), new THREE.Vector3(...el.max));
    this.fitBox(box.expandByScalar(box.getSize(new THREE.Vector3()).length() * 0.6 + 0.2), null);
  }
  fitPoints(P) {
    if (!P.length) return;
    const box = new THREE.Box3(); P.forEach(p => box.expandByPoint(new THREE.Vector3(p.x, p.y, p.z)));
    box.expandByScalar(Math.max(box.getSize(new THREE.Vector3()).length() * 0.5, 0.5));
    this.fitBox(box, null);
  }
  orbitAround(p) { this.controls.target.set(p.x, p.y, p.z); this.controls.update(); this._dirty = true; }

  project(p) {
    const v = new THREE.Vector3(p.x, p.y, p.z).project(this.camera);
    if (v.z > 1 || v.z < -1) return null;
    return { x: (v.x + 1) / 2 * this.W, y: (1 - v.y) / 2 * this.H };
  }
  pixelSizeAt(p) {
    const cam = this.camera;
    if (cam.isOrthographicCamera) return (cam.top - cam.bottom) / cam.zoom / this.H;
    const d = cam.position.distanceTo(new THREE.Vector3(p.x, p.y, p.z));
    return 2 * d * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) / this.H;
  }

  pick(sx, sy) {
    const ndc = new THREE.Vector2(sx / this.W * 2 - 1, -(sy / this.H) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const meshes = this.buckets.filter(b => b.mesh.visible && !(b.transparent && b.mesh.material.opacity < 0.2)).map(b => b.mesh);
    this.raycaster.firstHitOnly = !this.clipPlane;
    let hits = this.raycaster.intersectObjects(meshes, false);
    if (this.clipPlane) hits = hits.filter(h => this.clipPlane.distanceToPoint(h.point) >= -1e-6);
    if (!hits.length) return null;
    hits.sort((a, b) => a.distance - b.distance);
    const h = hits[0];
    const g = h.object.geometry; const ida = g.attributes.eid;
    const id = ida.getX(h.face.a);
    return { point: h.point, face: h.face, object: h.object, id, normal: h.face.normal };
  }

  // Fang: Ecke > Kantenmitte > Kante > Fläche
  snapAt(sx, sy) {
    const hit = this.pick(sx, sy);
    if (!hit) return null;
    const p = hit.point;
    const px = this.pixelSizeAt(p);
    const R = 12 * px;
    const M = this.snapModes;
    const G = this.egrid, P = this.edgePos;
    let best = null, bd = 12;
    const cand = new Set();
    const i0 = Math.floor((p.x - R) / G.cs), i1 = Math.floor((p.x + R) / G.cs), j0 = Math.floor((p.y - R) / G.cs), j1 = Math.floor((p.y + R) / G.cs), k0 = Math.floor((p.z - R) / G.cs), k1 = Math.floor((p.z + R) / G.cs);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) * (k1 - k0 + 1) <= 4096) {
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) {
        const a = G.map.get(G.key(i, j, k)); if (a) for (const s of a) cand.add(s);
      }
    }
    const ids = this.edgeIds;
    const scr = (x, y, z) => this.project({ x, y, z });
    const tryPt = (x, y, z, type, bonus) => {
      const s = scr(x, y, z); if (!s) return;
      if (this.clipPlane && this.clipPlane.distanceToPoint(new THREE.Vector3(x, y, z)) < -1e-6) return;
      const d = Math.hypot(s.x - sx, s.y - sy) - bonus;
      // Punkt muss etwa auf Tiefe der getroffenen Fläche liegen (nicht verdeckt)
      if (d < bd) { bd = d; best = { p: { x, y, z }, type }; }
    };
    let nearEdge = null, ned = 10;
    for (const s of cand) {
      if (!this.isVisible(ids[s])) continue;
      const ax = P[6 * s], ay = P[6 * s + 1], az = P[6 * s + 2], bx = P[6 * s + 3], by = P[6 * s + 4], bz = P[6 * s + 5];
      // nur Kanten in der Nähe des Treffpunkts (Sichtbarkeit)
      if (distPtSeg3(p.x, p.y, p.z, ax, ay, az, bx, by, bz) > R * 1.5) continue;
      if (M.vertex) { tryPt(ax, ay, az, 'vertex', 3); tryPt(bx, by, bz, 'vertex', 3); }
      if (M.mid) tryPt((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, 'mid', 0);
      if (M.edge) {
        const A = scr(ax, ay, az), B = scr(bx, by, bz);
        if (A && B) {
          const dx = B.x - A.x, dy = B.y - A.y, l2 = dx * dx + dy * dy;
          let t = l2 ? ((sx - A.x) * dx + (sy - A.y) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
          const d = Math.hypot(A.x + t * dx - sx, A.y + t * dy - sy);
          if (d < ned) {
            // 3D-Punkt auf der Kante (perspektivisch korrekt genug über Strahlschnitt)
            const q = closestOnSegToRay(this.raycaster.ray, new THREE.Vector3(ax, ay, az), new THREE.Vector3(bx, by, bz));
            ned = d; nearEdge = { p: { x: q.x, y: q.y, z: q.z }, type: 'edge' };
          }
        }
      }
    }
    const res = best || nearEdge || (M.face ? { p: { x: p.x, y: p.y, z: p.z }, type: 'face' } : null);
    if (res) res.id = hit.id;
    return res;
  }

  // Bildschirmverschiebung → Weltverschiebung in der Bildebene am Referenzpunkt
  screenDeltaToWorld(dx, dy, ref) {
    const px = this.pixelSizeAt(ref || this.controls.target);
    const right = new THREE.Vector3(), up = new THREE.Vector3();
    this.camera.matrixWorld.extractBasis(right, up, new THREE.Vector3());
    const v = right.multiplyScalar(dx * px).add(up.multiplyScalar(-dy * px));
    return { x: v.x, y: v.y, z: v.z };
  }

  // IFC-Achsen (Z oben) aus three.js-Vektor (Y oben)
  toIfcAxes(d) { return { x: d.x, y: -d.z, z: d.y }; }

  snapshot() { this._dirty = true; this.renderIfNeeded(); return this.canvas; }
}

// Kanten mit Knick > 25° oder Randkanten
const COS_T = Math.cos(25 * Math.PI / 180);
function featureEdges(pos, idx, out) {
  const nv = pos.length / 3;
  // Ecken verschweißen (Normalen-Duplikate)
  const weld = new Int32Array(nv);
  const map = new Map();
  const q = 1e5;
  for (let i = 0; i < nv; i++) {
    const k = Math.round(pos[3 * i] * q) + ',' + Math.round(pos[3 * i + 1] * q) + ',' + Math.round(pos[3 * i + 2] * q);
    let w = map.get(k); if (w === undefined) { w = i; map.set(k, w); } weld[i] = w;
  }
  const edges = new Map();
  const nt = idx.length / 3;
  const fn = new Float32Array(nt * 3);
  for (let t = 0; t < nt; t++) {
    const a = weld[idx[3 * t]], b = weld[idx[3 * t + 1]], c = weld[idx[3 * t + 2]];
    if (a === b || b === c || a === c) { fn[3 * t] = NaN; continue; }
    const ux = pos[3 * b] - pos[3 * a], uy = pos[3 * b + 1] - pos[3 * a + 1], uz = pos[3 * b + 2] - pos[3 * a + 2];
    const vx = pos[3 * c] - pos[3 * a], vy = pos[3 * c + 1] - pos[3 * a + 1], vz = pos[3 * c + 2] - pos[3 * a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    fn[3 * t] = nx; fn[3 * t + 1] = ny; fn[3 * t + 2] = nz;
    const tri = [a, b, c];
    for (let e = 0; e < 3; e++) {
      const p = tri[e], r = tri[(e + 1) % 3];
      const key = p < r ? p * 4194304 + r : r * 4194304 + p;
      const ex = edges.get(key);
      if (ex === undefined) edges.set(key, t);
      else if (ex >= 0) {
        const d = fn[3 * ex] * nx + fn[3 * ex + 1] * ny + fn[3 * ex + 2] * nz;
        edges.set(key, Math.abs(d) < COS_T ? -2 : -1); // -2 = Kante, -1 = glatt
      }
    }
  }
  for (const [key, t] of edges) {
    if (t === -1) continue; // glatt
    const p = Math.floor(key / 4194304), r = key - p * 4194304;
    out.reserve(6);
    out.a[out.n++] = pos[3 * p]; out.a[out.n++] = pos[3 * p + 1]; out.a[out.n++] = pos[3 * p + 2];
    out.a[out.n++] = pos[3 * r]; out.a[out.n++] = pos[3 * r + 1]; out.a[out.n++] = pos[3 * r + 2];
  }
}

function distPtSeg3(px, py, pz, ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, l2 = dx * dx + dy * dy + dz * dz;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(ax + t * dx - px, ay + t * dy - py, az + t * dz - pz);
}
function closestOnSegToRay(ray, a, b) {
  const out = new THREE.Vector3();
  ray.distanceSqToSegment(a, b, null, out);
  return out;
}
