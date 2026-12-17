// 코드 편집: 문서 ↔ SVG 코드(한 줄에 개체 하나) 변환과, 고친 부분만 문서에 반영하는 계산.
import { objSvg, make } from "./model.js";
import { parsePathD } from "./parse.js";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const ROOT_NS = / xmlns(:xlink)?="http:\/\/www\.w3\.org\/(2000\/svg|1999\/xlink)"/g;
const tidy = (s) => s.replace(/ data-id="[^"]*"/g, "").replace(ROOT_NS, "");
const bare = (o) => o.type === "raw" && o.m.every((v, i) => Math.abs(v - [1, 0, 0, 1, 0, 0][i]) < 1e-9) && !(o.opacity < 1);
export const objCode = (o) => tidy(bare(o) ? o.markup : objSvg(o)).trim();

/** 편집기용 전체 코드. 숨긴 레이어도 들어가고, 레이어는 <g data-layer="이름">으로 나타낸다. */
export function codeOf(doc) {
  const attrs = Object.entries(doc.rootAttrs || {}).map(([k, v]) => ` ${k}="${esc(v)}"`).join("");
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${doc.w}" height="${doc.h}" viewBox="0 0 ${doc.w} ${doc.h}"${attrs}>`];
  if (doc.css?.trim()) out.push(`  <style>${doc.css.trim()}</style>`);
  if (doc.defs) out.push(`  ${doc.defs.replace(ROOT_NS, "")}`);
  if (doc.bg && doc.bg !== "none") out.push(`  <rect data-bg="1" width="${doc.w}" height="${doc.h}" fill="${esc(doc.bg)}"/>`);
  for (const l of doc.layers) out.push(`  <g data-layer="${esc(l.name)}"${l.locked ? ' data-locked="1"' : ""}${l.visible ? "" : ' display="none"'}>`, ...l.objs.map((o) => `    ${objCode(o)}`), "  </g>");
  return [...out, "</svg>"].join("\n");
}

/** 나란히 놓인 최상위 요소들의 위치. 태그가 안 맞으면 알아볼 수 있는 오류를 던진다. */
export function splitElements(src) {
  const out = [], stack = []; let i = 0;
  const skip = (end, from) => { const j = src.indexOf(end, from); if (j < 0) throw new Error("주석이나 선언이 닫히지 않았습니다"); return j + end.length; };
  while (i < src.length) {
    const lt = src.indexOf("<", i), text = src.slice(i, lt < 0 ? src.length : lt);
    if (!stack.length && text.trim()) throw new Error(`태그 밖에 글자가 있습니다: “${text.trim().slice(0, 20)}”`);
    if (lt < 0) break;
    if (src.startsWith("<!--", lt)) { i = skip("-->", lt); continue; }
    if (src.startsWith("<![CDATA[", lt)) { i = skip("]]>", lt); continue; }
    if (src[lt + 1] === "?" || src[lt + 1] === "!") { i = skip(">", lt); continue; }
    let j = lt + 1, q = ""; for (; j < src.length; j++) { const c = src[j]; if (q) { if (c === q) q = ""; } else if (c === '"' || c === "'") q = c; else if (c === ">") break; else if (c === "<") break; }
    const name = /^\/?\s*([\w:.-]+)/.exec(src.slice(lt + 1, j))?.[1];
    if (src[j] !== ">" || !name) throw new Error(`태그가 끝나지 않았습니다: “${src.slice(lt, lt + 24)}”`);
    i = j + 1;
    if (src[lt + 1] === "/") {
      const open = stack.pop(); if (!open || open.name !== name) throw new Error(open ? `<${open.name}>가 </${name}>로 닫혔습니다` : `여는 태그가 없는 </${name}>가 있습니다`);
      if (!stack.length) out.push({ name, start: open.start, end: i, innerStart: open.inner, innerEnd: lt, tag: src.slice(open.start, open.inner) });
    } else if (src[j - 1] === "/") { if (!stack.length) out.push({ name, start: lt, end: i, innerStart: i, innerEnd: i, tag: src.slice(lt, i) }); }
    else stack.push({ name, start: lt, inner: i });
  }
  if (stack.length) throw new Error(`<${stack.at(-1).name}> 태그가 닫히지 않았습니다`);
  return out;
}

/** 코드 속 위치 ↔ 개체 id 색인. 문서와 개수가 맞지 않으면 ok=false(선택 연동만 쉬고 편집은 된다). */
export function indexCode(text, doc) {
  const v = { text, ok: false, root: null, bg: null, layers: [], items: [] };
  try {
    const root = splitElements(text).find((e) => e.name === "svg"); if (!root) return v; v.root = root;
    const at = (base, e) => ({ ...e, start: e.start + base, end: e.end + base, innerStart: e.innerStart + base, innerEnd: e.innerEnd + base });
    const kids = splitElements(text.slice(root.innerStart, root.innerEnd)).map((e) => at(root.innerStart, e));
    v.bg = kids.find((e) => /\sdata-bg=/.test(e.tag)) || null;
    const gs = kids.filter((e) => e.name === "g" && /\sdata-layer=/.test(e.tag)); if (gs.length !== doc.layers.length) return v;
    if (kids.some((e) => e !== v.bg && !gs.includes(e) && !["style", "defs", "title", "desc", "metadata", "linearGradient", "radialGradient", "pattern", "marker", "clipPath", "mask", "symbol", "filter"].includes(e.name))) return v;
    for (const [i, g] of gs.entries()) {
      const l = doc.layers[i], els = splitElements(text.slice(g.innerStart, g.innerEnd)).map((e) => at(g.innerStart, e)); if (els.length !== l.objs.length) return v;
      v.layers.push({ ...g, id: l.id }); els.forEach((e, k) => v.items.push({ id: l.objs[k].id, layer: l.id, start: e.start, end: e.end }));
    }
    v.ok = true;
  } catch {}
  return v;
}
export const itemAt = (view, pos) => (view.ok ? view.items.find((i) => pos >= i.start && pos <= i.end) || null : null);

/** 대소문자를 가리지 않고 찾은 위치들. */
export function findAll(text, q) {
  if (!q) return []; const out = [], re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  for (const m of text.matchAll(re)) out.push({ start: m.index, end: m.index + m[0].length }); return out;
}

/** 앞뒤로 같은 부분을 뺀, 실제로 바뀐 구간. */
export function diffRange(a, b) {
  let s = 0; const m = Math.min(a.length, b.length); while (s < m && a[s] === b[s]) s++;
  let e = 0; while (e < m - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  let endA = a.length - e, endB = b.length - e;
  if (s > 0 && a[s - 1] === "<" && (endA === s ? b[endB - 1] === "<" : endB === s && a[endA - 1] === "<")) { s--; endA--; endB--; }   // 요소를 통째로 넣거나 뺀 경우 "<"부터 바뀐 것으로 본다
  return { start: s, endA, endB };
}

/**
 * 코드 편집을 문서에 반영한다. 한 레이어 안에서 고쳤으면 그 개체만 바꾸고(나머지는 id·속성 그대로), 아니면 문서 전체를 다시 읽는다.
 * h: { objOf(markup) → 개체, importDoc(text) → 문서, attrsOf(tag) → {이름: 값} }
 */
export function editCode(doc, view, text, h) {
  if (text === view.text) return doc;
  const d = diffRange(view.text, text), shift = text.length - view.text.length;
  if (view.ok) {
    const L = view.layers.find((l) => d.start >= l.innerStart && d.endA <= l.innerEnd);
    if (L) {
      const items = view.items.filter((i) => i.layer === L.id), hitIt = items.filter((i) => i.start <= d.endA && i.end >= d.start);
      const from = hitIt.length ? Math.min(hitIt[0].start, d.start) : d.start, to = hitIt.length ? Math.max(hitIt.at(-1).end, d.endA) : d.endA;
      const sub = text.slice(from, to + shift), els = splitElements(sub), objsOf = doc.layers.find((l) => l.id === L.id).objs;
      const old = hitIt.map((i) => ({ code: view.text.slice(i.start, i.end), o: objsOf.find((o) => o.id === i.id), used: false }));
      const objs = els.map((e) => { const code = sub.slice(e.start, e.end), keep = old.find((x) => !x.used && x.code === code); if (keep) { keep.used = true; return keep.o; } return h.objOf(code); });   // 글자가 그대로인 개체는 원래 것을 쓴다
      if (objs.length === hitIt.length) objs.forEach((o, i) => { if (!old.some((x) => x.o === o) && !old[i].used) o.id = hitIt[i].id; });
      const first = hitIt.length ? items.indexOf(hitIt[0]) : items.filter((i) => i.end <= d.start).length;
      return { ...doc, layers: doc.layers.map((l) => (l.id === L.id ? { ...l, objs: [...l.objs.slice(0, first), ...objs, ...l.objs.slice(first + hitIt.length)] } : l)) };
    }
    if (d.start > view.root.start && d.endA < view.root.innerStart) {             // <svg …> 태그만 고침: 크기·루트 속성
      const a0 = h.attrsOf(view.root.tag), a = h.attrsOf(splitElements(text).find((e) => e.name === "svg").tag), vb = (a.viewBox || "").split(/[\s,]+/).map(Number), num = (v) => (Number.parseFloat(v) > 0 ? Math.round(Number.parseFloat(v)) : 0);
      const sized = a.width !== a0.width || a.height !== a0.height;
      if (sized || a.viewBox === a0.viewBox || (vb[0] === 0 && vb[1] === 0)) {
        const w = sized ? num(a.width) : a.viewBox !== a0.viewBox ? num(vb[2]) : doc.w, hh = sized ? num(a.height) : a.viewBox !== a0.viewBox ? num(vb[3]) : doc.h; if (!w || !hh) throw new Error("문서 너비·높이가 올바르지 않습니다");
        return { ...doc, w, h: hh, rootAttrs: Object.fromEntries(Object.entries(a).filter(([k]) => !/^(xmlns|width$|height$|viewBox$|on)/i.test(k))) };
      }
    }
    if (view.bg && d.start > view.bg.start && d.endA < view.bg.end) { const a = h.attrsOf(text.slice(view.bg.start, view.bg.end + shift)); if (a["data-bg"]) return { ...doc, bg: a.fill || "none" }; }
  }
  return h.importDoc(text);
}

// ── 긴 data: URI 접기 — 편집창에는 짧은 표시만 보이고, 적용할 때 원래 값으로 되돌린다 ──
export function makeFolder() {
  const byUri = new Map(), byTok = new Map();
  return {
    fold: (s) => s.replace(/data:[\w.+-]+\/[\w.+-]+;base64,[A-Za-z0-9+/=\s]{200,}/g, (u) => { let t = byUri.get(u); if (!t) { t = `embedded:${byUri.size + 1}`; byUri.set(u, t); byTok.set(t, u); } return t; }),
    unfold: (s) => s.replace(/embedded:\d+/g, (t) => byTok.get(t) ?? t),
  };
}

// ── 단순한 요소는 편집기 고유 개체(앵커·모서리 반경·글자 편집 가능)로 읽는다. 조금이라도 다르면 null → 원본 보존(raw) ──
const PAINT = ["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "opacity"], NUM = /^\s*-?(\d+\.?\d*|\.\d+)(e-?\d+)?(px)?\s*$/i;
const GEOM = { rect: ["x", "y", "width", "height", "rx"], ellipse: ["cx", "cy", "rx", "ry"], circle: ["cx", "cy", "r"], path: ["d"], image: ["x", "y", "width", "height", "href", "preserveAspectRatio"], text: ["x", "y", "font-size", "font-family", "font-weight", "font-style", "dominant-baseline", "xml:space"], g: [] };
/** plain: 상속되는 루트 스타일·CSS가 없어서, 빠진 칠·선을 SVG 기본값으로 봐도 되는지 */
export function nativeOf(el, plain = false) {
  const tag = el.localName, geom = GEOM[tag]; if (!geom) return null;
  const a = {}; for (const { name, value } of el.attributes) { if (/^xmlns/.test(name)) continue; if (!geom.includes(name) && !PAINT.includes(name)) return null; a[name] = value; }
  for (const k of ["x", "y", "width", "height", "rx", "cx", "cy", "ry", "r", "font-size", "stroke-width", "opacity"]) if (a[k] !== undefined && !NUM.test(a[k])) return null;
  const n = (k, d = 0) => (a[k] === undefined ? d : Number.parseFloat(a[k])), opacity = n("opacity", 1);
  if (tag === "g") {
    if (Object.keys(a).some((k) => k !== "opacity") || !el.children.length) return null;
    const children = [...el.children].map((c) => nativeOf(c, plain)); return children.every(Boolean) ? make("group", { children }, { fill: "none", stroke: "none", opacity }) : null;
  }
  if (tag !== "image" && !plain && (a.fill === undefined || a.stroke === undefined)) return null;
  if (/^(inherit|currentcolor|context-)/i.test(`${a.fill || ""}`) || /^(inherit|currentcolor|context-)/i.test(`${a.stroke || ""}`)) return null;
  const st = { fill: a.fill ?? "#000000", stroke: a.stroke ?? "none", sw: n("stroke-width", 1), opacity, ...(a["stroke-linecap"] ? { cap: a["stroke-linecap"] } : {}), ...(a["stroke-linejoin"] ? { join: a["stroke-linejoin"] } : {}) };
  if (tag !== "text" && el.children.length) return null;                       // <title>·<animate> 등이 있으면 그대로 보존
  if (tag === "rect") return n("width") > 0 && n("height") > 0 ? make("rect", { x: n("x"), y: n("y"), w: n("width"), h: n("height"), r: n("rx") }, st) : null;
  if (tag === "circle") return n("r") > 0 ? make("ellipse", { cx: n("cx"), cy: n("cy"), rx: n("r"), ry: n("r") }, st) : null;
  if (tag === "ellipse") return n("rx") > 0 && n("ry") > 0 ? make("ellipse", { cx: n("cx"), cy: n("cy"), rx: n("rx"), ry: n("ry") }, st) : null;
  if (tag === "path") { const s = parsePathD(a.d || ""); return s.length === 1 && s[0].nodes.length > 1 && !/[aA]/.test(a.d) ? make("path", s[0], st) : null; }
  if (tag === "image") return a.href && a.preserveAspectRatio === "none" && n("width") > 0 && n("height") > 0 ? make("image", { x: n("x"), y: n("y"), w: n("width"), h: n("height"), href: a.href }, { opacity }) : null;
  if (tag === "text") {
    if (a["dominant-baseline"] !== "text-before-edge") return null; const sp = [...el.children], size = n("font-size", 16);
    const plainLine = (c, i) => c.localName === "tspan" && !c.children.length && [...c.attributes].every((t) => /^xmlns/.test(t.name) || t.name === "x" || t.name === "dy") && Math.abs(Number.parseFloat(c.getAttribute("x") ?? a.x) - n("x")) < 0.02 && Math.abs(Number.parseFloat(c.getAttribute("dy") ?? 0) - (i ? size * 1.2 : 0)) < 0.02;
    if (!sp.every(plainLine) || (sp.length && sp.map((c) => c.textContent).join("") !== el.textContent)) return null;
    return make("text", { x: n("x"), y: n("y"), size, text: (sp.length ? sp.map((c) => (c.textContent === " " ? "" : c.textContent)) : [el.textContent]).join("\n"), font: a["font-family"], bold: a["font-weight"] === "bold", italic: a["font-style"] === "italic" }, st);
  }
  return null;
}
