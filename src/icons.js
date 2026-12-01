const s = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
export const ICONS = {
  open: s('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1"/><path d="M3 7v10a2 2 0 0 0 2 2h13l3-8H7l-3 8"/>'),
  recent: s('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  window: s('<rect x="3" y="5" width="13" height="11" rx="1.5"/><path d="M8 19h11a2 2 0 0 0 2-2V9"/>'),
  cursor: s('<path d="M5 3l14 7-6 2-2 6z"/>'),
  dist: s('<path d="M4 17L20 7"/><path d="M2.5 14.5l3 4.5M18.5 4.5l3 4.5"/>'),
  chain: s('<path d="M3 18l6-8 6 5 6-9"/><circle cx="3" cy="18" r="1.3" fill="currentColor"/><circle cx="9" cy="10" r="1.3" fill="currentColor"/><circle cx="15" cy="15" r="1.3" fill="currentColor"/><circle cx="21" cy="6" r="1.3" fill="currentColor"/>'),
  angle: s('<path d="M4 19h16M4 19L15 5"/><path d="M10 19a6 6 0 0 0-2.2-4.7"/>'),
  area: s('<path d="M4 7l7-3 9 5-3 10-11-1z" fill="currentColor" fill-opacity=".18"/>'),
  note: s('<path d="M4 20l6-6"/><path d="M4 20l1-4 3 3z" fill="currentColor"/><rect x="11" y="3" width="10" height="8" rx="1.5"/><path d="M13.5 6h5M13.5 8.5h3"/>'),
  cloud: s('<path d="M7 18a4 4 0 0 1-.6-8 5 5 0 0 1 9.6-1.5A4 4 0 1 1 17 18z"/>'),
  layerfind: s('<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 4-2.2"/><circle cx="18" cy="17" r="2.6"/><path d="M20 19l2 2"/>'),
  snap: s('<rect x="8" y="8" width="8" height="8"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>'),
  fit: s('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><rect x="8" y="8" width="8" height="8" rx="1"/>'),
  copy: s('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/>'),
  image: s('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 17l-5-5-9 8"/>'),
  pdf: s('<path d="M6 2h9l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"/><path d="M14 2v6h6"/><path d="M8 13h2.2a1.4 1.4 0 0 1 0 2.8H8V13zm0 2.8V18M13 13v5h1.2a2.5 2.5 0 0 0 0-5H13zM18 13h-2v5M16 15.5h1.6"/>'),
  save: s('<path d="M5 3h11l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v5h8V3M7 21v-7h10v7"/>'),
  help: s('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7v.5"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>')
};
