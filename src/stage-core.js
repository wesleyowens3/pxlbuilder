// PXLBuilder Stage: streaming OBJ parser + optimiser for disguise props.
// Runs inside a Web Worker (browser / Electron) and under Node for tests.
// Pipeline: parse -> per class: filter objects -> weld -> simplify | boxes -> export OBJ.
'use strict';

/* ---------- growable typed arrays ---------- */
class Grow {
  constructor(T, n = 1 << 16) { this.T = T; this.a = new T(n); this.n = 0; }
  push(v) { if (this.n === this.a.length) this.grow(); this.a[this.n++] = v; }
  push3(x, y, z) { if (this.n + 3 > this.a.length) this.grow(); const a = this.a; a[this.n] = x; a[this.n + 1] = y; a[this.n + 2] = z; this.n += 3; }
  grow() { const b = new this.T(this.a.length * 2); b.set(this.a); this.a = b; }
  done() { return this.a.subarray(0, this.n); }
}

/* ---------- parser ---------- */
// Keeps positions (Float32, source units) and triangles (Uint32, 0-based, global vertex ids).
// Objects: {cls, f0, f1} = triangle range. Normals/UVs/materials are dropped: disguise props do not need them.
function createParser() {
  const pos = new Grow(Float32Array, 1 << 20), tri = new Grow(Uint32Array, 1 << 21);
  const objects = []; let cur = null, rest = '', lines = 0, nv = 0;
  const poly = [];
  function startObject(name) {
    if (cur) { cur.f1 = tri.n / 3; if (cur.f1 > cur.f0) objects.push(cur); }
    cur = { cls: (name || 'Default').trim() || 'Default', f0: tri.n / 3, f1: 0 };
  }
  function line(s) {
    lines++;
    const c0 = s.charCodeAt(0), c1 = s.charCodeAt(1);
    if (c0 === 118 && (c1 === 32 || c1 === 9)) { // "v "
      let i = 2, j; const L = s.length; const out = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        while (i < L && (s.charCodeAt(i) === 32 || s.charCodeAt(i) === 9)) i++;
        j = i; while (j < L && s.charCodeAt(j) !== 32 && s.charCodeAt(j) !== 9) j++;
        out[k] = +s.slice(i, j); i = j;
      }
      pos.push3(out[0], out[1], out[2]); nv++; return;
    }
    if (c0 === 102 && (c1 === 32 || c1 === 9)) { // "f "
      if (!cur) startObject('Default');
      poly.length = 0; let i = 2; const L = s.length;
      while (i < L) {
        while (i < L && (s.charCodeAt(i) === 32 || s.charCodeAt(i) === 9)) i++;
        if (i >= L) break;
        let j = i, neg = false, v = 0;
        if (s.charCodeAt(j) === 45) { neg = true; j++; }
        while (j < L) { const ch = s.charCodeAt(j); if (ch < 48 || ch > 57) break; v = v * 10 + (ch - 48); j++; }
        while (j < L && s.charCodeAt(j) !== 32 && s.charCodeAt(j) !== 9) j++;
        poly.push(neg ? nv - v : v - 1); i = j;
      }
      for (let k = 1; k + 1 < poly.length; k++) tri.push3(poly[0], poly[k], poly[k + 1]);
      return;
    }
    if ((c0 === 111 || c0 === 103) && (c1 === 32 || c1 === 9)) { startObject(s.slice(2)); return; } // "o " / "g "
  }
  return {
    push(text) {
      let s = rest + text, i = 0, j;
      while ((j = s.indexOf('\n', i)) !== -1) { let e = j; if (e > i && s.charCodeAt(e - 1) === 13) e--; if (e > i) line(s.slice(i, e)); i = j + 1; }
      rest = s.slice(i);
    },
    end() {
      if (rest) line(rest.replace(/\r$/, '')); rest = '';
      if (cur) { cur.f1 = tri.n / 3; if (cur.f1 > cur.f0) objects.push(cur); cur = null; }
      return { positions: pos.done(), triangles: tri.done(), objects, lines };
    }
  };
}

/* ---------- analysis ---------- */
function objectBox(m, o) {
  const P = m.positions, T = m.triangles; let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let t = o.f0 * 3; t < o.f1 * 3; t++) { const v = T[t] * 3, x = P[v], y = P[v + 1], z = P[v + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  return [x0, y0, z0, x1, y1, z1];
}
function summarise(m) {
  const byClass = new Map(); const all = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const o of m.objects) {
    o.box = objectBox(m, o);
    for (let k = 0; k < 3; k++) { all[k] = Math.min(all[k], o.box[k]); all[k + 3] = Math.max(all[k + 3], o.box[k + 3]); }
    let c = byClass.get(o.cls); if (!c) { c = { name: o.cls, objects: 0, tris: 0 }; byClass.set(o.cls, c); }
    c.objects++; c.tris += o.f1 - o.f0;
  }
  const ext = Math.max(all[3] - all[0], all[4] - all[1], all[5] - all[2]);
  const units = ext > 2000 ? 'mm' : ext > 200 ? 'cm' : 'm';
  return { classes: [...byClass.values()], bbox: all, vertices: m.positions.length / 3, triangles: m.triangles.length / 3, objects: m.objects.length, lines: m.lines, guessUnits: units };
}

/* ---------- geometry helpers ---------- */
function area(I, P) { let a = 0; for (let t = 0; t < I.length; t += 3) { const i = I[t] * 3, j = I[t + 1] * 3, k = I[t + 2] * 3;
  const ux = P[j] - P[i], uy = P[j + 1] - P[i + 1], uz = P[j + 2] - P[i + 2], vx = P[k] - P[i], vy = P[k + 1] - P[i + 1], vz = P[k + 2] - P[i + 2];
  a += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx); } return a / 2; }
function diag(I, P) { let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let t = 0; t < I.length; t++) { const i = I[t] * 3; const x = P[i], y = P[i + 1], z = P[i + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  return Math.hypot(x1 - x0, y1 - y0, z1 - z0) || 0; }

/* ---------- processing ---------- */
const UNIT = { mm: 0.001, cm: 0.01, m: 1, in: 0.0254, ft: 0.3048 };
// opts: {units, up:'z'|'y', weld (source-unit mm-equivalent handled by caller), modes:{cls:'full'|'simplify'|'boxes'|'off'},
//        weldMm, errorMm, ratio, minSizeMm, dedupe, floor}
function processModel(m, opts, simplifier, progress = () => {}) {
  const toMm = UNIT[opts.units] * 1000; // source units -> mm
  const weld = Math.max(1e-6, (opts.weldMm || 0) / toMm);
  const minSize = (opts.minSizeMm || 0) / toMm;
  const P = m.positions, T = m.triangles;
  const out = [];
  const classes = [...new Set(m.objects.map(o => o.cls))];
  classes.forEach((cls, ci) => {
    const mode = (opts.modes && opts.modes[cls]) || 'simplify';
    const objs = m.objects.filter(o => o.cls === cls);
    const res = { name: cls, mode, guarded: 0, kept: 0, objectsIn: objs.length, trisIn: objs.reduce((a, o) => a + o.f1 - o.f0, 0), objectsOut: 0, dropped: { small: 0, dup: 0 }, positions: null, indices: null };
    if (mode === 'off') { out.push(res); return; }
    // filter: tiny parts and stacked duplicates (same geometry at the same place)
    const seen = new Set(), keep = [];
    for (const o of objs) {
      const b = o.box, size = Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]);
      if (minSize > 0 && size < minSize) { res.dropped.small++; continue; }
      if (opts.dedupe) {
        const q = v => Math.round(v * toMm);
        const sig = `${o.f1 - o.f0}|${b.map(q).join(',')}`;
        if (seen.has(sig)) { res.dropped.dup++; continue; }
        seen.add(sig);
      }
      keep.push(o);
    }
    res.objectsOut = keep.length;
    if (mode === 'boxes') {
      const pos = new Float32Array(keep.length * 24), idx = new Uint32Array(keep.length * 36);
      const F = [0,2,1, 0,3,2, 4,5,6, 4,6,7, 0,1,5, 0,5,4, 1,2,6, 1,6,5, 2,3,7, 2,7,6, 3,0,4, 3,4,7];
      keep.forEach((o, k) => { const [x0, y0, z0, x1, y1, z1] = o.box;
        const C = [x0,y0,z0, x1,y0,z0, x1,y1,z0, x0,y1,z0, x0,y0,z1, x1,y0,z1, x1,y1,z1, x0,y1,z1];
        pos.set(C, k * 24); for (let i = 0; i < 36; i++) idx[k * 36 + i] = F[i] + k * 8; });
      res.positions = pos; res.indices = idx; out.push(res); progress({ stage: 'process', cls, i: ci, n: classes.length }); return;
    }
    // weld: quantise to the weld grid, one output vertex per occupied cell
    const map = new Map(), remap = new Map(); const pos = new Grow(Float32Array, 1 << 16), idx = new Grow(Uint32Array, 1 << 17);
    const R = 2097152, OFF = 1048576; // 2^21 cells per axis around the origin
    const vid = v => {
      let r = remap.get(v); if (r !== undefined) return r;
      const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
      const key = ((Math.round(x / weld) + OFF) * R + (Math.round(y / weld) + OFF)) * R + (Math.round(z / weld) + OFF);
      r = map.get(key); if (r === undefined) { r = pos.n / 3; pos.push3(x, y, z); map.set(key, r); }
      remap.set(v, r); return r;
    };
    const spans = [];
    for (const o of keep) { const s0 = idx.n; for (let t = o.f0 * 3; t < o.f1 * 3; t += 3) {
      const a = vid(T[t]), b = vid(T[t + 1]), c = vid(T[t + 2]);
      if (a !== b && b !== c && a !== c) idx.push3(a, b, c);
    } if (idx.n > s0) spans.push([s0, idx.n]); }
    let positions = pos.done().slice(), indices = idx.done().slice();
    if (mode === 'simplify' && simplifier && indices.length > 0) {
      const ratio = opts.ratio ?? 0, err = (opts.errorMm || 5) / toMm;
      const flags = opts.flags || ['ErrorAbsolute'];
      if (flags.includes('Prune')) simplifier.useExperimentalFeatures = true;
      const tgt = n => Math.max(3, Math.floor(n * ratio / 3) * 3);
      if (opts.perObject === false) indices = simplifier.simplify(indices, positions, 3, tgt(indices.length), err, flags)[0];
      else {
        // simplify object by object on a local copy, so one object's error budget never eats into another's
        const outI = new Grow(Uint32Array, indices.length), loc = new Map();
        for (const [s0, s1] of spans) {
          loc.clear(); const back = []; const li = new Uint32Array(s1 - s0);
          for (let i = s0; i < s1; i++) { const v = indices[i]; let l = loc.get(v); if (l === undefined) { l = back.length; loc.set(v, l); back.push(v); } li[i - s0] = l; }
          const lp = new Float32Array(back.length * 3); back.forEach((v, k) => { lp[k * 3] = positions[v * 3]; lp[k * 3 + 1] = positions[v * 3 + 1]; lp[k * 3 + 2] = positions[v * 3 + 2]; });
          let si = li;
          if (li.length > 36) {
            // quadric simplification can slide vertices along a flat face and shrink thin panels (drapes, slabs) to nothing.
            // Guard: keep the result only if surface area and size survive; else retry with open edges locked; else keep the original.
            const a0 = area(li, lp), b0 = diag(li, lp), keepArea = opts.keepArea ?? 0.85;
            const ok = s => s.length > 0 && area(s, lp) >= a0 * keepArea && diag(s, lp) >= b0 * 0.95;
            let s = simplifier.simplify(li, lp, 3, tgt(li.length), err, flags)[0];
            if (ok(s)) si = s;
            else {
              const tries = [[err, [...flags, 'LockBorder']], [err / 4, flags], [err / 4, [...flags, 'LockBorder']]];
              let done = false;
              for (const [e2, f2] of tries) { s = simplifier.simplify(li, lp, 3, tgt(li.length), e2, f2)[0]; if (ok(s)) { si = s; res.guarded++; done = true; break; } }
              if (!done) res.kept++;
            }
          }
          for (let i = 0; i < si.length; i++) outI.push(back[si[i]]);
        }
        indices = outI.done().slice();
      }
    }
    // compact unused vertices
    const used = new Int32Array(positions.length / 3).fill(-1); let n = 0;
    for (let i = 0; i < indices.length; i++) { const v = indices[i]; if (used[v] < 0) used[v] = n++; }
    const cp = new Float32Array(n * 3);
    for (let v = 0; v < used.length; v++) if (used[v] >= 0) { cp[used[v] * 3] = positions[v * 3]; cp[used[v] * 3 + 1] = positions[v * 3 + 1]; cp[used[v] * 3 + 2] = positions[v * 3 + 2]; }
    const ci2 = new Uint32Array(indices.length); for (let i = 0; i < indices.length; i++) ci2[i] = used[indices[i]];
    res.positions = cp; res.indices = ci2; out.push(res);
    progress({ stage: 'process', cls, i: ci, n: classes.length });
  });
  // output transform: source units -> metres, Z-up -> Y-up, optional floor at 0
  const s = UNIT[opts.units];
  let minUp = Infinity;
  for (const r of out) if (r.positions) {
    const p = r.positions;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i] * s, y = p[i + 1] * s, z = p[i + 2] * s;
      if (opts.up === 'z') { p[i] = x; p[i + 1] = z; p[i + 2] = -y; } else { p[i] = x; p[i + 1] = y; p[i + 2] = z; }
      if (p[i + 1] < minUp) minUp = p[i + 1];
    }
  }
  if (opts.floor && isFinite(minUp)) for (const r of out) if (r.positions) for (let i = 1; i < r.positions.length; i += 3) r.positions[i] -= minUp;
  for (const r of out) { r.trisOut = r.indices ? r.indices.length / 3 : 0; r.vertsOut = r.positions ? r.positions.length / 3 : 0; }
  return out;
}

/* ---------- export ---------- */
function fmt(v, d) { let s = v.toFixed(d); if (s.indexOf('.') >= 0) { s = s.replace(/0+$/, ''); if (s.endsWith('.')) s = s.slice(0, -1); } return s === '-0' ? '0' : s; }
function objText(meshes, { decimals = 3, normals = 'none', header = '' } = {}) {
  const parts = [`# ${header || 'PXLBuilder export'}\n# units: metres, Y up\n`];
  let base = 0, nbase = 0;
  for (const r of meshes) {
    if (!r.indices || !r.indices.length) continue;
    const p = r.positions, I = r.indices;
    parts.push(`o ${r.name.replace(/\s+/g, '_')}\n`);
    let buf = [];
    for (let i = 0; i < p.length; i += 3) { buf.push(`v ${fmt(p[i], decimals)} ${fmt(p[i + 1], decimals)} ${fmt(p[i + 2], decimals)}`); if (buf.length > 50000) { parts.push(buf.join('\n') + '\n'); buf = []; } }
    if (buf.length) parts.push(buf.join('\n') + '\n'); buf = [];
    if (normals === 'flat') {
      for (let t = 0; t < I.length; t += 3) {
        const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
        const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1;
        buf.push(`vn ${fmt(nx / l, 3)} ${fmt(ny / l, 3)} ${fmt(nz / l, 3)}`); if (buf.length > 50000) { parts.push(buf.join('\n') + '\n'); buf = []; }
      }
      if (buf.length) parts.push(buf.join('\n') + '\n'); buf = [];
    }
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] + 1 + base, b = I[t + 1] + 1 + base, c = I[t + 2] + 1 + base;
      if (normals === 'flat') { const n = t / 3 + 1 + nbase; buf.push(`f ${a}//${n} ${b}//${n} ${c}//${n}`); } else buf.push(`f ${a} ${b} ${c}`);
      if (buf.length > 50000) { parts.push(buf.join('\n') + '\n'); buf = []; }
    }
    if (buf.length) parts.push(buf.join('\n') + '\n');
    base += p.length / 3; nbase += I.length / 3;
  }
  return parts.join('');
}

/* ---------- worker glue ---------- */
if (typeof self !== 'undefined' && typeof self.postMessage === 'function' && typeof window === 'undefined') {
  let model = null, result = null, parser = null, meta = null;
  const post = (m, t) => self.postMessage(m, t || []);
  const simp = self.MeshoptSimplifier;
  async function finishLoad() {
    model = parser.end(); parser = null; result = null;
    post({ type: 'progress', stage: 'analyse', pct: 1 });
    post({ type: 'loaded', name: meta.name, size: meta.size, summary: summarise(model) });
  }
  self.onmessage = async e => {
    const d = e.data;
    try {
      if (d.type === 'load') {
        meta = { name: d.file.name, size: d.file.size }; parser = createParser();
        const reader = d.file.stream().getReader(), dec = new TextDecoder(); let got = 0, last = 0;
        for (;;) { const { done, value } = await reader.read(); if (done) break; got += value.length; parser.push(dec.decode(value, { stream: true }));
          if (got - last > 8e6) { last = got; post({ type: 'progress', stage: 'read', pct: got / meta.size }); } }
        parser.push(dec.decode()); await finishLoad();
      } else if (d.type === 'begin') { meta = { name: d.name, size: d.size }; parser = createParser(); parser.dec = new TextDecoder(); parser.got = 0; parser.last = 0; }
      else if (d.type === 'chunk') { parser.push(parser.dec.decode(d.bytes, { stream: true })); parser.got += d.bytes.byteLength;
        if (parser.got - parser.last > 8e6) { parser.last = parser.got; post({ type: 'progress', stage: 'read', pct: parser.got / meta.size }); } }
      else if (d.type === 'end') { parser.push(parser.dec.decode()); await finishLoad(); }
      else if (d.type === 'build') {
        let sim = simp;
        if (sim && sim.ready) { try { await sim.ready; } catch (err) { sim = null; post({ type: 'warn', message: 'Simplification is unavailable here, so models are only welded and cleaned.' }); } }
        const t0 = Date.now();
        result = processModel(model, d.opts, sim, p => post({ type: 'progress', stage: 'process', pct: (p.i + 1) / p.n, cls: p.cls }));
        const meshes = result.map(r => ({ name: r.name, mode: r.mode, objectsIn: r.objectsIn, objectsOut: r.objectsOut, trisIn: r.trisIn, trisOut: r.trisOut, vertsOut: r.vertsOut, dropped: r.dropped,
          positions: r.positions ? r.positions.slice() : null, indices: r.indices ? r.indices.slice() : null }));
        const tr = []; meshes.forEach(m => { if (m.positions) tr.push(m.positions.buffer, m.indices.buffer); });
        post({ type: 'built', ms: Date.now() - t0, meshes }, tr);
      } else if (d.type === 'export') {
        const files = [];
        const kept = result.filter(r => r.indices && r.indices.length);
        if (d.opts.single) files.push({ name: `${d.opts.base}.obj`, text: objText(kept, { ...d.opts, header: d.opts.base }) });
        else for (const r of kept) files.push({ name: `${d.opts.base}_${r.name.replace(/[^\w-]+/g, '_')}.obj`, text: objText([r], { ...d.opts, header: `${d.opts.base} / ${r.name}` }) });
        post({ type: 'exported', files });
      }
    } catch (err) { post({ type: 'error', message: err && err.message || String(err) }); }
  };
}
if (typeof module === 'object' && module.exports) module.exports = { createParser, summarise, processModel, objText };
