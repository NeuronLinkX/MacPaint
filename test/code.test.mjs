import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../src/svg/model.js";
import { codeOf, indexCode, splitElements, editCode, findAll, itemAt, makeFolder } from "../src/svg/code.js";
import { cropRect } from "../src/resize.js";
import { PaintEngine } from "../src/engine.js";
import { PRESETS } from "../src/presets.js";

const docOf = () => { const d = M.newDoc(200, 100); d.layers[0].objs.push(M.make("rect", { x: 1, y: 2, w: 30, h: 40 }), M.make("ellipse", { cx: 50, cy: 50, rx: 10, ry: 10 })); d.layers.push(M.newLayer("둘째")); d.layers[1].objs.push(M.make("rect", { x: 5, y: 5, w: 5, h: 5 })); return d; };
const h = { objOf: (m) => ({ id: M.uid(), type: "raw", markup: m, m: M.IDENT, opacity: 1, bb: { x: 0, y: 0, w: 1, h: 1 } }), importDoc: () => { throw new Error("전체 다시 읽기"); }, attrsOf: (t) => Object.fromEntries([...t.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]])) };

test("코드 색인: 개체 위치가 맞고 커서로 개체를 찾는다", () => {
  const d = docOf(), t = codeOf(d), v = indexCode(t, d); assert.ok(v.ok); assert.equal(v.items.length, 3);
  assert.match(t.slice(v.items[1].start, v.items[1].end), /^<ellipse .*\/>$/); assert.equal(itemAt(v, v.items[2].start + 3).id, d.layers[1].objs[0].id); assert.equal(itemAt(v, 3), null);
});
test("코드 편집: 고친 개체만 바뀌고 나머지는 그대로", () => {
  const d = docOf(), t = codeOf(d), v = indexCode(t, d), n = editCode(d, v, t.replace('cx="50"', 'cx="77"'), h);
  assert.equal(n.layers[0].objs[0], d.layers[0].objs[0]); assert.equal(n.layers[0].objs[1].type, "raw"); assert.equal(n.layers[0].objs[1].id, d.layers[0].objs[1].id); assert.equal(n.layers[1], d.layers[1]); assert.equal(d.layers[0].objs[1].cx, 50);
});
test("코드 편집: 줄 추가·삭제, 닫히지 않은 태그는 오류", () => {
  const d = docOf(), t = codeOf(d), v = indexCode(t, d), it = v.items[1];
  const add = editCode(d, v, `${t.slice(0, it.end)}\n    <circle r="3"/>${t.slice(it.end)}`, h); assert.equal(add.layers[0].objs.length, 3); assert.equal(add.layers[0].objs[1], d.layers[0].objs[1]); assert.match(add.layers[0].objs[2].markup, /circle/);
  const tail = editCode(d, v, t.replace("</g>", '<circle r="4"/></g>'), h); assert.deepEqual(tail.layers[0].objs.slice(0, 2), d.layers[0].objs); assert.equal(tail.layers[0].objs.length, 3);
  const del = editCode(d, v, t.slice(0, v.items[0].start) + t.slice(v.items[0].end), h); assert.deepEqual(del.layers[0].objs, [d.layers[0].objs[1]]);
  assert.throws(() => editCode(d, v, t.slice(0, it.end - 2) + ">" + t.slice(it.end), h), /닫/);
});
test("코드 편집: svg 태그의 너비와 배경색", () => {
  const d = docOf(), t = codeOf(d), v = indexCode(t, d);
  const w = editCode(d, v, t.replace('width="200"', 'width="320"'), h); assert.equal(w.w, 320); assert.equal(w.h, 100); assert.equal(w.layers, d.layers);
  assert.equal(editCode(d, v, t.replace('fill="#ffffff"', 'fill="#ff0000"'), h).bg, "#ff0000");
});
test("요소 나누기: 따옴표 속 >, 주석, 중첩", () => { assert.deepEqual(splitElements('<a t="x>y"/><!-- <b> --><g><g/></g>').map((e) => e.name), ["a", "g"]); assert.throws(() => splitElements("<g></a>")); assert.throws(() => splitElements("글자<g/>")); });
test("긴 data URI는 접었다가 그대로 편다", () => { const f = makeFolder(), s = `<image href="data:image/png;base64,${"A".repeat(400)}"/>`; assert.equal(f.fold(s), '<image href="embedded:1"/>'); assert.equal(f.unfold(f.fold(s)), s); });
test("코드 찾기: 대소문자 무시, 특수문자는 글자 그대로", () => { assert.deepEqual(findAll("Rect (a) rect", "rect").map((m) => m.start), [0, 9]); assert.deepEqual(findAll("Rect (a) rect", "(a)"), [{ start: 5, end: 8 }]); assert.deepEqual(findAll("a", ""), []); });

test("손잡이 크롭: 반대쪽은 고정, 최소 1px, 비율 유지, 한도", () => {
  assert.deepEqual(cropRect(100, 80, "se", -10, 20), { x: 0, y: 0, w: 90, h: 100 }); assert.deepEqual(cropRect(100, 80, "nw", 10, -20), { x: 10, y: -20, w: 90, h: 100 });
  assert.deepEqual(cropRect(100, 80, "e", -500, 99), { x: 0, y: 0, w: 1, h: 80 }); assert.deepEqual(cropRect(100, 50, "se", 100, 0, { keep: true }), { x: 0, y: 0, w: 200, h: 100 });
  const r = cropRect(100, 100, "se", 900, 900, { maxPx: 10000 }); assert.ok(r.w * r.h <= 10000);
});
test("엔진 resizeCanvas: 왼쪽·위를 자르고 오른쪽을 늘리며 되돌릴 수 있다", () => {
  const e = new PaintEngine(null, { ...PRESETS.sandbox, width: 20, height: 10 }, { rasterText: () => null, sprayMs: 0 }); e.setLocked(false);
  e.setTool("pencil"); e.setColor("fg", "#ff0000"); e.pointerDown({ x: 5, y: 5 }); e.pointerUp({ x: 5, y: 5 }); const red = e.bm.get(5, 5), paper = e.bm.get(0, 0); assert.notEqual(red, paper);
  assert.ok(e.resizeCanvas(4, 3, 30, 7)); assert.deepEqual([e.width, e.height], [30, 7]); assert.equal(e.bm.get(1, 2), red); assert.equal(e.bm.get(29, 6), paper);
  assert.equal(e.resizeCanvas(0, 0, 30, 7), false); e.undo(); assert.deepEqual([e.width, e.height], [20, 10]); assert.equal(e.bm.get(5, 5), red);
});

