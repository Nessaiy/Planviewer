// AutoCAD Color Index (ACI) → RGB
function hsv(h, s, v) {
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

export const ACI = new Array(256);
ACI[0] = [0, 0, 0];
ACI[1] = [255, 0, 0]; ACI[2] = [255, 255, 0]; ACI[3] = [0, 255, 0]; ACI[4] = [0, 255, 255];
ACI[5] = [0, 0, 255]; ACI[6] = [255, 0, 255]; ACI[7] = [255, 255, 255]; ACI[8] = [128, 128, 128]; ACI[9] = [192, 192, 192];
const V = [255, 165, 127, 76, 38];
for (let i = 10; i < 250; i++) {
  const hue = Math.floor((i - 10) / 10) * 15;
  const k = (i - 10) % 10;
  const v = V[Math.floor(k / 2)] / 255;
  const s = k % 2 === 0 ? 1 : 0.5;
  ACI[i] = hsv(hue, s, v);
}
const G = [51, 80, 105, 130, 190, 255];
for (let i = 250; i < 256; i++) ACI[i] = [G[i - 250], G[i - 250], G[i - 250]];

export function aciToInt(i) {
  const c = ACI[Math.abs(i)] || ACI[7];
  return (c[0] << 16) | (c[1] << 8) | c[2];
}
