/* ============================================================
   NEXUS GEARWORKS · Parametric Engineering Drawing Engine
   Generates A3 landscape CAD-style sheets as standalone SVG.
   Sheets: assembly / gear1 / gear2 / schedule
   ============================================================ */
(function (global) {
  'use strict';

  const W = 1680;
  const H = 1188;

  const C = {
    paper: '#f5f8f9',
    white: '#ffffff',
    ink: '#122b35',
    ink2: '#33515c',
    ink3: '#65818b',
    line: '#1a333d',
    thin: '#7b959e',
    grid: '#e4edef',
    dim: '#0b7a93',
    dimDark: '#075a6c',
    center: '#bf4a32',
    accent: '#0aa0bc',
    accentSoft: '#e2f4f7',
    navy: '#0c2530',
    navy2: '#123d4a',
    good: '#1b8a5a',
    goodSoft: '#e2f5ea',
    warn: '#bd7412',
    warnSoft: '#fdf1dd',
    hatchBg: '#e2ecef',
    hatchLine: '#7896a0'
  };

  const FONT = {
    cn: "'Microsoft YaHei', 'PingFang SC', 'Noto Sans SC', 'SimHei', sans-serif",
    num: "'Bahnschrift', 'DIN Alternate', 'Segoe UI', 'Microsoft YaHei', Arial, sans-serif",
    mono: "'Cascadia Mono', 'Consolas', 'Courier New', 'Microsoft YaHei', monospace"
  };

  const SHEETS = [
    { id: 'assembly', name: '总装图', code: 'ZZ-01', sheetNo: 1, total: 4 },
    { id: 'gear1', name: '主动齿轮', code: 'G1-02', sheetNo: 2, total: 4 },
    { id: 'gear2', name: '从动齿轮', code: 'G2-03', sheetNo: 3, total: 4 },
    { id: 'schedule', name: '参数表', code: 'PS-00', sheetNo: 4, total: 4 }
  ];

  /* ── basic helpers ─────────────────────────── */
  const n = (v) => {
    const r = Math.round(Number(v) * 100) / 100;
    return Object.is(r, -0) ? 0 : r;
  };
  const fx = (v, d = 2) => Number(v).toFixed(d);
  const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const pad2 = (v) => String(v).padStart(2, '0');
  const today = () => {
    const d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  };
  const round6 = (v) => Math.round(v * 1e6) / 1e6;

  function attrs(o) {
    return Object.keys(o).filter((k) => o[k] !== undefined && o[k] !== null && o[k] !== '')
      .map((k) => ' ' + k + '="' + String(o[k]).replace(/"/g, '&quot;') + '"').join('');
  }

  function line(x1, y1, x2, y2, o = {}) {
    return '<line' + attrs({
      x1: n(x1), y1: n(y1), x2: n(x2), y2: n(y2),
      stroke: o.color || C.line, 'stroke-width': o.w === undefined ? 1.5 : o.w,
      'stroke-dasharray': o.dash, 'stroke-linecap': o.cap || 'butt', opacity: o.opacity
    }) + '/>';
  }

  function rect(x, y, w, h, o = {}) {
    return '<rect' + attrs({
      x: n(x), y: n(y), width: n(w), height: n(h), rx: o.rx, fill: o.fill === undefined ? 'none' : o.fill,
      stroke: o.stroke, 'stroke-width': o.sw, 'stroke-dasharray': o.dash, opacity: o.opacity,
      transform: o.transform, 'fill-opacity': o.fillOpacity
    }) + '/>';
  }

  function circle(cx, cy, r, o = {}) {
    return '<circle' + attrs({
      cx: n(cx), cy: n(cy), r: n(Math.max(0, r)), fill: o.fill === undefined ? 'none' : o.fill,
      stroke: o.stroke, 'stroke-width': o.sw, 'stroke-dasharray': o.dash, opacity: o.opacity,
      'fill-opacity': o.fillOpacity
    }) + '/>';
  }

  function pathEl(d, o = {}) {
    return '<path' + attrs({
      d, fill: o.fill === undefined ? 'none' : o.fill, stroke: o.stroke, 'stroke-width': o.sw,
      'stroke-dasharray': o.dash, 'stroke-linecap': o.cap || 'butt', 'stroke-linejoin': o.join || 'miter',
      opacity: o.opacity, 'fill-rule': o.fillRule
    }) + '/>';
  }

  function polyline(points, o = {}) {
    return '<polyline' + attrs({
      points: points.map((p) => n(p[0]) + ',' + n(p[1])).join(' '),
      fill: 'none', stroke: o.color || C.line, 'stroke-width': o.w === undefined ? 1.5 : o.w,
      'stroke-dasharray': o.dash, 'stroke-linecap': o.cap || 'round', 'stroke-linejoin': o.join || 'round', opacity: o.opacity
    }) + '/>';
  }

  function polygon(points, o = {}) {
    return '<polygon' + attrs({
      points: points.map((p) => n(p[0]) + ',' + n(p[1])).join(' '),
      fill: o.fill === undefined ? C.line : o.fill, stroke: o.stroke, 'stroke-width': o.sw,
      opacity: o.opacity, 'fill-opacity': o.fillOpacity, 'stroke-linejoin': o.join || 'round'
    }) + '/>';
  }

  function text(x, y, str, o = {}) {
    return '<text' + attrs({
      x: n(x), y: n(y), fill: o.fill || C.ink, 'font-size': o.size || 15,
      'font-family': o.family || FONT.num, 'font-weight': o.weight || 500,
      'text-anchor': o.anchor || 'start', 'dominant-baseline': o.middle ? 'central' : undefined,
      'letter-spacing': o.ls, opacity: o.opacity,
      transform: o.rotate !== undefined ? 'rotate(' + o.rotate + ' ' + n(x) + ' ' + n(y) + ')' : o.transform
    }) + '>' + esc(str) + '</text>';
  }

  /* ── defs / sheet chrome ───────────────────── */
  function defs() {
    return '<defs>'
      + '<pattern id="grid" width="28" height="28" patternUnits="userSpaceOnUse">'
      + '<path d="M 28 0 H 0 V 28" fill="none" stroke="' + C.grid + '" stroke-width="1"/></pattern>'
      + '<pattern id="hatch" width="13" height="13" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">'
      + '<rect width="13" height="13" fill="' + C.hatchBg + '"/>'
      + '<line x1="0" y1="0" x2="0" y2="13" stroke="' + C.hatchLine + '" stroke-width="1.7"/></pattern>'
      + '<pattern id="hatchFine" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">'
      + '<rect width="8" height="8" fill="#cbdde3"/>'
      + '<line x1="0" y1="0" x2="0" y2="8" stroke="#6a8a96" stroke-width="1.4"/></pattern>'
      + '<linearGradient id="brandGrad" x1="0" y1="0" x2="1" y2="1">'
      + '<stop offset="0" stop-color="#0a212b"/><stop offset="1" stop-color="#134654"/></linearGradient>'
      + '<linearGradient id="gearFill" x1="0" y1="0" x2="1" y2="1">'
      + '<stop offset="0" stop-color="#eff5f7"/><stop offset="1" stop-color="#cadde4"/></linearGradient>'
      + '<linearGradient id="gearFill2" x1="0" y1="0" x2="1" y2="1">'
      + '<stop offset="0" stop-color="#e7f0f3"/><stop offset="1" stop-color="#bdd4dc"/></linearGradient>'
      + '</defs>';
  }

  /* GB/T 14689-2008 A3 图幅（不留装订边） + GB/T 10609.1-2008 标题栏 */
  function frameSvg() {
    if (global.GBStandards) return global.GBStandards.frameSvg({ theme: C, grid: 'url(#grid)' });
    return '<rect width="' + W + '" height="' + H + '" fill="' + C.paper + '"/>';
  }

  function gearIcon(cx, cy, r, color) {
    let s = '';
    for (let i = 0; i < 10; i++) {
      s += rect(cx - 3.1, cy - r - 5.5, 6.2, 9, { fill: color, transform: 'rotate(' + (i * 36) + ' ' + n(cx) + ' ' + n(cy) + ')' });
    }
    s += circle(cx, cy, r, { stroke: color, sw: 4.4 });
    s += circle(cx, cy, r * 0.4, { fill: color });
    return s;
  }

  function titleBlock(d, o) {
    const p = d.params || {};
    const date = o.date || (d.meta && d.meta.date) || today();
    const standard = o.standard || ('GB/T 1356 · GB/T 10095.1 · ' + (p.precision || 7) + ' 级 · GB/T 3480');
    if (global.GBStandards) {
      return global.GBStandards.titleBlock({
        name: o.name, code: o.code, sheetNo: o.sheetNo, total: o.total, scale: o.scale,
        material: o.material, finish: o.finish || '喷砂 · 防锈漆', standard: standard,
        date: date, weight: o.weight, rev: o.rev || 'A', stage: o.stage || 'S',
        design: '数字孪生', check: 'MES 校核', craft: '参数化设计', stdCheck: 'GB/T 校核', approve: 'NEXUS',
        owner: o.owner || 'NEXUS GEARWORKS · 数字孪生设计中心'
      }, { theme: C });
    }
    return '';
  }

  function card(x, y, w, h, title, tag) {
    let s = rect(x, y, w, h, { fill: C.white, stroke: '#c7d8de', sw: 1.4, rx: 2 });
    s += rect(x + 1, y + 1, w - 2, 33, { fill: '#edf4f6' });
    s += rect(x, y, 5, 35, { fill: C.dim });
    s += text(x + 16, y + 18, title, { size: 16, weight: 700, fill: C.ink, middle: true });
    if (tag) s += text(x + w - 12, y + 18, tag, { size: 10.5, fill: C.ink3, anchor: 'end', middle: true, family: FONT.mono, ls: 0.6 });
    s += line(x, y + 34, x + w, y + 34, { color: '#c7d8de', w: 1.2 });
    s += rect(x, y, w, h, { stroke: '#c7d8de', sw: 1.4, rx: 2 });
    return s;
  }

  function tableBlock(o) {
    const { x, y, w, title, tag, cols, rows } = o;
    const rowH = o.rowH || 26;
    const headH = o.headH || 27;
    const titleH = o.titleH || 33;
    const fs = o.fs || 14.5;
    const headFs = o.headFs || 12.5;
    const titleFs = o.titleFs || 16;
    const totalH = titleH + headH + rows.length * rowH;
    let s = rect(x, y, w, totalH, { fill: C.white });
    s += rect(x, y, w, titleH, { fill: '#edf4f6' });
    s += rect(x, y, 5, titleH, { fill: C.dim });
    s += text(x + 16, y + titleH / 2 + 0.5, title, { size: titleFs, weight: 700, fill: C.ink, middle: true });
    if (tag) s += text(x + w - 12, y + titleH / 2 + 0.5, tag, { size: 10.5, fill: C.ink3, anchor: 'end', middle: true, family: FONT.mono, ls: 0.6 });
    const hy = y + titleH;
    s += rect(x, hy, w, headH, { fill: '#e1edf0' });
    let cx = x;
    cols.forEach((c) => {
      const align = c.align || 'left';
      const tx = align === 'center' ? cx + c.w / 2 : (align === 'end' ? cx + c.w - 10 : cx + 10);
      s += text(tx, hy + headH / 2 + 0.5, c.label, {
        size: headFs, fill: C.ink2, weight: 700, middle: true,
        anchor: align === 'center' ? 'middle' : (align === 'end' ? 'end' : 'start')
      });
      cx += c.w;
    });
    rows.forEach((r, ri) => {
      const ry = hy + headH + ri * rowH;
      if (o.zebra !== false && ri % 2 === 0) s += rect(x, ry, w, rowH, { fill: '#f8fbfc' });
      let cx2 = x;
      r.forEach((val, ci) => {
        const c = cols[ci];
        const align = c.align || 'left';
        const tx = align === 'center' ? cx2 + c.w / 2 : (align === 'end' ? cx2 + c.w - 10 : cx2 + 10);
        const isObj = val && typeof val === 'object';
        const str = isObj ? val.text : String(val);
        const color = isObj && val.color ? val.color : (ci === 0 ? C.ink : C.ink2);
        const weight = isObj && val.bold ? 700 : (ci === 0 ? 600 : 500);
        s += text(tx, ry + rowH / 2 + 0.5, str, {
          size: isObj && val.fs ? val.fs : fs, fill: color, weight,
          anchor: align === 'center' ? 'middle' : (align === 'end' ? 'end' : 'start'), middle: true, family: FONT.num
        });
        cx2 += c.w;
      });
      if (ri < rows.length - 1) s += line(x, ry + rowH, x + w, ry + rowH, { color: '#d7e3e7', w: 1 });
    });
    if (cols.length > 1) {
      let vx = x;
      for (let i = 0; i < cols.length - 1; i++) {
        vx += cols[i].w;
        s += line(vx, hy, vx, hy + headH + rows.length * rowH, { color: '#d7e3e7', w: 1 });
      }
    }
    s += line(x, hy, x + w, hy, { color: '#c7d8de', w: 1.2 });
    s += line(x, hy + headH, x + w, hy + headH, { color: '#c7d8de', w: 1.2 });
    s += rect(x, y, w, totalH, { stroke: '#c7d8de', sw: 1.4, rx: 2 });
    return { svg: s, h: totalH };
  }

  /* ── annotation primitives ─────────────────── */
  function arrow(x, y, angle, size, color) {
    const a1 = angle + Math.PI - 0.36;
    const a2 = angle + Math.PI + 0.36;
    return polygon([
      [x, y],
      [x + Math.cos(a1) * size, y + Math.sin(a1) * size],
      [x + Math.cos(a2) * size, y + Math.sin(a2) * size]
    ], { fill: color, stroke: 'none' });
  }

  function dimH(x1, x2, y, from1, from2, label, o = {}) {
    let a = Math.min(x1, x2), b = Math.max(x1, x2);
    if (x1 > x2) { const t = from1; from1 = from2; from2 = t; }
    const col = o.color || C.dim;
    const fs = o.fs || 18;
    const ext = o.ext === undefined ? 7 : o.ext;
    let s = '';
    s += line(a, from1, a, y > from1 ? y + ext : y - ext, { color: col, w: 1.25 });
    s += line(b, from2, b, y > from2 ? y + ext : y - ext, { color: col, w: 1.25 });
    s += line(a, y, b, y, { color: col, w: 1.35 });
    s += arrow(a, y, Math.PI, 11, col) + arrow(b, y, 0, 11, col);
    const mid = (a + b) / 2 + (o.dx || 0);
    const ly = o.below ? y + fs + 5 : y - 8;
    const tw = String(label).length * fs * 0.62 + 18;
    if (o.mask !== false) s += rect(mid - tw / 2, o.below ? y + 3 : ly - fs, tw, fs + 4, { fill: o.maskFill || C.paper });
    s += text(mid, ly, label, { size: fs, fill: o.textColor || col, anchor: 'middle', weight: o.weight || 600, family: FONT.num });
    return s;
  }

  function dimV(x, y1, y2, from1, from2, label, o = {}) {
    let a = Math.min(y1, y2), b = Math.max(y1, y2);
    if (y1 > y2) { const t = from1; from1 = from2; from2 = t; }
    const col = o.color || C.dim;
    const fs = o.fs || 18;
    const ext = o.ext === undefined ? 7 : o.ext;
    let s = '';
    s += line(from1, a, x > from1 ? x + ext : x - ext, a, { color: col, w: 1.25 });
    s += line(from2, b, x > from2 ? x + ext : x - ext, b, { color: col, w: 1.25 });
    s += line(x, a, x, b, { color: col, w: 1.35 });
    s += arrow(x, a, -Math.PI / 2, 11, col) + arrow(x, b, Math.PI / 2, 11, col);
    const mid = (a + b) / 2 + (o.dy || 0);
    const rightSide = o.side === 'right';
    const tx = rightSide ? x + fs + 6 : x - 9;
    s += text(tx, mid, label, {
      size: fs, fill: o.textColor || col, anchor: 'middle', weight: o.weight || 600,
      family: FONT.num, middle: true, rotate: rightSide ? 90 : -90
    });
    return s;
  }

  function balloon(num, bx, by, tx, ty, o = {}) {
    const dx = tx - bx, dy = ty - by;
    const len = Math.hypot(dx, dy) || 1;
    const sx = bx + dx / len * 16.5, sy = by + dy / len * 16.5;
    const r = o.r || 16;
    let s = line(sx, sy, tx, ty, { color: C.navy, w: 1.35 });
    s += circle(tx, ty, 3.3, { fill: C.navy });
    s += circle(bx, by, r, { fill: C.navy, stroke: C.paper, sw: 2 });
    s += text(bx, by + 0.6, String(num), { size: 15.5, fill: '#ffffff', anchor: 'middle', middle: true, weight: 700 });
    return s;
  }

  /* ── gear profile / shared geometry ────────── */
  function gearProfilePath(cx, cy, rp, ra, rf, teeth, k, phase) {
    const pitch = Math.PI * 2 / teeth;
    const marks = [[-0.5, rf], [-0.35, rf], [-0.25, rp], [-0.155, ra], [0.155, ra], [0.25, rp], [0.35, rf]];
    const pts = [];
    for (let i = 0; i < teeth; i++) {
      const a = i * pitch + (phase || 0);
      marks.forEach(([off, r]) => {
        pts.push(n(cx + Math.cos(a + off * pitch) * r * k) + ' ' + n(cy + Math.sin(a + off * pitch) * r * k));
      });
    }
    return 'M' + pts.join(' L') + ' Z';
  }

  const SCALES = [5, 2, 1, 2 / 3, 0.5, 0.4, 1 / 3, 0.25, 0.2, 1 / 6, 0.125, 0.1];

  function chooseScale(constraints) {
    for (let i = 0; i < SCALES.length; i++) {
      const r = SCALES[i];
      const k = 4 * r;
      if (constraints.every((c) => c.size * k <= c.max + 1e-6)) {
        const label = r >= 1
          ? (Math.round(r * 100) / 100) + ':1'
          : '1:' + (Math.round((1 / r) * 100) / 100);
        return { k, ratio: r, label };
      }
    }
    const k = Math.min.apply(null, constraints.map((c) => c.max / Math.max(c.size, 1e-6)));
    return { k, ratio: k / 4, label: '1 : ' + fx(4 / k, 1) };
  }

  /* expose partial API for later modules inside this IIFE */
  const core = {
    W, H, C, FONT, SHEETS, n, fx, esc, pad2, today, round6, attrs, line, rect, circle, pathEl, polyline, polygon, text,
    defs, frameSvg, gearIcon, titleBlock, card, tableBlock, arrow, dimH, dimV, balloon, gearProfilePath, chooseScale
  };

  /* ==== SHEET BUILDERS ==== */

    function buildAssembly(d, date) {
    const C = core.C, FONT = core.FONT, fx = core.fx, n = core.n;
    const p = d.params, m = d.metrics, h = m.housing, g1 = m.gear1, g2 = m.gear2;
    const line = core.line, rect = core.rect, circle = core.circle, text = core.text, pathEl = core.pathEl;
    const polyline = core.polyline, dimH = core.dimH, dimV = core.dimV, balloon = core.balloon;
    const card = core.card, tableBlock = core.tableBlock, titleBlock = core.titleBlock;
    const cr = (x, y, r) => circle(x, y, r, { fill: C.good }) + circle(x, y, r * 0.42, { fill: '#ffffff' });
    let s = '';

    /* ── 1. front view panel ─────────────────── */
    const vx = 48, vy = 44, vw = 972, vh = 694;
    const sc = core.chooseScale([{ size: h.baseW, max: 660 }, { size: h.totalH, max: 430 }]);
    const k = sc.k;
    s += rect(vx, vy, vw, vh, { fill: '#fbfdfd', stroke: '#c7d8de', sw: 1.4, rx: 2 });
    s += rect(vx + 1, vy + 1, vw - 2, 33, { fill: '#edf4f6' });
    s += rect(vx, vy, 5, 35, { fill: C.dim });
    s += text(vx + 16, vy + 18, '总装主视图 · 沿轴线方向（移除箱盖）', { size: 16, weight: 700, fill: C.ink, middle: true });
    s += text(vx + vw - 12, vy + 18, 'FRONT VIEW · SCALE ' + sc.label + ' · 1st ANGLE', { size: 10.5, fill: C.ink3, anchor: 'end', middle: true, family: FONT.mono, ls: 0.6 });
    s += line(vx, vy + 34, vx + vw, vy + 34, { color: '#c7d8de', w: 1.2 });

    const ox = 524;
    const cy = 408;
    const yB = cy + h.centerH * k;
    const topY = yB - h.totalH * k;
    const bodyB = yB - h.footH * k;
    const bodyL = ox - h.bodyW / 2 * k, bodyR = ox + h.bodyW / 2 * k;
    const baseL = ox - h.baseW / 2 * k, baseR = ox + h.baseW / 2 * k;
    const cavL = ox - h.cavityW / 2 * k, cavR = ox + h.cavityW / 2 * k;
    const cavT = cy - h.cavityH / 2 * k, cavB = cy + h.cavityH / 2 * k;
    const off = (g2.da - g1.da) / 4;
    const c0 = ox - off * k, c1 = c0 - m.a / 2 * k, c2 = c0 + m.a / 2 * k;

    /* cavity + base + walls */
    s += rect(cavL, cavT, cavR - cavL, cavB - cavT, { fill: '#f6fafb' });
    s += rect(baseL, bodyB, baseR - baseL, yB - bodyB, { fill: 'url(#hatch)', stroke: C.line, sw: 2.4 });
    s += line(baseL - 10, yB, baseR + 10, yB, { color: C.ink, w: 3 });
    const outer = 'M' + n(bodyL) + ' ' + n(topY) + ' H' + n(bodyR) + ' V' + n(bodyB) + ' H' + n(bodyL) + ' Z';
    const inner = 'M' + n(cavL) + ' ' + n(cavT) + ' H' + n(cavR) + ' V' + n(cavB) + ' H' + n(cavL) + ' Z';
    s += pathEl(outer + ' ' + inner, { fill: 'url(#hatch)', fillRule: 'evenodd', stroke: C.line, sw: 2.4 });
    s += line(bodyL, topY + 1.2, bodyR, topY + 1.2, { color: C.line, w: 1.2, opacity: 0.35 });

    /* gears */
    const keyway = (x, g, boreR) => {
      const kb = g.key.b * k, kt = g.key.t1 * k;
      const half = Math.min(kb / 2, boreR * 0.92);
      const yJoin = cy - Math.sqrt(Math.max(0, boreR * boreR - half * half));
      const yTop = cy - boreR - kt;
      let o = rect(x - half, yTop, half * 2, yJoin - yTop + 1, { fill: C.white });
      o += polyline([[x - half, yJoin], [x - half, yTop], [x + half, yTop], [x + half, yJoin]], { color: C.line, w: 1.6, join: 'miter' });
      return o;
    };
    const drawGear = (x, g, fill, phase) => {
      const rp = g.d / 2 * k, ra = g.da / 2 * k, boreR = g.bore / 2 * k;
      let o = '';
      o += pathEl(core.gearProfilePath(x, cy, g.d / 2, g.da / 2, g.df / 2, g.z, k, phase), { fill: fill, stroke: C.line, sw: 2.1, join: 'round' });
      o += circle(x, cy, rp, { stroke: C.center, sw: 1.25, dash: '10 4 2 4' });
      o += circle(x, cy, g.db / 2 * k, { stroke: C.ink3, sw: 1, dash: '2 4' });
      o += circle(x, cy, g.bearingOD / 2 * k, { stroke: C.ink2, sw: 1.3, dash: '7 5' });
      o += circle(x, cy, g.hubD / 2 * k, { fill: '#dbe8ed', stroke: C.line, sw: 1.8 });
      o += circle(x, cy, boreR, { fill: C.white, stroke: C.line, sw: 1.8 });
      o += keyway(x, g, boreR);
      o += line(x - boreR * 0.55, cy, x + boreR * 0.55, cy, { color: C.center, w: 1.1 });
      o += line(x, cy - boreR * 0.55, x, cy + boreR * 0.55, { color: C.center, w: 1.1 });
      return o;
    };
    // driven gear behind, pinion in front
    s += drawGear(c2, g2, 'url(#gearFill2)', Math.PI / g2.z);
    s += drawGear(c1, g1, 'url(#gearFill)', 0);
    // meshing pitch point
    const ppX = c0, ppY = cy;
    s += circle(ppX, ppY, 2.6, { fill: C.center });

    /* centre lines */
    s += line(cavL - 26, cy, baseR + 16, cy, { color: C.center, w: 1.2, dash: '18 5 4 5' });
    [[c1, g1.da / 2 * k], [c2, g2.da / 2 * k]].forEach(([x, ra]) => {
      s += line(x, cy - ra - 15, x, cy + ra + 15, { color: C.center, w: 1.2, dash: '18 5 4 5' });
    });

    /* cover bolts + mounting holes */
    const fb = Math.max(2.4, h.boltD / 2 * k);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sy]) => {
      const bx = ox + sx * (h.cavityW / 2 + h.wall / 2) * k;
      const by = cy + sy * (h.cavityH / 2 + h.wall / 2) * k;
      s += circle(bx, by, fb, { fill: C.paper, stroke: C.line, sw: 1.5 });
      s += line(bx - fb - 4, by, bx + fb + 4, by, { color: C.center, w: 0.9 });
      s += line(bx, by - fb - 4, bx, by + fb + 4, { color: C.center, w: 0.9 });
    });
    const mhR = h.mountHoleD / 2 * k, mhY = yB - h.footH * k / 2;
    [-1, 1].forEach((sx) => {
      const mx = ox + sx * h.mountX * k;
      s += circle(mx, mhY, mhR, { fill: C.paper, stroke: C.line, sw: 1.7 });
      s += line(mx - mhR - 6, mhY, mx + mhR + 6, mhY, { color: C.center, w: 0.9, dash: '10 4 3 4' });
    });
    // mounting note (left foot)
    s += polyline([[ox - h.mountX * k - mhR * 0.7, mhY - mhR * 0.7], [baseL - 8, mhY - 14]], { color: C.ink2, w: 1.2 });
    s += text(baseL - 12, mhY - 14, '4×φ' + h.mountHoleD + ' 安装孔', { size: 13, fill: C.ink2, anchor: 'end', weight: 600, middle: true });

    /* dimensions */
    const fsD = 15;
    const spanA = m.a * k;
    s += dimH(c1, c2, yB + 30, yB, yB, 'a = ' + fx(m.a, 2) + ' ±0.02', { fs: spanA < 170 ? 13.5 : fsD });
    s += dimH(bodyL, bodyR, yB + 58, bodyB, bodyB, 'L = ' + fx(h.bodyW, 0) + ' ±0.1', { fs: fsD });
    s += dimH(baseL, baseR, yB + 86, yB, yB, fx(h.baseW, 0) + ' ±0.2', { fs: fsD });
    s += dimV(baseL - 52, topY, yB, bodyL, baseL, 'H = ' + fx(h.totalH, 0), { fs: fsD });
    s += dimV(baseL - 18, cy, yB, bodyL, baseL, fx(h.centerH, 2), { fs: fsD - 1 });

    /* balloons */
    const br = Math.min(vx + vw - 32, baseR + 92);
    const ra1p = g1.da / 2 * k, ra2p = g2.da / 2 * k;
    const b2x = c1 - 44, b6x = Math.max(vx + 40, c1 - 98), b4x = c1 + 54;
    s += balloon(6, b6x, 118, c1 - 0.87 * g1.bearingOD / 2 * k, cy + 0.5 * g1.bearingOD / 2 * k);
    s += balloon(2, b2x, 118, c1 - 0.66 * ra1p, cy - 0.75 * ra1p);
    s += balloon(4, b4x, 144, c1 - 8, cy - g1.bore / 2 * k * 0.45);
    s += balloon(1, br, Math.max(104, topY - 88), bodyR - 14, topY + h.wall * k * 0.42);
    s += balloon(3, br, cy - 110, c2 + 0.83 * ra2p, cy - 0.44 * ra2p);
    s += balloon(5, br, cy + 16, c2 + 0.8 * g2.bore / 2 * k, cy + 0.45 * g2.bore / 2 * k);
    s += balloon(7, br, cy + 92, c2 + 1.5, cy - g2.bore / 2 * k - 2);

    /* ── 2. right column: schematic ──────────── */
    const rx = 1036, rw = 592;
    s += card(rx, 44, rw, 186, '传动简图 · TRANSMISSION SCHEMATIC', 'η = 0.97 · 单级直齿');
    const sy = 132, midx = rx + rw / 2;
    const k2 = Math.min(38 / (g2.d / 2), 36 / (g1.d / 2));
    const sr1 = g1.d / 2 * k2, sr2 = g2.d / 2 * k2, sA = m.a * k2;
    const sc1 = midx - sA / 2, sc2 = midx + sA / 2;
    s += rect(rx + 20, sy - 19, 34, 38, { fill: C.accentSoft, stroke: C.dim, sw: 1.6, rx: 3 });
    s += text(rx + 37, sy + 0.5, 'M', { size: 19, weight: 700, fill: C.dimDark, anchor: 'middle', middle: true });
    s += text(rx + 37, sy - 28, '3~', { size: 11, fill: C.ink3, anchor: 'middle', weight: 600 });
    s += line(rx + 54, sy, sc1 - sr1, sy, { color: C.line, w: 2.4 });
    s += line(sc1 + sr1, sy, sc2 - sr2, sy, { color: C.line, w: 2.4 });
    s += line(sc2 + sr2, sy, rx + rw - 28, sy, { color: C.line, w: 2.4 });
    s += circle(sc1, sy, sr1, { fill: 'url(#gearFill)', stroke: C.line, sw: 2 });
    s += circle(sc2, sy, sr2, { fill: 'url(#gearFill2)', stroke: C.line, sw: 2 });
    s += circle(sc1, sy, Math.max(3, sr1 * 0.32), { fill: C.white, stroke: C.line, sw: 1.5 });
    s += circle(sc2, sy, Math.max(3, sr2 * 0.26), { fill: C.white, stroke: C.line, sw: 1.5 });
    [sc1, sc2].forEach((x, i) => {
      const r = i === 0 ? sr1 : sr2;
      s += line(x - r - 7, sy, x + r + 7, sy, { color: C.center, w: 1.1, dash: '12 4 3 4' });
      s += line(x, sy - r - 7, x, sy + r + 7, { color: C.center, w: 1.1, dash: '12 4 3 4' });
    });
    s += circle(sc2 - sr2, sy, 2.4, { fill: C.center });
    s += text(sc1, sy - sr1 - 11, '主动 z1', { size: 11.5, fill: C.ink2, anchor: 'middle', weight: 600 });
    s += text(sc2, sy - sr2 - 11, '从动 z2', { size: 11.5, fill: C.ink2, anchor: 'middle', weight: 600 });
    s += dimH(sc1, sc2, 192, sy, sy, 'a = ' + fx(m.a, 2) + ' mm', { fs: 13.5, maskFill: '#ffffff', ext: 5, dx: (midx - (sc1 + sc2) / 2) });
    s += polygon([[rx + rw - 34, sy - 5.5], [rx + rw - 22, sy], [rx + rw - 34, sy + 5.5]], { fill: C.dim });
    s += text(rx + 18, 215, '输入 I · n1 ' + Math.round(m.n1) + ' r/min', { size: 11.6, fill: C.ink2, weight: 600 });
    s += text(midx, 215, 'z1 ' + p.z1 + ' / z2 ' + p.z2 + ' · m' + p.module, { size: 11.6, fill: C.ink3, anchor: 'middle' });
    s += text(rx + rw - 18, 215, '输出 II · T2 ' + fx(m.T2, 1) + ' N·m', { size: 11.6, fill: C.ink2, weight: 600, anchor: 'end' });

    /* ── 3. right column: rating table ───────── */
    const rt = tableBlock({
      x: rx, y: 238, w: rw, title: '主要技术参数 · RATING', tag: 'P ' + fx(p.power, 1) + ' kW',
      cols: [{ label: '项目', w: 196 }, { label: '符号', w: 80, align: 'center' }, { label: '数值', w: 188, align: 'end' }, { label: '单位', w: 128, align: 'center' }],
      rows: [
        ['输入功率', 'P', fx(m.P, 1), 'kW'],
        ['输入转速', 'n1', String(Math.round(m.n1)), 'r/min'],
        ['传动比', 'i', fx(m.ratio, 2), '—'],
        ['输出转速', 'n2', fx(m.n2, 1), 'r/min'],
        ['输入转矩', 'T1', fx(m.T1, 1), 'N·m'],
        ['输出转矩', 'T2', fx(m.T2, 1), 'N·m'],
        ['圆周力', 'Ft', fx(m.Ft, 0), 'N'],
        ['径向力', 'Fr', fx(m.Fr, 0), 'N'],
        ['节线速度', 'v', fx(m.velocity, 2), 'm/s'],
        ['传动效率', 'η', '0.97', '—']
      ],
      rowH: 21, headH: 24, titleH: 30, titleFs: 14.5, fs: 13.4, headFs: 11.6
    });
    s += rt.svg;

    /* ── 4. right column: gear geometry ──────── */
    const rg = tableBlock({
      x: rx, y: 510, w: rw, title: '齿轮副几何参数 · GEOMETRY', tag: 'GB/T 1356 · α=' + fx(p.alpha, 1) + '°',
      cols: [{ label: '项目 / 单位', w: 196 }, { label: '符号', w: 80, align: 'center' }, { label: '主动轮 z1=' + p.z1, w: 166, align: 'end' }, { label: '从动轮 z2=' + p.z2, w: 150, align: 'end' }],
      rows: [
        ['齿数', 'z', String(p.z1), String(p.z2)],
        ['模数 / mm', 'm', fx(p.module, 2), fx(p.module, 2)],
        ['压力角 / °', 'α', fx(p.alpha, 1), fx(p.alpha, 1)],
        ['分度圆直径 / mm', 'd', fx(g1.d, 2), fx(g2.d, 2)],
        ['齿顶圆直径 / mm', 'da', fx(g1.da, 2), fx(g2.da, 2)],
        ['齿根圆直径 / mm', 'df', fx(g1.df, 2), fx(g2.df, 2)],
        ['齿宽 / mm', 'b', fx(p.width, 1), fx(p.width, 1)],
        ['齿距 / mm', 'p', fx(Math.PI * p.module, 3), fx(Math.PI * p.module, 3)],
        ['中心距 / mm', 'a', { text: fx(m.a, 2), bold: true, color: C.dimDark }, '±0.02'],
        ['侧隙 / mm', 'jn', fx(m.backlash, 2), fx(m.backlash, 2)]
      ],
      rowH: 20, headH: 24, titleH: 30, titleFs: 14.5, fs: 13.2, headFs: 11.4
    });
    s += rg.svg;

    /* ── 5. right column: checks ─────────────── */
    const cy0 = 772, chh = 132;
    const passN = m.checks.filter((c) => c.pass).length;
    s += card(rx, cy0, rw, chh, '设计校核 · DESIGN CHECKS', passN + ' / ' + m.checks.length + ' PASS');
    m.checks.forEach((c, i) => {
      const ry = cy0 + 49 + i * 15.8;
      const col = c.pass ? C.good : C.warn;
      s += circle(rx + 24, ry, 4.4, { fill: col });
      s += text(rx + 36, ry + 0.5, c.label, { size: 12.2, fill: C.ink, weight: 700, middle: true });
      s += text(rx + 146, ry + 0.5, c.value + '  ' + c.desc, { size: 11.4, fill: C.ink2, middle: true });
      s += rect(rx + rw - 70, ry - 8.2, 54, 16.4, { fill: c.pass ? C.goodSoft : C.warnSoft, rx: 8.2 });
      s += text(rx + rw - 43, ry + 0.5, c.pass ? c.ok : c.fail, { size: 10.8, fill: col, weight: 700, anchor: 'middle', middle: true });
    });

    /* ── 6. bill of materials ────────────────── */
    const mat = p.material;
    const rbac = fx(m.backlash, 2);
    const bom = tableBlock({
      x: 48, y: 748, w: 860, title: '明细栏 · BILL OF MATERIALS', tag: 'GBX-2407-ZZ-01 · GB/T',
      cols: [{ label: '序号', w: 46, align: 'center' }, { label: '代号 / 标准', w: 142 }, { label: '名称', w: 128 }, { label: '数量', w: 48, align: 'center' }, { label: '材料', w: 112 }, { label: '规格 / 备注', w: 384 }],
      rows: [
        ['1', 'GBX-2407-01', '箱体', '1', 'HT250', '剖分式 · 壁厚 ' + h.wall + ' mm · 中心高 ' + fx(h.centerH, 1) + ' mm · GB/T 9439'],
        ['2', 'GBX-2407-02', { text: '主动齿轮', bold: true }, '1', mat, 'z1=' + p.z1 + ' · m' + p.module + ' · b=' + p.width + ' · 孔径 φ' + g1.bore + ' H7'],
        ['3', 'GBX-2407-03', { text: '从动齿轮', bold: true }, '1', mat, 'z2=' + p.z2 + ' · m' + p.module + ' · b=' + p.width + ' · 孔径 φ' + g2.bore + ' H7'],
        ['4', 'GBX-2407-04', '主动轴', '1', '45 钢', 'φ' + g1.bore + ' · 键槽 ' + g1.key.b + '×' + g1.key.h + ' · 调质 · GB/T 699'],
        ['5', 'GBX-2407-05', '从动轴', '1', '45 钢', 'φ' + g2.bore + ' · 键槽 ' + g2.key.b + '×' + g2.key.h + ' · 调质 · GB/T 699'],
        ['6', 'GB/T 276', '深沟球轴承', '4', 'GCr15', g1.bearing + ' ×2（主动轴） / ' + g2.bearing + ' ×2（从动轴）'],
        ['7', 'GB/T 1096', '平键', '2', '45 钢', g1.key.b + '×' + g1.key.h + '×' + g1.key.L + ' / ' + g2.key.b + '×' + g2.key.h + '×' + g2.key.L]
      ],
      rowH: 22, headH: 24, titleH: 30, titleFs: 14.5, fs: 12.6, headFs: 11.4
    });
    s += bom.svg;

    /* ── 7. technical requirements + legend ──── */
    s += card(48, 980, 646, 154, '技术要求 · TECHNICAL REQUIREMENTS', 'GB/T 10095.1 · GB/T 3480');
    const reqs = [
      '1. 箱体材料 HT250（GB/T 9439），人工时效后加工；剖分面涂厌氧密封胶，装配后不得渗漏。',
      '2. 齿轮按 GB/T 10095.1 加工，精度 ' + p.precision + ' 级；齿部' + m.materialInfo.heat + ' ' + m.materialInfo.hardness + '（GB/T 3077）。',
      '3. 齿轮副侧隙 jn = ' + rbac + ' mm；齿面接触斑点沿齿高 ≥ 45%，沿齿长 ≥ 50%。',
      '4. 装配前零件清洗干净，轴承热装；装配后手动盘车应灵活、无卡滞及异响。',
      '5. 空载试运转 30 min，轴承温升 ≤ 35 K，噪声 ≤ 68 dB(A)，无渗漏。',
      '6. 未注倒角 C1.5，未注圆角 R3；非加工外表面涂防锈底漆，加工面涂防锈油。'
    ];
    reqs.forEach((t, i) => {
      s += text(60, 1029 + i * 18.2, t, { size: 12.1, fill: C.ink2, middle: true });
    });

    s += card(700, 980, 208, 154, '图例 · LEGEND', 'SYMBOLS');
    const legend = [
      [C.line, 1.8, '', '粗实线 · 可见轮廓'],
      [C.center, 1.2, '12 4 3 4', '点划线 · 中心线 / 节圆'],
      [C.ink2, 1.3, '7 5', '虚线 · 轴承 / 不可见轮廓'],
      [C.ink3, 1.2, '2 4', '细虚线 · 基圆'],
      [C.dim, 1.4, '', '尺寸线 · 标注']
    ];
    legend.forEach((l, i) => {
      const ly = 1028 + i * 16.8;
      s += line(711, ly, 739, ly, { color: l[0], w: l[1], dash: l[2] || undefined });
      s += text(746, ly + 0.5, l[3], { size: 10.7, fill: C.ink2, middle: true });
    });
    s += line(710, 1104, 898, 1104, { color: '#d7e3e7', w: 1 });
    s += text(712, 1116, '未注尺寸公差按 GB/T 1804-m', { size: 10.2, fill: C.ink3 });
    s += text(712, 1130, '未注形位公差按 GB/T 1184-K', { size: 10.2, fill: C.ink3 });

    s += titleBlock(d, {
      name: '齿轮箱总装图', code: 'GBX-2407-ZZ-01', sheetNo: 1, total: 4,
      scale: sc.label, material: 'HT250 / ' + mat, finish: '喷砂 · 防锈底漆', date: date,
      standard: 'GB/T 1356 · GB/T 1357 · GB/T 10095.1 · GB/T 3480', weight: fx(m.weight, 2)
    });
    return s;
  }

    function buildGearPart(d, index, date) {
    const C = core.C, FONT = core.FONT, fx = core.fx, n = core.n;
    const p = d.params, m = d.metrics;
    const g = index === 0 ? m.gear1 : m.gear2;
    const isPinion = index === 0;
    const nm = isPinion ? '主动齿轮' : '从动齿轮';
    const code = isPinion ? 'GBX-2407-02' : 'GBX-2407-03';
    const sheetNo = isPinion ? 2 : 3;
    const line = core.line, rect = core.rect, circle = core.circle, text = core.text, pathEl = core.pathEl;
    const polyline = core.polyline, polygon = core.polygon, dimH = core.dimH, dimV = core.dimV;
    const card = core.card, tableBlock = core.tableBlock, titleBlock = core.titleBlock;
    let s = '';

    /* ── main drawing panel ──────────────────── */
    const px = 48, py = 44, pw = 940, ph = 828;
    const sc = core.chooseScale([{ size: g.da, max: 430 }, { size: g.hubLen, max: 200 }]);
    const k = sc.k;
    s += rect(px, py, pw, ph, { fill: '#fbfdfd', stroke: '#c7d8de', sw: 1.4, rx: 2 });
    s += rect(px + 1, py + 1, pw - 2, 33, { fill: '#edf4f6' });
    s += rect(px, py, 5, 35, { fill: C.dim });
    s += text(px + 16, py + 18, nm + '零件图 · 主视图与 A—A 剖视图', { size: 16, weight: 700, fill: C.ink, middle: true });
    s += text(px + pw - 12, py + 18, 'SCALE ' + sc.label + ' · 1st ANGLE · ' + p.material, { size: 10.5, fill: C.ink3, anchor: 'end', middle: true, family: FONT.mono, ls: 0.6 });
    s += line(px, py + 34, px + pw, py + 34, { color: '#c7d8de', w: 1.2 });

    const cxf = 276, cxs = 706, cy = 440;
    const rp = g.d / 2 * k, ra = g.da / 2 * k, rf = g.df / 2 * k, rb = g.db / 2 * k;
    const hubR = g.hubD / 2 * k, boreR = g.bore / 2 * k;
    const kb = g.key.b * k, kt = g.key.t1 * k;
    const bw = p.width * k, hw = g.hubLen * k;

    /* ── front view ──────────────────────────── */
    s += pathEl(core.gearProfilePath(cxf, cy, g.d / 2, g.da / 2, g.df / 2, g.z, k, isPinion ? 0 : Math.PI / g.z), { fill: 'url(#gearFill)', stroke: C.line, sw: 2.4, join: 'round' });
    s += circle(cxf, cy, rp, { stroke: C.center, sw: 1.5, dash: '16 5 3 5' });
    s += circle(cxf, cy, rb, { stroke: C.ink3, sw: 1.1, dash: '3 5' });
    s += circle(cxf, cy, hubR, { fill: '#dbe8ed', stroke: C.line, sw: 2.2 });
    s += circle(cxf, cy, boreR, { fill: C.white, stroke: C.line, sw: 2.2 });
    // keyway on bore top
    const half = Math.min(kb / 2, boreR * 0.9);
    const yJoin = cy - Math.sqrt(Math.max(0, boreR * boreR - half * half));
    const kTop = cy - boreR - kt;
    s += rect(cxf - half, kTop, half * 2, yJoin - kTop + 1, { fill: C.white });
    s += polyline([[cxf - half, yJoin], [cxf - half, kTop], [cxf + half, kTop], [cxf + half, yJoin]], { color: C.line, w: 2, join: 'miter' });
    // centre lines
    s += line(cxf - ra - 22, cy, cxf + ra + 22, cy, { color: C.center, w: 1.25, dash: '20 5 4 5' });
    s += line(cxf, cy - ra - 22, cxf, cy + ra + 22, { color: C.center, w: 1.25, dash: '20 5 4 5' });
    // bore callout inside bore
    if (boreR >= 62) {
      s += text(cxf, cy + boreR * 0.24, 'φ' + g.bore + ' H7', { size: 21, fill: C.dimDark, weight: 700, anchor: 'middle', middle: true });
      s += text(cxf, cy + boreR * 0.58, '键槽 ' + g.key.b + '×' + g.key.t1, { size: 14, fill: C.ink2, weight: 600, anchor: 'middle', middle: true });
    } else {
      s += text(cxf, cy + boreR * 0.35, 'φ' + g.bore, { size: Math.max(12, Math.min(20, boreR * 0.5)), fill: C.dimDark, weight: 700, anchor: 'middle', middle: true });
    }
    // cutting plane A-A
    const cpT = cy - ra - 24, cpB = cy + ra + 22;
    s += line(cxf, cpT - 14, cxf, cpT + 4, { color: C.ink, w: 4.5 });
    s += line(cxf, cpT, cxf - 24, cpT, { color: C.ink, w: 1.8 });
    s += polygon([[cxf - 30, cpT], [cxf - 18, cpT - 5], [cxf - 18, cpT + 5]], { fill: C.ink });
    s += text(cxf - 48, cpT, 'A', { size: 20, weight: 700, fill: C.ink, anchor: 'end', middle: true });
    s += line(cxf, cpB - 4, cxf, cpB + 14, { color: C.ink, w: 4.5 });
    s += line(cxf, cpB, cxf - 24, cpB, { color: C.ink, w: 1.8 });
    s += polygon([[cxf - 30, cpB], [cxf - 18, cpB - 5], [cxf - 18, cpB + 5]], { fill: C.ink });
    s += text(cxf - 48, cpB, 'A', { size: 20, weight: 700, fill: C.ink, anchor: 'end', middle: true });
    // addendum circle diameter
    s += dimH(cxf - ra, cxf + ra, cy + ra + 44, cy, cy, 'φ' + fx(g.da, 2) + ' h8', { fs: 19 });

    /* ── section A—A ─────────────────────────── */
    const P = (dx, dy) => [cxs + dx * k, cy + dy * k];
    const topPts = [
      P(-p.width / 2, -g.da / 2), P(p.width / 2, -g.da / 2), P(p.width / 2, -g.hubD / 2),
      P(g.hubLen / 2, -g.hubD / 2), P(g.hubLen / 2, -g.bore / 2),
      P(g.key.b / 2, -g.bore / 2), P(g.key.b / 2, -g.bore / 2 - g.key.t1), P(-g.key.b / 2, -g.bore / 2 - g.key.t1), P(-g.key.b / 2, -g.bore / 2),
      P(-g.hubLen / 2, -g.bore / 2), P(-g.hubLen / 2, -g.hubD / 2), P(-p.width / 2, -g.hubD / 2)
    ];
    const botPts = topPts.map(([x, y]) => [x, 2 * cy - y]);
    // carve rounded rim/web separation lines
    s += polygon(topPts, { fill: 'url(#hatch)', stroke: C.line, sw: 2.3, join: 'miter' });
    s += polygon(botPts, { fill: 'url(#hatch)', stroke: C.line, sw: 2.3, join: 'miter' });
    // web-to-rim boundary hints
    [-1, 1].forEach((sx) => {
      s += line(cxs + sx * bw / 2, cy - ra, cxs + sx * bw / 2, cy - hubR, { color: C.hatchLine, w: 1.1, dash: '4 4' });
      s += line(cxs + sx * bw / 2, cy + hubR, cxs + sx * bw / 2, cy + ra, { color: C.hatchLine, w: 1.1, dash: '4 4' });
    });
    // axis + symmetry lines
    s += line(cxs - hw / 2 - 26, cy, cxs + hw / 2 + 26, cy, { color: C.center, w: 1.25, dash: '20 5 4 5' });
    s += line(cxs, cy - ra - 14, cxs, cy + ra + 14, { color: C.center, w: 1.15, dash: '20 5 4 5' });
    // section label
    s += text(cxs, cy + ra + 82, 'A—A', { size: 21, weight: 700, fill: C.ink, anchor: 'middle', middle: true });
    s += line(cxs - 26, cy + ra + 95, cxs + 26, cy + ra + 95, { color: C.ink, w: 1.8 });
    // dimensions on section
    const dimX = cxs + ra + 30;
    s += dimV(dimX, cy - ra, cy + ra, cxs + bw / 2, cxs + bw / 2, 'φ' + fx(g.da, 2) + ' h8', { side: 'right', fs: 18 });
    s += dimH(cxs - hw / 2, cxs + hw / 2, cy - ra - 32, cy - hubR, cy - hubR, 'L = ' + g.hubLen, { fs: 16 });
    s += dimH(cxs - bw / 2, cxs + bw / 2, cy + ra + 44, cy + ra, cy + ra, 'b = ' + fx(p.width, 1), { fs: 17 });
    // hub callout (shelf above the rim)
    const hx0 = cxs + ra + 64, hy = cy - ra - 66;
    s += polyline([[cxs + hw / 2 - 2, cy - hubR + 3], [hx0, hy], [cxs - ra + 120, hy]], { color: C.dim, w: 1.35 });
    s += circle(cxs + hw / 2 - 2, cy - hubR + 3, 3.1, { fill: C.dim });
    s += text(hx0 - 8, hy - 9, '轮毂 φ' + g.hubD + ' · 孔 φ' + g.bore + ' H7', { size: 13.6, fill: C.dimDark, weight: 600, anchor: 'end' });
    // bore dimension inside bore (when large enough)
    const boreLabel = 'φ' + g.bore + ' H7';
    if (boreR >= 30) {
      const bx = cxs - Math.min(38, boreR * 0.5);
      const fsB = Math.min(17, Math.max(11, boreR * 0.46));
      const lab = boreLabel.length * fsB * 0.6 <= boreR * 1.8 ? boreLabel : 'φ' + g.bore;
      s += dimV(bx, cy - boreR, cy + boreR, bx + 8, bx + 8, lab, { side: 'right', fs: fsB });
    }

    /* ── circle legend + notes (inside panel) ── */
    s += text(68, 742, '圆标注 · CIRCLES', { size: 11.5, fill: C.ink3, weight: 700, ls: 1 });
    const cir = [
      [C.center, 1.5, '16 5 3 5', '节圆 d = ' + fx(g.d, 3) + '（点划线）'],
      [C.ink3, 1.1, '3 5', '基圆 db = ' + fx(g.db, 3) + '（细虚线）'],
      [C.line, 1.8, '', '齿根圆 df = ' + fx(g.df, 3) + '（齿廓根部）']
    ];
    cir.forEach((c, i) => {
      const ly = 770 + i * 27;
      s += line(68, ly, 112, ly, { color: c[0], w: c[1], dash: c[2] || undefined });
      s += text(122, ly + 0.5, c[3], { size: 13.5, fill: C.ink2, middle: true });
    });
    s += line(520, 742, 520, 840, { color: '#d7e3e7', w: 1.2 });
    const notes = [
      '孔径 φ' + g.bore + ' H7 · 轮毂 φ' + g.hubD + ' × ' + g.hubLen + ' · 轮毂倒角 C1',
      '键槽 ' + g.key.b + '×' + g.key.h + ' JS9 · 槽深 t₁ = ' + fx(g.key.t1, 1) + ' · 键长 ' + g.key.L + '（GB/T 1095）',
      '齿宽 b = ' + fx(p.width, 1) + ' · 齿顶倒角 C1 · 未注圆角 R1 · 齿面 Ra 0.8'
    ];
    notes.forEach((t, i) => {
      s += text(556, 770 + i * 27 + 0.5, t, { size: 13.5, fill: C.ink2, middle: true });
    });

    /* ── inspection strip ────────────────────── */
    s += card(48, 884, 860, 104, '检验参数 · INSPECTION DATA', 'GB/T 10095.1 · 齿厚检验');
    const tiles = [
      ['跨齿数', 'k', String(g.k), ''],
      ['公法线长度', 'W' + g.k, fx(g.W, 3), 'mm'],
      ['分度圆弦齿厚', 's̄', fx(g.chordS, 3), 'mm'],
      ['分度圆弦齿高', 'h̄a', fx(g.chordH, 3), 'mm']
    ];
    tiles.forEach((t, i) => {
      const tx = 64 + i * 212;
      if (i > 0) s += line(tx - 12, 930, tx - 12, 980, { color: '#d7e3e7', w: 1.2 });
      s += text(tx, 941, t[0] + '  ' + t[1], { size: 12, fill: C.ink3, weight: 600, middle: true });
      s += text(tx, 966, t[2], { size: 23.5, fill: C.dimDark, weight: 700, middle: true });
      if (t[3]) s += text(tx + t[2].length * 12.9 + 6, 968, t[3], { size: 12.5, fill: C.ink3, weight: 600, middle: true });
    });

    /* ── right column ────────────────────────── */
    const rx = 1004, rw = 624;
    const steps = ['下料', '锻造', '正火', '粗车', '滚齿', '渗碳淬火', '磨齿', '检验'];
    const rows = [
      ['齿数', 'z', String(g.z), '—'],
      ['模数', 'm', fx(p.module, 2), 'mm'],
      ['压力角', 'α', fx(p.alpha, 1), '°'],
      ['齿顶高系数', 'ha*', '1.00', '—'],
      ['顶隙系数', 'c*', '0.25', '—'],
      ['分度圆直径', 'd', fx(g.d, 3), 'mm'],
      ['齿顶圆直径', 'da', { text: fx(g.da, 3), bold: true }, 'mm'],
      ['齿根圆直径', 'df', fx(g.df, 3), 'mm'],
      ['基圆直径', 'db', fx(g.db, 3), 'mm'],
      ['齿距', 'p', fx(Math.PI * p.module, 3), 'mm'],
      ['分度圆齿厚', 's', fx(Math.PI * p.module / 2, 3), 'mm'],
      ['齿宽', 'b', fx(p.width, 1), 'mm'],
      ['轮毂直径', 'dh', String(g.hubD), 'mm'],
      ['轮毂长度', 'L', String(g.hubLen), 'mm'],
      ['孔径', 'd0', { text: 'φ' + g.bore + ' H7', bold: true, color: C.dimDark }, 'mm'],
      ['键槽（宽×深）', 'b×t₁', g.key.b + ' × ' + fx(g.key.t1, 1), 'mm']
    ];
    s += tableBlock({
      x: rx, y: 44, w: rw, title: nm + '参数 · GEAR DATA', tag: code,
      cols: [{ label: '项目', w: 230 }, { label: '符号', w: 84, align: 'center' }, { label: '数值', w: 182, align: 'end' }, { label: '单位', w: 128, align: 'center' }],
      rows: rows, rowH: 21, headH: 24, titleH: 30, titleFs: 14.5, fs: 13.2, headFs: 11.4
    }).svg;

    s += card(rx, 442, rw, 146, '齿轮技术要求 · NOTES', p.material + ' · GB/T 3077');
    const gnotes = [
      '1. 材料 ' + p.material + '（GB/T 3077），锻件正火后粗加工，齿部' + m.materialInfo.heat + ' ' + m.materialInfo.hardness + '。',
      m.materialInfo.heat === '渗碳淬火'
        ? '2. 有效硬化层深 0.8–1.2 mm，芯部硬度 30–42 HRC，不允许有裂纹。'
        : '2. 调质组织均匀，硬度 ' + m.materialInfo.hardness + '，不允许有裂纹与夹杂。',
      '3. 齿面磨削 Ra ≤ 0.8 μm，齿顶倒圆 R0.4，去除毛刺与锐边。',
      '4. 齿轮精度 GB/T 10095.1 第 ' + p.precision + ' 级，齿圈径向跳动 Fr ≤ ' + fx(g.qc.Fr, 3) + ' mm。',
      '5. 未注尺寸公差按 GB/T 1804-m，未注倒角 C1。',
      '6. 与配对齿轮成对检查接触斑点，沿齿高 ≥ 45%、沿齿长 ≥ 50%。'
    ];
    gnotes.forEach((t, i) => {
      s += text(rx + 15, 484 + i * 17.4, t, { size: 12.2, fill: C.ink2, middle: true });
    });

    s += card(rx, 596, rw, 112, '工艺路线 · PROCESS ROUTE', '8 STEPS');
    steps.forEach((st, i) => {
      const col = i % 4, row = Math.floor(i / 4);
      const cx0 = 1018 + col * 154, cy0 = 634 + row * 38;
      s += rect(cx0, cy0, 130, 34, { fill: i === 5 ? C.accentSoft : '#f6fafb', stroke: i === 5 ? C.dim : '#c7d8de', sw: 1.3, rx: 5 });
      s += text(cx0 + 10, cy0 + 17.5, '0' + (i + 1), { size: 10.2, fill: C.ink3, family: FONT.mono, weight: 600, middle: true });
      s += text(cx0 + 34, cy0 + 17.5, st, { size: 13.2, fill: C.ink, weight: 700, middle: true });
      if (col < 3) {
        const ax = cx0 + 133, ay = cy0 + 17;
        s += line(ax, ay, ax + 10, ay, { color: C.dim, w: 1.6 });
        s += polygon([[ax + 15, ay], [ax + 9, ay - 4], [ax + 9, ay + 4]], { fill: C.dim });
      }
    });

    s += tableBlock({
      x: rx, y: 716, w: rw, title: '关键检验项目 · QC PLAN', tag: 'GB/T 10095.1 · ' + p.precision + ' 级',
      cols: [{ label: '检验项目', w: 244 }, { label: '符号', w: 76, align: 'center' }, { label: '允许偏差', w: 190, align: 'end' }, { label: '单位', w: 114, align: 'center' }],
      rows: [
        ['齿距累积总偏差', 'Fp', '≤ ' + fx(g.qc.Fp, 3), 'mm'],
        ['单个齿距偏差', 'fpt', '≤ ' + fx(g.qc.fpt, 3), 'mm'],
        ['齿廓总偏差', 'Fα', '≤ ' + fx(g.qc.Fa, 3), 'mm'],
        ['齿圈径向跳动', 'Fr', '≤ ' + fx(g.qc.Fr, 3), 'mm']
      ],
      rowH: 24, headH: 26, titleH: 32, titleFs: 14.5, fs: 13.2, headFs: 11.4
    }).svg;

    s += titleBlock(d, {
      name: nm, code: code, sheetNo: sheetNo, total: 4,
      scale: sc.label, material: p.material, finish: m.materialInfo.heat + ' ' + m.materialInfo.hardness,
      date: date, weight: fx(g.weight, 2),
      standard: 'GB/T 10095.1 · ' + p.precision + ' 级 · GB/T 1356 · GB/T 1357'
    });
    return s;
  }

    function buildSchedule(d, date) {
    const C = core.C, FONT = core.FONT, fx = core.fx;
    const p = d.params, m = d.metrics, g1 = m.gear1, g2 = m.gear2;
    const line = core.line, rect = core.rect, circle = core.circle, text = core.text;
    const card = core.card, tableBlock = core.tableBlock, titleBlock = core.titleBlock;
    const mat = p.material;
    let s = '';

    /* ── KPI tiles ───────────────────────────── */
    const kpis = [
      ['传动比', 'i', fx(m.ratio, 2), 'z2 / z1 = ' + p.z2 + ' / ' + p.z1, C.dim],
      ['中心距', 'a', fx(m.a, 2) + ' mm', '标准中心距 · 极限偏差 ±0.02', C.accent],
      ['输出扭矩', 'T2', fx(m.T2, 1) + ' N·m', 'η = 0.97 · n2 = ' + fx(m.n2, 1) + ' r/min', C.good],
      ['重合度', 'εα', fx(m.contact, 2), '端面重合度 · 许用 ≥ 1.20', C.navy2]
    ];
    kpis.forEach((kp, i) => {
      const x = 48 + i * 394, y = 44, w = 386, h = 104;
      s += rect(x, y, w, h, { fill: C.white, stroke: '#c7d8de', sw: 1.4, rx: 2 });
      s += rect(x, y, 5, h, { fill: kp[4] });
      s += text(x + 20, y + 25, kp[0], { size: 13.5, fill: C.ink2, weight: 700, middle: true });
      s += text(x + 20 + kp[0].length * 14 + 8, y + 25, kp[1], { size: 13, fill: C.dim, weight: 700, family: FONT.mono, middle: true });
      s += text(x + w - 16, y + 25, '0' + (i + 1), { size: 11.5, fill: C.ink3, anchor: 'end', family: FONT.mono, weight: 600, ls: 1, middle: true });
      s += text(x + 20, y + 62, kp[2], { size: 31, fill: C.ink, weight: 700, middle: true });
      s += text(x + 20, y + 88, kp[3], { size: 12.3, fill: C.ink3, weight: 500, middle: true });
    });

    /* ── main parameter table ────────────────── */
    const hk = m.materialInfo.hardness;
    const rows = [
      ['齿数', 'z', String(g1.z), String(g2.z)],
      ['模数 / mm', 'm', fx(p.module, 2), fx(p.module, 2)],
      ['压力角 / °', 'α', fx(p.alpha, 1), fx(p.alpha, 1)],
      ['分度圆直径 / mm', 'd', fx(g1.d, 3), fx(g2.d, 3)],
      ['齿顶圆直径 / mm', 'da', fx(g1.da, 3), fx(g2.da, 3)],
      ['齿根圆直径 / mm', 'df', fx(g1.df, 3), fx(g2.df, 3)],
      ['基圆直径 / mm', 'db', fx(g1.db, 3), fx(g2.db, 3)],
      ['齿距 / mm', 'p', fx(Math.PI * p.module, 3), fx(Math.PI * p.module, 3)],
      ['分度圆齿厚 / mm', 's', fx(Math.PI * p.module / 2, 3), fx(Math.PI * p.module / 2, 3)],
      ['齿顶高 / mm', 'ha', fx(p.module, 2), fx(p.module, 2)],
      ['齿根高 / mm', 'hf', fx(1.25 * p.module, 2), fx(1.25 * p.module, 2)],
      ['全齿高 / mm', 'h', fx(2.25 * p.module, 2), fx(2.25 * p.module, 2)],
      ['顶隙 / mm', 'c', fx(0.25 * p.module, 2), fx(0.25 * p.module, 2)],
      ['齿宽 / mm', 'b', fx(p.width, 1), fx(p.width, 1)],
      ['轮毂直径 × 长度 / mm', 'dh × L', g1.hubD + ' × ' + g1.hubLen, g2.hubD + ' × ' + g2.hubLen],
      ['孔径 / mm', 'd0', 'φ' + g1.bore + ' H7', 'φ' + g2.bore + ' H7'],
      ['轴承代号', '—', g1.bearing, g2.bearing],
      ['跨齿数', 'k', String(g1.k), String(g2.k)],
      ['公法线长度 / mm', 'Wk', fx(g1.W, 3), fx(g2.W, 3)],
      ['分度圆弦齿厚 / mm', 's̄', fx(g1.chordS, 3), fx(g2.chordS, 3)],
      ['分度圆弦齿高 / mm', 'h̄a', fx(g1.chordH, 3), fx(g2.chordH, 3)]
    ];
    const tbl = tableBlock({
      x: 48, y: 162, w: 772, title: '齿轮副几何与检验参数总表 · GEAR DATA SHEET', tag: 'GBX-2407-00 · GB/T 1357',
      cols: [{ label: '参数名称 / 单位', w: 250 }, { label: '符号', w: 86, align: 'center' }, { label: '主动轮 z1 = ' + p.z1, w: 218, align: 'end' }, { label: '从动轮 z2 = ' + p.z2, w: 218, align: 'end' }],
      rows: rows, rowH: 25.6, headH: 28, titleH: 30, titleFs: 14.5, fs: 13.6, headFs: 11.8
    });
    s += tbl.svg;

    /* ── standards & notes ───────────────────── */
    const ny = tbl.h + 162 + 14;
    const nh = 1134 - ny;
    s += card(48, ny, 772, nh, '采用标准与设计说明 · STANDARDS & NOTES', 'GB/T');
    const leftNotes = [
      '1. 精度 GB/T 10095.1 第 ' + p.precision + ' 级，齿坯公差 8 级。',
      '2. 未注尺寸公差 GB/T 1804-m，形位公差 GB/T 1184-K。',
      '3. 基本齿廓 GB/T 1356：α=20°，ha*=1.0，c*=0.25。',
      '4. 模数 m = ' + fx(p.module, 2) + ' mm（GB/T 1357 第一系列）。',
      '5. 平键 GB/T 1095/1096：' + g1.key.b + '×' + g1.key.h + '×' + g1.key.L + ' / ' + g2.key.b + '×' + g2.key.h + '×' + g2.key.L + '。',
      '6. 轴承 GB/T 276：' + g1.bearing + ' ×2 / ' + g2.bearing + ' ×2，脂润滑。'
    ];
    const rightNotes = [
      '7. 齿轮 ' + mat + '（GB/T 3077）' + m.materialInfo.heat + ' ' + hk + '。',
      '8. 箱体 HT250（GB/T 9439），人工时效处理。',
      '9. 侧隙 jn = ' + fx(m.backlash, 2) + ' mm，接触斑点 ≥ 45% / 50%。',
      '10. 轴 45 钢（GB/T 699）调质，轴承热装。',
      '11. 强度校核按 GB/T 3480 简化估算，供方案参考。',
      '12. 本图由 NEXUS 数字孪生引擎自动生成并实时更新。'
    ];
    leftNotes.forEach((t, i) => {
      s += text(62, ny + 62 + i * 36, t, { size: 12.2, fill: C.ink2, middle: true });
    });
    rightNotes.forEach((t, i) => {
      s += text(432, ny + 62 + i * 36, t, { size: 12.2, fill: C.ink2, middle: true });
    });
    s += line(416, ny + 46, 416, ny + 250, { color: '#d7e3e7', w: 1.2 });
    s += rect(64, 1078, 740, 44, { fill: '#edf4f6', rx: 3 });
    s += text(76, 1095, '齿轮：GB/T 1356 · GB/T 1357 · GB/T 10095.1 · GB/T 3480 · GB/T 3077', { size: 11.2, fill: C.ink2, weight: 600, middle: true, family: FONT.cn });
    s += text(76, 1113, '配套：GB/T 9439 · GB/T 276 · GB/T 1095 / 1096 · GB/T 1804-m · GB/T 1184-K', { size: 11.2, fill: C.ink2, weight: 600, middle: true, family: FONT.cn });

    /* ── right column: design inputs ─────────── */
    const rx = 834, rw = 794;
    s += card(rx, 162, rw, 224, '设计输入 · DESIGN INPUTS', 'USER PARAMETERS');
    const inputs = [
      ['输入功率 P', fx(p.power, 1) + ' kW'], ['输入转速 n1', String(Math.round(p.speed)) + ' r/min'], ['模数 m', fx(p.module, 2) + ' mm'],
      ['齿数 z1 / z2', p.z1 + ' / ' + p.z2], ['齿宽 b', fx(p.width, 1) + ' mm'], ['压力角 α', fx(p.alpha, 1) + ' °'],
      ['齿轮材料', mat], ['精度等级', 'GB/T 10095.1 · ' + p.precision + ' 级'], ['传动效率 η', '0.97']
    ];
    inputs.forEach((it, i) => {
      const col = i % 3, row = Math.floor(i / 3);
      const x = rx + 14 + col * 260, y = 208 + row * 58;
      s += rect(x, y, 248, 50, { fill: '#f6fafb', stroke: '#d7e3e7', sw: 1.2, rx: 4 });
      s += text(x + 12, y + 16, it[0], { size: 11.8, fill: C.ink3, weight: 600, middle: true });
      s += text(x + 12, y + 35, it[1], { size: 15.4, fill: C.ink, weight: 700, middle: true });
    });
    s += rect(rx, 162, rw, 224, { stroke: '#c7d8de', sw: 1.4, rx: 2 });

    /* ── right column: power & kinematics ────── */
    s += tableBlock({
      x: rx, y: 398, w: rw, title: '动力与运动参数 · POWER & KINEMATICS', tag: 'P = ' + fx(p.power, 1) + ' kW · n1 = ' + Math.round(p.speed),
      cols: [{ label: '项目', w: 300 }, { label: '符号', w: 100, align: 'center' }, { label: '数值', w: 220, align: 'end' }, { label: '单位', w: 174, align: 'center' }],
      rows: [
        ['输入功率', 'P', fx(p.power, 1), 'kW'],
        ['输入转速', 'n1', String(Math.round(p.speed)), 'r/min'],
        ['输出转速', 'n2', fx(m.n2, 1), 'r/min'],
        ['输入转矩', 'T1', fx(m.T1, 2), 'N·m'],
        ['输出转矩', 'T2', { text: fx(m.T2, 2), bold: true, color: C.dimDark }, 'N·m'],
        ['圆周力（分度圆）', 'Ft', fx(m.Ft, 1), 'N'],
        ['径向力', 'Fr', fx(m.Fr, 1), 'N'],
        ['节线速度', 'v', fx(m.velocity, 3), 'm/s']
      ],
      rowH: 22, headH: 24, titleH: 30, titleFs: 14.5, fs: 13.4, headFs: 11.6
    }).svg;

    /* ── right column: checks ────────────────── */
    const passN = m.checks.filter((c) => c.pass).length;
    const cy0 = 632, ch = 170;
    s += card(rx, cy0, rw, ch, '设计校核 · DESIGN CHECKS', passN + ' / ' + m.checks.length + ' PASS');
    m.checks.forEach((c, i) => {
      const ry = cy0 + 49 + i * 25;
      const col = c.pass ? C.good : C.warn;
      if (i > 0) s += line(rx + 14, ry - 12.5, rx + rw - 14, ry - 12.5, { color: '#e3ecef', w: 1 });
      s += circle(rx + 28, ry, 9, { fill: c.pass ? C.goodSoft : C.warnSoft });
      s += circle(rx + 28, ry, 3.4, { fill: col });
      s += text(rx + 48, ry + 0.5, c.label, { size: 13.8, fill: C.ink, weight: 700, middle: true });
      s += text(rx + 170, ry + 0.5, c.value, { size: 13.8, fill: C.dimDark, weight: 700, middle: true });
      s += text(rx + 350, ry + 0.5, c.desc, { size: 12.4, fill: C.ink2, weight: 500, middle: true });
      s += rect(rx + rw - 96, ry - 10.5, 78, 21, { fill: c.pass ? C.goodSoft : C.warnSoft, rx: 10.5 });
      s += text(rx + rw - 57, ry + 0.5, c.pass ? c.ok : c.fail, { size: 12, fill: col, weight: 700, anchor: 'middle', middle: true });
    });

    /* ── right column: conclusion ────────────── */
    const failed = m.checks.filter((c) => !c.pass);
    const lines = failed.length === 0
      ? ['全部 ' + m.checks.length + ' 项设计校核通过，齿轮副几何与承载能力满足方案设计要求。', '可转入详细设计、工艺评审与样件试制；参数变更后请重新生成图纸。']
      : ['存在 ' + failed.length + ' 项校核未通过：' + failed.map((c) => c.label + '（' + c.fail + '）').join('、') + '。', '建议调整输入功率、模数或齿数后重新生成，或采用变位设计 / 提高材料等级。'];
    const qy = 810, qh = 94;
    s += card(rx, qy, rw, qh, '设计结论 · CONCLUSION', date);
    lines.forEach((t, i) => {
      s += text(rx + 18, qy + 48 + i * 22, t, { size: 12.6, fill: C.ink2, weight: 500, middle: true });
    });
    const stampX = rx + rw - 56, stampY = qy + 58;
    s += circle(stampX, stampY, 27, { stroke: failed.length ? C.warn : C.good, sw: 2.4 });
    s += circle(stampX, stampY, 22, { stroke: failed.length ? C.warn : C.good, sw: 0.9, dash: '3 3' });
    s += text(stampX, stampY - 6.5, 'MES', { size: 10.5, fill: failed.length ? C.warn : C.good, weight: 700, anchor: 'middle', middle: true, family: FONT.mono, ls: 1 });
    s += text(stampX, stampY + 8.5, failed.length ? '需调整' : '校核通过', { size: 11.2, fill: failed.length ? C.warn : C.good, weight: 700, anchor: 'middle', middle: true });

    s += titleBlock(d, {
      name: '齿轮副参数表', code: 'GBX-2407-00', sheetNo: 4, total: 4,
      scale: '—', material: mat + ' / HT250', finish: '齿轮' + m.materialInfo.heat + ' · 箱体时效', date: date,
      weight: fx(m.weight, 2),
      standard: 'GB/T 1356 · GB/T 1357 · GB/T 10095.1 · GB/T 3480'
    });
    return s;
  }

  /* ==== PUBLIC API ==== */
  function getSheetMeta(id) {
    return SHEETS.find((s) => s.id === id) || SHEETS[0];
  }

  function buildSheet(sheetId, design, opts) {
    opts = opts || {};
    const id = getSheetMeta(sheetId).id;
    const date = opts.date || (design.meta && design.meta.date) || today();
    let body;
    if (id === 'assembly') body = buildAssembly(design, date);
    else if (id === 'gear1') body = buildGearPart(design, 0, date);
    else if (id === 'gear2') body = buildGearPart(design, 1, date);
    else body = buildSchedule(design, date);
    const meta = getSheetMeta(id);
    const label = 'GBX-2407 ' + meta.name + ' 工程图';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" '
      + 'role="img" aria-label="' + esc(label) + '" preserveAspectRatio="xMidYMid meet">'
      + defs() + frameSvg() + body + '</svg>';
  }

  function fileBase(sheetId, design) {
    const meta = getSheetMeta(sheetId);
    const p = design && design.params ? design.params : {};
    const tag = (p.material || '20CrMnTi').replace(/[^A-Za-z0-9]/g, '');
    return 'GBX-2407_' + meta.code + '_' + meta.id + '_m' + (p.module || 2) + '_z' + (p.z1 || 24) + 'x' + (p.z2 || 48) + '_' + tag;
  }

  /* Export the sheet as AutoCAD R2007 (AC1021) ASCII DXF, A3 1:1 mm, layered */
  function exportDxf(sheetId, design, opts) {
    if (!global.DxfExport) throw new Error('DXF 导出模块未加载');
    const svg = buildSheet(sheetId, design, opts || {});
    return global.DxfExport.fromSvg(svg, { withStats: true });
  }

  global.GearDrawing = {
    SHEETS: SHEETS,
    getSheetMeta: getSheetMeta,
    buildSheet: buildSheet,
    exportDxf: exportDxf,
    fileBase: fileBase,
    standards: {
      frame: 'GB/T 14689-2008', titleBlock: 'GB/T 10609.1-2008',
      toothProfile: 'GB/T 1356-2001', modules: 'GB/T 1357-2008',
      accuracy: 'GB/T 10095.1-2008', rating: 'GB/T 3480-1997/2006'
    },
    defaults: { module: 2, z1: 24, z2: 48, width: 20, alpha: 20, power: 7.5, speed: 1450, material: '20CrMnTi', precision: 7 }
  };

})(typeof window !== 'undefined' ? window : this);
