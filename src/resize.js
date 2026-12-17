// 캔버스(아트보드) 모서리 손잡이: 끌어서 자르거나 늘리는 계산. PNG·SVG 편집기가 같이 쓴다.
export const HANDLES = { nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5] };
export const CURSOR = { nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize", n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize" };

/**
 * 손잡이 h를 (dx,dy)만큼 끌었을 때의 새 영역(기존 캔버스 좌표, 정수). 반대쪽 변은 움직이지 않는다.
 * keep: 비율 유지(모서리에서만). maxPx·maxSide: 크기 한도.
 */
export function cropRect(w, h, handle, dx, dy, { keep = false, maxPx = Infinity, maxSide = 16000 } = {}) {
  const W = handle.includes("w"), E = handle.includes("e"), N = handle.includes("n"), S = handle.includes("s");
  let nw = w + (E ? dx : W ? -dx : 0), nh = h + (S ? dy : N ? -dy : 0);
  if (keep && handle.length === 2) { const k = Math.max(nw / w, nh / h, 1 / Math.min(w, h)); nw = w * k; nh = h * k; }
  const fit = (v) => Math.max(1, Math.min(maxSide, Math.round(v)));
  nw = fit(nw); nh = fit(nh);
  if (nw * nh > maxPx) {
    if (handle.length === 1) { if (W || E) nw = Math.max(1, Math.floor(maxPx / nh)); else nh = Math.max(1, Math.floor(maxPx / nw)); }
    else { const k = Math.sqrt(maxPx / (nw * nh)); nw = Math.max(1, Math.floor(nw * k)); nh = Math.max(1, Math.floor(nh * k)); }
  }
  return { x: W ? w - nw : 0, y: N ? h - nh : 0, w: nw, h: nh };
}
