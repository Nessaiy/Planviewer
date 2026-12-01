// IFC: Strukturbaum, Typnamen, Eigenschaften
export const TYPE_DE = {
  IFCBEAM: 'Träger', IFCCOLUMN: 'Stütze', IFCSLAB: 'Decke/Platte', IFCWALL: 'Wand', IFCWALLSTANDARDCASE: 'Wand', IFCPLATE: 'Blech/Platte',
  IFCMEMBER: 'Stab', IFCFOOTING: 'Fundament', IFCPILE: 'Pfahl', IFCMECHANICALFASTENER: 'Verbindungsmittel', IFCFASTENER: 'Befestigung',
  IFCDISCRETEACCESSORY: 'Zubehör', IFCWINDOW: 'Fenster', IFCDOOR: 'Tür', IFCROOF: 'Dach', IFCSTAIR: 'Treppe', IFCSTAIRFLIGHT: 'Treppenlauf',
  IFCRAMP: 'Rampe', IFCRAMPFLIGHT: 'Rampenlauf', IFCRAILING: 'Geländer', IFCOPENINGELEMENT: 'Öffnung', IFCSPACE: 'Raum',
  IFCBUILDINGELEMENTPROXY: 'Sonstiges Bauteil', IFCCOVERING: 'Bekleidung', IFCREINFORCINGBAR: 'Bewehrungsstab', IFCREINFORCINGMESH: 'Bewehrungsmatte',
  IFCTENDON: 'Spannglied', IFCELEMENTASSEMBLY: 'Baugruppe', IFCCURTAINWALL: 'Vorhangfassade', IFCFURNISHINGELEMENT: 'Ausstattung',
  IFCFURNITURE: 'Möbel', IFCFLOWSEGMENT: 'Leitung', IFCFLOWTERMINAL: 'Endgerät', IFCFLOWFITTING: 'Formstück', IFCPIPESEGMENT: 'Rohr',
  IFCDUCTSEGMENT: 'Kanal', IFCBEARING: 'Lager', IFCCHIMNEY: 'Schornstein', IFCSHADINGDEVICE: 'Sonnenschutz', IFCSITE: 'Grundstück',
  IFCGEOGRAPHICELEMENT: 'Gelände', IFCANNOTATION: 'Anmerkung', IFCGRID: 'Raster', IFCVIRTUALELEMENT: 'Virtuelles Element',
  IFCEARTHWORKSFILL: 'Erdarbeiten', IFCCOURSE: 'Schicht', IFCDEEPFOUNDATION: 'Tiefgründung', IFCBUILDINGELEMENTPART: 'Bauteilteil',
  IFCPROJECT: 'Projekt', IFCBUILDING: 'Gebäude', IFCBUILDINGSTOREY: 'Geschoss', IFCFACILITY: 'Bauwerk', IFCBRIDGE: 'Brücke'
};
export const HIDE_DEFAULT = new Set(['IFCSPACE', 'IFCOPENINGELEMENT', 'IFCVIRTUALELEMENT', 'IFCANNOTATION']);

export function prettyType(t) {
  if (!t) return '?';
  const de = TYPE_DE[t];
  const ifc = 'Ifc' + t.slice(3).toLowerCase().replace(/(^|standard|case|element|proxy|flight|segment|terminal|fitting|accessory|fastener|device|assembly|wall|part|bar|mesh)/g, m => m ? m[0].toUpperCase() + m.slice(1) : m);
  return de ? `${de}` : ifc;
}

function val(x) {
  if (x == null) return '';
  if (typeof x !== 'object') return String(x);
  if ('value' in x) return x.value == null ? '' : (typeof x.value === 'number' ? fmtNum(x.value) : decodeIfcString(String(x.value)));
  return '';
}
function fmtNum(v) { return Number.isInteger(v) ? String(v) : v.toLocaleString('de-DE', { maximumFractionDigits: 4 }); }
export function decodeIfcString(s) {
  return s.replace(/\\X2\\([0-9A-F]+)\\X0\\/gi, (m, hex) => { let o = ''; for (let i = 0; i < hex.length; i += 4) o += String.fromCharCode(parseInt(hex.substr(i, 4), 16)); return o; })
    .replace(/\\X\\([0-9A-F]{2})/gi, (m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\S\\(.)/g, (m, c) => String.fromCharCode(c.charCodeAt(0) + 128));
}

export async function spatialTree(api, modelID) {
  const root = await api.properties.getSpatialStructure(modelID, false);
  const nameOf = (id) => { try { const l = api.GetLine(modelID, id); return decodeIfcString((l.Name && l.Name.value) || (l.LongName && l.LongName.value) || ''); } catch { return ''; } };
  const elevOf = (id) => { try { const l = api.GetLine(modelID, id); return l.Elevation ? l.Elevation.value : null; } catch { return null; } };
  const storeyOf = new Map();
  function walk(n, storey) {
    n.type = String(n.type).toUpperCase();
    const isSpatial = /^IFC(PROJECT|SITE|BUILDING|BUILDINGSTOREY|FACILITY|FACILITYPART|BRIDGE|BRIDGEPART|ROAD|RAILWAY|SPACE)$/.test(n.type);
    const node = { id: n.expressID, type: n.type, name: isSpatial ? nameOf(n.expressID) : '', children: [], elements: [] };
    if (n.type === 'IFCBUILDINGSTOREY') { storey = node; node.elev = elevOf(n.expressID); }
    for (const c of n.children || []) {
      c.type = String(c.type).toUpperCase();
      const cIsSpatial = /^IFC(PROJECT|SITE|BUILDING|BUILDINGSTOREY|FACILITY|FACILITYPART|BRIDGE|BRIDGEPART|ROAD|RAILWAY)$/.test(c.type);
      if (cIsSpatial) node.children.push(walk(c, storey));
      else collect(c, node);
    }
    return node;
  }
  function collect(c, node) {
    node.elements.push(c.expressID);
    storeyOf.set(c.expressID, node.id);
    for (const cc of c.children || []) collect(cc, node);
  }
  const tree = walk(root, null);
  return { tree, storeyOf };
}

export async function elementInfo(api, modelID, id) {
  const out = { attrs: [], psets: [], material: [] };
  try {
    const it = await api.properties.getItemProperties(modelID, id, false);
    const keys = ['Name', 'Description', 'ObjectType', 'Tag', 'PredefinedType', 'GlobalId'];
    const lbl = { Name: 'Name', Description: 'Beschreibung', ObjectType: 'Objekttyp', Tag: 'Kennung (Tag)', PredefinedType: 'Vordef. Typ', GlobalId: 'GlobalId' };
    for (const k of keys) { const v = val(it[k]); if (v) out.attrs.push([lbl[k], v]); }
  } catch {}
  let ps = [];
  try {
    const tp = await api.properties.getTypeProperties(modelID, id, true);
    for (const t of tp || []) {
      const v = val(t.Name); if (v) out.attrs.push(['Typ', v]);
      for (const p of t.HasPropertySets || []) if (p && typeof p === 'object' && (p.HasProperties || p.Quantities)) ps.push(Object.assign({}, p, { fromType: true }));
    }
  } catch {}
  try { ps = (await api.properties.getPropertySets(modelID, id, true, false) || []).concat(ps); } catch {}
  try {
    for (const p of ps || []) {
      const rows = [];
      for (const pr of p.HasProperties || []) {
        const n = val(pr.Name); let v = '';
        if (pr.NominalValue) v = val(pr.NominalValue);
        else if (pr.ListValues) v = pr.ListValues.map(val).join(', ');
        else if (pr.EnumerationValues) v = pr.EnumerationValues.map(val).join(', ');
        if (pr.Unit && pr.Unit.Name) v += '';
        if (n) rows.push([n, v]);
      }
      for (const q of p.Quantities || []) {
        const n = val(q.Name);
        const qv = q.LengthValue || q.AreaValue || q.VolumeValue || q.WeightValue || q.CountValue || q.TimeValue;
        let unit = q.LengthValue ? ' m' : q.AreaValue ? ' m²' : q.VolumeValue ? ' m³' : q.WeightValue ? ' kg' : '';
        if (n) rows.push([n, val(qv) + unit]);
      }
      if (rows.length) out.psets.push({ name: (val(p.Name) || 'Eigenschaften') + (p.fromType ? ' (Typ)' : ''), rows });
    }
  } catch {}
  try {
    const mats = await api.properties.getMaterialsProperties(modelID, id, true, true);
    const names = new Set();
    const visit = (m, depth = 0) => {
      if (!m || depth > 6) return;
      if (Array.isArray(m)) { m.forEach(x => visit(x, depth + 1)); return; }
      if (typeof m !== 'object') return;
      if (m.Name && m.Name.value && /MATERIAL$/i.test(m.constructor && m.constructor.name || '') ) names.add(val(m.Name));
      if (m.type && m.Name && typeof m.Name === 'object' && 'value' in m.Name && !m.ForLayerSet && !m.MaterialLayers && !m.MaterialProfiles && !m.Materials && !m.MaterialConstituents) names.add(val(m.Name));
      for (const k of ['Material', 'Materials', 'MaterialLayers', 'MaterialProfiles', 'MaterialConstituents', 'ForLayerSet', 'ForProfileSet']) if (m[k]) visit(m[k], depth + 1);
      if (m.MaterialLayers || m.MaterialProfiles || m.MaterialConstituents) { if (m.Name && val(m.Name)) names.add(val(m.Name)); }
    };
    visit(mats);
    out.material = [...names].filter(Boolean);
  } catch {}
  return out;
}
