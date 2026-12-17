// 코드 창: 캔버스 옆에서 SVG 코드를 같이 고친다. 입력하면 잠시 뒤 캔버스에 반영되고, 캔버스를 고치면 코드가 따라온다.
import { codeOf, indexCode, itemAt, findAll, editCode, makeFolder } from "./code.js";
import { importRaw, objsFromMarkup, attrsOf } from "./raw.js";

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };
const LINE = 17, PAD = 8, WAIT = 350;

/** env: { doc(), sel(), setDoc(doc), select(id), undo(), redo(), save() } */
export function mountCodePane(env) {
  const { fold, unfold } = makeFolder();
  const ta = el("textarea", { className: "cp-ta", spellcheck: false, wrap: "off", autocomplete: "off", "aria-label": "SVG 코드" }); ta.setAttribute("autocorrect", "off"); ta.setAttribute("autocapitalize", "off"); ta.setAttribute("aria-label", "SVG 코드");
  const nums = el("pre", { className: "cp-nums" }), band = el("div", { className: "cp-band", hidden: true }), err = el("p", { className: "cp-err", hidden: true }), state = el("span", { className: "cp-state" });
  const q = el("input", { className: "cp-q", type: "text", placeholder: "찾기", spellcheck: false }), count = el("span", { className: "cp-count" }), hl = el("pre", { className: "cp-hl", hidden: true });
  const fb = (t, title, fn) => el("button", { type: "button", textContent: t, title, onclick: fn });
  const bar = el("div", { className: "cp-find", hidden: true }, q, count, fb("↑", "이전 (⇧Enter, ⇧⌘G)", () => step(-1)), fb("↓", "다음 (Enter, ⌘G)", () => step(1)), fb("×", "닫기 (Esc)", () => closeFind()));
  const root = el("section", { className: "cp" }, el("div", { className: "cp-head" }, el("b", { textContent: "SVG 코드" }), state, fb("찾기", "코드에서 찾기 (⌘F)", () => openFind())), bar, el("div", { className: "cp-edit" }, band, hl, el("div", { className: "cp-gutter" }, nums), ta), err);
  let view = indexCode("", env.doc()), canon = null, timer = 0, lines = 0, lastSel = "";

  const h = { objOf: (m) => { const o = objsFromMarkup(unfold(m), env.doc()); if (o.length !== 1) throw new Error("개체를 읽을 수 없습니다"); return o[0]; }, importDoc: (t) => importRaw(unfold(t)), attrsOf };
  const fail = (m) => { err.hidden = !m; err.textContent = m || ""; state.textContent = m ? "적용 안 됨" : ""; };
  const lineOf = (pos) => { let n = 0; for (let i = ta.value.indexOf("\n"); i >= 0 && i < pos; i = ta.value.indexOf("\n", i + 1)) n++; return n; };
  const scrolled = () => { nums.style.transform = `translateY(${-ta.scrollTop}px)`; band.style.transform = `translateY(${-ta.scrollTop}px)`; hl.style.transform = `translate(${-ta.scrollLeft}px, ${-ta.scrollTop}px)`; };
  const number = () => { const n = ta.value.split("\n").length; if (n !== lines) { lines = n; nums.textContent = Array.from({ length: n }, (_, i) => i + 1).join("\n"); } };
  function mark() {                                                           // 선택한 개체의 줄을 표시하고, 코드 창에 있지 않으면 그 줄로 스크롤
    const ids = env.sel(), its = view.ok && ta.value === view.text ? view.items.filter((i) => ids.includes(i.id)) : []; band.hidden = !its.length;
    if (!its.length) { lastSel = ""; return; }
    const a = lineOf(its[0].start + 1), b = lineOf(its[0].end); band.style.top = `${PAD + a * LINE}px`; band.style.height = `${(b - a + 1) * LINE}px`;
    const key = its[0].id; if (key !== lastSel && document.activeElement !== ta) { const y = a * LINE; if (y < ta.scrollTop || y + LINE * 2 > ta.scrollTop + ta.clientHeight) ta.scrollTop = Math.max(0, y - ta.clientHeight / 3); } lastSel = key; scrolled();
  }
  /** 캔버스 쪽이 바뀌었을 때 호출. 코드가 이미 같은 내용이면 입력 중인 글자는 건드리지 않는다. */
  function sync() {
    if (root.hidden) return;
    const next = fold(codeOf(env.doc()));
    if (next !== canon) { const p = ta.selectionStart, st = ta.scrollTop, sl = ta.scrollLeft; clearTimeout(timer); timer = 0; canon = next; ta.value = next; view = indexCode(next, env.doc()); ta.setSelectionRange(p, p); ta.scrollTop = st; ta.scrollLeft = sl; fail(""); number(); research(); }
    else if (view.ok && view.items.map((i) => i.id).join() !== env.doc().layers.flatMap((l) => l.objs.map((o) => o.id)).join()) view = indexCode(view.text, env.doc());   // 되돌리기 등으로 id만 달라진 경우
    mark();
  }
  function apply() {
    clearTimeout(timer); timer = 0; if (root.hidden || ta.value === view.text) { if (ta.value === view.text) fail(""); return true; }
    try {
      const text = ta.value, doc = editCode(env.doc(), view, text, h);
      canon = fold(codeOf(doc)); view = indexCode(text, doc); fail(""); env.setDoc(doc); pick(); return true;
    } catch (x) { fail(x.message); return false; }
  }
  const pick = () => { if (ta.value !== view.text) return; const it = itemAt(view, ta.selectionStart); if (it && !(env.sel().length === 1 && env.sel()[0] === it.id)) env.select(it.id); };

  // ── 찾기 ──
  let hits = [], at = -1;
  function paintHits() {                                                      // 글자는 투명하게 겹쳐 놓고 찾은 곳의 배경만 칠한다
    hl.hidden = bar.hidden || !hits.length; hl.replaceChildren(); count.textContent = q.value ? (hits.length ? `${at + 1}/${hits.length}` : "없음") : ""; if (hl.hidden) return;
    const from = Math.max(0, at - 500); let p = 0; for (const [i, m] of hits.slice(from, from + 1000).entries()) { hl.append(ta.value.slice(p, m.start), el("mark", { className: i + from === at ? "on" : "", textContent: ta.value.slice(m.start, m.end) })); p = m.end; }
    hl.append(ta.value.slice(p)); scrolled();
  }
  /** 글이나 검색어가 바뀌면 다시 찾는다. 커서 뒤 첫 항목을 현재 항목으로 둔다. */
  function research() { if (bar.hidden) return; hits = findAll(ta.value, q.value); const i = hits.findIndex((m) => m.start >= ta.selectionStart); at = hits.length ? Math.max(0, i) : -1; paintHits(); }
  function reveal() {
    const on = hl.querySelector("mark.on"); if (!on) return; const x = on.offsetLeft, y = on.offsetTop;
    if (y < ta.scrollTop + LINE || y + LINE * 2 > ta.scrollTop + ta.clientHeight) ta.scrollTop = Math.max(0, y - ta.clientHeight / 3);
    if (x < ta.scrollLeft || x + on.offsetWidth + 20 > ta.scrollLeft + ta.clientWidth) ta.scrollLeft = Math.max(0, x - ta.clientWidth / 3); scrolled();
  }
  function step(d) {
    if (!hits.length) return; const here = ta.selectionStart === hits[at].start && ta.selectionEnd === hits[at].end;
    if (here || d < 0) at = (at + d + hits.length) % hits.length; ta.setSelectionRange(hits[at].start, hits[at].end); pick(); paintHits(); reveal();   // 찾은 개체는 캔버스에서도 선택된다
  }
  function openFind() { const s = ta.value.slice(ta.selectionStart, ta.selectionEnd); if (document.activeElement === ta && s && !s.includes("\n")) q.value = s; bar.hidden = false; q.focus(); q.select(); research(); reveal(); }
  function closeFind() { bar.hidden = true; paintHits(); ta.focus({ preventScroll: true }); }
  const findKey = (e) => { const c = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(); if (c && k === "f") openFind(); else if (c && k === "g" && !bar.hidden) step(e.shiftKey ? -1 : 1); else return false; e.preventDefault(); return true; };
  q.oninput = () => { research(); reveal(); };
  q.onkeydown = (e) => { e.stopPropagation(); if (e.isComposing || findKey(e)) return; if (e.key === "Enter") { e.preventDefault(); step(e.shiftKey ? -1 : 1); } else if (e.key === "Escape") { e.preventDefault(); closeFind(); } };

  ta.oninput = () => { number(); research(); band.hidden = true; clearTimeout(timer); state.textContent = "입력 중…"; timer = setTimeout(apply, WAIT); };
  ta.onscroll = scrolled; ta.onblur = () => { if (timer) apply(); };
  ta.onclick = pick; ta.onkeyup = (e) => { if (/^(Arrow|Home|End|Page)/.test(e.key)) pick(); };
  ta.onkeydown = (e) => {
    e.stopPropagation(); if (findKey(e)) return; const c = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (k === "tab" && !e.shiftKey) { e.preventDefault(); ta.setRangeText("  ", ta.selectionStart, ta.selectionEnd, "end"); ta.oninput(); }
    else if (c && k === "z") { e.preventDefault(); if (apply()) (e.shiftKey ? env.redo : env.undo)(); else { canon = null; sync(); } }   // 잘못된 코드에서는 마지막으로 올바른 코드로
    else if (c && k === "s") { e.preventDefault(); if (apply()) env.save(); } else if (k === "escape") { if (bar.hidden) ta.blur(); else closeFind(); }
  };
  return { root, sync, flush: apply, find: openFind, fold, unfold, get view() { return view; } };
}
