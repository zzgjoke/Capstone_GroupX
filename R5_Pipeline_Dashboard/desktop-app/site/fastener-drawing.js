/* ============================================================
   NEXUS FASTENER SERIES · Parametric Engineering Sheet Engine
   Renders an A3 landscape part sheet (SVG) for the selected
   fastener type: elevation / section, end view, parameter table,
   technical notes and title block.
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
    navy: '#0c2530',
    body: '#eaf2f5',
    body2: '#cfdfe6',
    thread: '#dbe8ec',
    good: '#1b8a5a',
    warn: '#bd7412'
  };

  const FONT = {
    cn: "'Microsoft YaHei', 'PingFang SC', 'Noto Sans SC', 'SimHei', sans-serif",
    num: "'Bahnschrift', 'DIN Alternate', 'Segoe UI', 'Microsoft YaHei', sans-serif",
    mono: "'Cascadia Mono', 'Consolas', 'SFMono-Regular', monospace"
  };

  const n = (v) => Math.round(v * 100) / 100;
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function attrs(o) {
    let s = '';
    for (const k in o) {
      if (o[k] === undefined || o[k] === null || o[k] === false) continue;
      s += ' ' + k + '="' + esc(typeof o[k] === 'number' ? n(o[k]) : o[k]) + '"';
    }
    return s;
  }
  const line = (x1, y1, x2, y2, o) => {
    o = o || {};
    return '<line' + attrs({
      x1: n(x1), y1: n(y1), x2: n(x2), y2: n(y2), stroke: o.color || C.line,
      'stroke-width': o.w === undefined ? 1.5 : o.w, 'stroke-dasharray': o.dash,
      'stroke-linecap': o.cap || 'round', opacity: o.opacity
    }) + '/>';
  };
  const rect = (x, y, w, h, o) => {
    o = o || {};
    return '<rect' + attrs({
      x: n(x), y: n(y), width: n(w), height: n(h), rx: o.rx, fill: o.fill === undefined ? 'none' : o.fill,
      stroke: o.stroke, 'stroke-width': o.sw, opacity: o.opacity, transform: o.transform,
      'fill-opacity': o.fillOpacity, 'stroke-dasharray': o.dash
    }) + '/>';
  };
  const circle = (cx, cy, r, o) => {
    o = o || {};
    return '<circle' + attrs({
      cx: n(cx), cy: n(cy), r: n(r), fill: o.fill === undefined ? 'none' : o.fill,
      stroke: o.stroke, 'stroke-width': o.sw, opacity: o.opacity, 'stroke-dasharray': o.dash,
      'fill-opacity': o.fillOpacity
    }) + '/>';
  };
  const polyline = (pts, o) => {
    o = o || {};
    return '<polyline' + attrs({
      points: pts.map((p) => n(p[0]) + ',' + n(p[1])).join(' '), fill: 'none',
      stroke: o.color || C.line, 'stroke-width': o.w === undefined ? 1.5 : o.w,
      'stroke-dasharray': o.dash, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: o.opacity
    }) + '/>';
  };
  const polygon = (pts, o) => {
    o = o || {};
    return '<polygon' + attrs({
      points: pts.map((p) => n(p[0]) + ',' + n(p[1])).join(' '),
      fill: o.fill === undefined ? C.line : o.fill, stroke: o.stroke,
      'stroke-width': o.sw, 'stroke-linejoin': 'round', 'fill-opacity': o.fillOpacity
    }) + '/>';
  };
  const path = (d, o) => {
    o = o || {};
    return '<path' + attrs({
      d, fill: o.fill === undefined ? 'none' : o.fill, stroke: o.stroke === undefined ? C.line : o.stroke,
      'stroke-width': o.w === undefined ? 1.6 : o.w, 'stroke-dasharray': o.dash,
      'stroke-linecap': o.cap || 'round', 'stroke-linejoin': o.join || 'round', opacity: o.opacity
    }) + '/>';
  };
  function text(x, y, str, o) {
    o = o || {};
    return '<text' + attrs({
      x: n(x), y: n(y), fill: o.fill || C.ink, 'font-size': o.size || 15,
      'font-family': o.family || FONT.num, 'font-weight': o.weight || 500,
      'text-anchor': o.anchor || 'start', 'dominant-baseline': o.middle ? 'central' : undefined,
      'letter-spacing': o.ls, opacity: o.opacity,
      transform: o.rotate !== undefined ? 'rotate(' + o.rotate + ' ' + n(x) + ' ' + n(y) + ')' : o.transform
    }) + '>' + esc(str) + '</text>';
  }

  const fmt = (v, d) => {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    const p = Math.pow(10, d === undefined ? 2 : d);
    return String(Math.round(v * p) / p);
  };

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

  function dimH(x1, x2, y, from1, from2, label, o) {
    o = o || {};
    let a = Math.min(x1, x2), b = Math.max(x1, x2);
    if (x1 > x2) { const t = from1; from1 = from2; from2 = t; }
    const col = o.color || C.dim;
    const fs = o.fs || 16;
    const ext = o.ext === undefined ? 6 : o.ext;
    let s = '';
    s += line(a, from1, a, y > from1 ? y + ext : y - ext, { color: col, w: 1.1 });
    s += line(b, from2, b, y > from2 ? y + ext : y - ext, { color: col, w: 1.1 });
    s += line(a, y, b, y, { color: col, w: 1.3 });
    s += arrow(a, y, Math.PI, 9.5, col) + arrow(b, y, 0, 9.5, col);
    const mid = (a + b) / 2 + (o.dx || 0);
    const ly = o.below ? y + fs + 5 : y - 8;
    const tw = String(label).length * fs * 0.64 + 16;
    const maskY = o.below ? y + 2 : ly - fs * 0.95;
    s += rect(mid - tw / 2, maskY, tw, fs + 3, { fill: o.maskFill || C.paper });
    s += text(mid, ly, label, { size: fs, fill: o.textColor || col, anchor: 'middle', weight: 600, family: FONT.num });
    return s;
  }

  function dimV(x, y1, y2, from1, from2, label, o) {
    o = o || {};
    let a = Math.min(y1, y2), b = Math.max(y1, y2);
    if (y1 > y2) { const t = from1; from1 = from2; from2 = t; }
    const col = o.color || C.dim;
    const fs = o.fs || 16;
    const ext = o.ext === undefined ? 6 : o.ext;
    let s = '';
    s += line(from1, a, x > from1 ? x + ext : x - ext, a, { color: col, w: 1.1 });
    s += line(from2, b, x > from2 ? x + ext : x - ext, b, { color: col, w: 1.1 });
    s += line(x, a, x, b, { color: col, w: 1.3 });
    s += arrow(x, a, -Math.PI / 2, 9.5, col) + arrow(x, b, Math.PI / 2, 9.5, col);
    const mid = (a + b) / 2 + (o.dy || 0);
    const rightSide = o.side === 'right';
    const tx = rightSide ? x + fs + 5 : x - 8;
    const tw = String(label).length * fs * 0.64 + 8;
    const rot = rightSide ? 90 : -90;
    if (o.mask !== false) {
      const mx = rightSide ? x + 4 : x - fs - 4;
      s += rect(mx, mid - tw / 2, fs + 2, tw, { fill: o.maskFill || C.paper, transform: 'rotate(' + rot + ' ' + n(mx + (fs + 2) / 2) + ' ' + n(mid) + ')' });
    }
    s += text(tx, mid, label, {
      size: fs, fill: o.textColor || col, anchor: 'middle', weight: 600, family: FONT.num,
      middle: true, rotate: rot
    });
    return s;
  }

  function leader(x1, y1, x2, y2, label, o) {
    o = o || {};
    const col = o.color || C.dim;
    const fs = o.fs || 15;
    const dir = x2 >= x1 ? 1 : -1;
    const ex = x2 + dir * 34;
    let s = line(x1, y1, x2, y2, { color: col, w: 1.2 });
    s += arrow(x1, y1, Math.atan2(y1 - y2, x1 - x2), 9.5, col);
    s += line(x2, y2, ex, y2, { color: col, w: 1.2 });
    const tx = dir > 0 ? ex + 6 : ex - 6;
    s += text(tx, y2 - 1, label, { size: fs, fill: o.textColor || col, weight: 600, anchor: dir > 0 ? 'start' : 'end', family: FONT.num });
    return s;
  }

  function centerLineH(x1, x2, y) {
    return line(x1, y, x2, y, { color: C.center, w: 1.1, dash: '22 5 4 5', cap: 'butt' });
  }
  function centerLineV(x, y1, y2) {
    return line(x, y1, x, y2, { color: C.center, w: 1.1, dash: '22 5 4 5', cap: 'butt' });
  }

  /* ── defs / sheet chrome ───────────────────── */
  function defs() {
    return '<defs>'
      + '<pattern id="ftGrid" width="28" height="28" patternUnits="userSpaceOnUse">'
      + '<path d="M 28 0 H 0 V 28" fill="none" stroke="' + C.grid + '" stroke-width="1"/></pattern>'
      + '<pattern id="ftHatch" width="11" height="11" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">'
      + '<rect width="11" height="11" fill="#e3edf0"/>'
      + '<line x1="0" y1="0" x2="0" y2="11" stroke="#7d9ba5" stroke-width="1.5"/></pattern>'
      + '<linearGradient id="ftSteel" x1="0" y1="0" x2="1" y2="0">'
      + '<stop offset="0" stop-color="#d2e1e7"/><stop offset="0.22" stop-color="#f2f7f9"/>'
      + '<stop offset="0.55" stop-color="#e1ecf0"/><stop offset="0.82" stop-color="#f4f8fa"/><stop offset="1" stop-color="#c4d6de"/></linearGradient>'
      + '<linearGradient id="ftHead" x1="0" y1="0" x2="1" y2="1">'
      + '<stop offset="0" stop-color="#f3f8fa"/><stop offset="0.5" stop-color="#dce9ee"/><stop offset="1" stop-color="#bfd3dc"/></linearGradient>'
      + '<linearGradient id="ftBrand" x1="0" y1="0" x2="1" y2="1">'
      + '<stop offset="0" stop-color="#0a212b"/><stop offset="1" stop-color="#134654"/></linearGradient>'
      + '<linearGradient id="ftZone" x1="0" y1="0" x2="0" y2="1">'
      + '<stop offset="0" stop-color="#ffffff" stop-opacity="0"/><stop offset="1" stop-color="#0aa0bc" stop-opacity="0.045"/></linearGradient>'
      + '</defs>';
  }

  /* GB/T 14689-2008 A3 图幅（不留装订边） */
  function frameSvg() {
    if (global.GBStandards) return global.GBStandards.frameSvg({ theme: C, grid: 'url(#ftGrid)' });
    return '<rect width="' + W + '" height="' + H + '" fill="' + C.paper + '"/>';
  }

  function today() {
    const d = new Date();
    const p = (v) => String(v).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function hexPoints(cx, cy, acrossFlats, rotDeg) {
    const R = acrossFlats / Math.sqrt(3);
    const rot = (rotDeg || 0) * Math.PI / 180;
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI / 2 + rot + i * Math.PI / 3;
      pts.push([cx + Math.cos(a) * R, cy + Math.sin(a) * R]);
    }
    return pts;
  }

  /* ── elevation / section builders ──────────── */
  // every builder returns { xmin, xmax, ymin, ymax, scale, draw(X,Y,k), dims(X,Y,k,M) }
  // geometry coordinates: x in mm relative to axis, y in mm measured downward from part top.
  const BUILDERS = {};

  function chamferRectPts(x1, y1, x2, y2, c) {
    return [
      [x1 + c, y1], [x2 - c, y1], [x2, y1 + c], [x2, y2 - c],
      [x2 - c, y2], [x1 + c, y2], [x1, y2 - c], [x1, y1 + c]
    ];
  }

  function drawBody(X, Y, x1, y1, x2, y2, fill) {
    return polygon([[X(x1), Y(y1)], [X(x2), Y(y1)], [X(x2), Y(y2)], [X(x1), Y(y2)]], {
      fill: fill || 'url(#ftSteel)', stroke: C.line, sw: 2.2
    });
  }

  function drawThreadRoots(X, Y, xHalfMajor, rootHalf, y1, y2) {
    return line(X(-rootHalf), Y(y1), X(-rootHalf), Y(y2), { color: C.thin, w: 1.15 })
      + line(X(rootHalf), Y(y1), X(rootHalf), Y(y2), { color: C.thin, w: 1.15 });
  }

  function threadEndChamfer(X, Y, xHalf, yEnd, dir, pitch) {
    // dir: +1 when the free end is at the bottom (y increases), -1 when at the top
    const c = Math.min(0.8 * pitch, 1.2);
    if (dir > 0) {
      return line(X(-xHalf), Y(yEnd - c), X(-xHalf + c), Y(yEnd), { color: C.line, w: 1.4 })
        + line(X(xHalf), Y(yEnd - c), X(xHalf - c), Y(yEnd), { color: C.line, w: 1.4 });
    }
    return line(X(-xHalf), Y(yEnd + c), X(-xHalf + c), Y(yEnd), { color: C.line, w: 1.4 })
      + line(X(xHalf), Y(yEnd + c), X(xHalf - c), Y(yEnd), { color: C.line, w: 1.4 });
  }

  /* 1. Hex head bolt */
  BUILDERS.bolt = function (p, m) {
    const d = p.d, L = p.L, b = Math.min(p.b, L), k = m.k, s = m.s, pitch = m.pitch;
    const hx = s / 2, rx = d / 2, root = m.root / 2;
    const thTop = k + (L - b);
    const full = b >= L - 0.01;
    const ymin = 0, ymax = k + L;
    return {
      xmin: -hx, xmax: hx, ymin, ymax,
      draw(X, Y, sc) {
        let g = '';
        // shank
        g += drawBody(X, Y, -rx, k, rx, k + L);
        if (!full) g += drawBody(X, Y, -rx, k + L - b, rx, k + L, 'url(#ftThread)');
        // thread roots
        const tStart = full ? k + 1.2 : thTop;
        g += drawThreadRoots(X, Y, rx, root, tStart, k + L);
        g += threadEndChamfer(X, Y, rx, k + L, 1, pitch);
        if (!full) g += line(X(-rx), Y(thTop), X(rx), Y(thTop), { color: C.line, w: 1.2 });
        // runout taper
        if (!full) {
          g += line(X(-root), Y(thTop), X(-rx), Y(thTop + 1.6), { color: C.thin, w: 1.2 });
          g += line(X(root), Y(thTop), X(rx), Y(thTop + 1.6), { color: C.thin, w: 1.2 });
        }
        // hex head
        g += polygon(chamferRectPts(-hx, 0, hx, k, Math.min(0.16 * k, 0.12 * s)).map((q) => [X(q[0]), Y(q[1])]), {
          fill: 'url(#ftHead)', stroke: C.line, sw: 2.2
        });
        g += line(X(-hx / 2), Y(0.16 * k), X(-hx / 2), Y(k - 0.16 * k), { color: C.line, w: 1.25 });
        g += line(X(hx / 2), Y(0.16 * k), X(hx / 2), Y(k - 0.16 * k), { color: C.line, w: 1.25 });
        g += line(X(-hx), Y(k - 0.16 * k), X(hx), Y(k - 0.16 * k), { color: C.line, w: 1.1 });
        g += centerLineV(X(0), Y(-0.08 * (k + L)) - 0, Y(ymax + 0.06 * (k + L)));
        return g;
      },
      dims(X, Y, sc) {
        let g = '';
        g += dimH(X(-hx), X(hx), Y(0) - 42, Y(0), Y(0), 's = ' + fmt(s, 1));
        g += dimV(X(hx) + 66, Y(0), Y(k), X(hx), X(hx), 'k = ' + fmt(k, 1), { side: 'right' });
        g += dimV(X(hx) + 122, Y(k), Y(k + L), X(rx), X(rx), 'L = ' + fmt(L, 0), { side: 'right' });
        if (!full) {
          g += dimV(X(-hx) - 58, Y(thTop), Y(k + L), X(-rx), X(-rx), 'b = ' + fmt(b, 1));
          g += dimV(X(-hx) - 58, Y(k), Y(thTop), X(-rx), X(-rx), 'l = ' + fmt(L - b, 1));
        }
        g += dimH(X(-rx), X(rx), Y(ymax) + 54, Y(ymax), Y(ymax), '⌀' + fmt(d, 1), { below: true });
        g += text(X(0), Y(ymax) + 108, '粗牙普通螺纹 P = ' + fmt(pitch, 2) + ' · 螺纹根部以细实线表示', { size: 13.5, fill: C.ink3, anchor: 'middle', family: FONT.cn });
        return g;
      }
    };
  };

  /* 2. Socket head cap screw */
  BUILDERS.socket = function (p, m) {
    const d = p.d, L = p.L, k = m.k, dk = m.dk, sKey = m.s, pitch = m.pitch;
    const hx = dk / 2, rx = d / 2, root = m.root / 2, ymax = k + L;
    return {
      xmin: -hx, xmax: hx, ymin: 0, ymax,
      draw(X, Y) {
        let g = '';
        g += drawBody(X, Y, -rx, k, rx, k + L, 'url(#ftThread)');
        g += drawThreadRoots(X, Y, rx, root, k + 1.2, k + L);
        g += threadEndChamfer(X, Y, rx, k + L, 1, pitch);
        // cylindrical head
        const c = Math.min(0.16 * k, 1.4);
        g += polygon(chamferRectPts(-hx, 0, hx, k, c).map((q) => [X(q[0]), Y(q[1])]), {
          fill: 'url(#ftHead)', stroke: C.line, sw: 2.2
        });
        // top chamfer line on head
        g += line(X(-hx + c), Y(0), X(-hx + c), Y(k), { color: C.thin, w: 1.1 });
        g += line(X(hx - c), Y(0), X(hx - c), Y(k), { color: C.thin, w: 1.1 });
        // socket (hidden lines + recess silhouette)
        const ks = Math.min(0.62 * k, k - 2);
        const sk = sKey / 2;
        g += rect(X(-sk), Y(-0.2), X(sk) - X(-sk), Y(ks) - Y(-0.2), { fill: '#dbe7eb', stroke: C.line, sw: 1.6 });
        g += line(X(-sk) - 3, Y(ks), X(sk) + 3, Y(ks), { color: C.line, w: 1.4 });
        g += line(X(0), Y(-0.2), X(0), Y(ks), { color: C.thin, w: 1.0, dash: '5 4' });
        g += centerLineV(X(0), Y(-0.16 * ymax), Y(ymax + 0.06 * ymax));
        return g;
      },
      dims(X, Y) {
        let g = '';
        g += dimH(X(-hx), X(hx), Y(0) - 42, Y(0), Y(0), 'dk = ' + fmt(dk, 1));
        g += dimV(X(hx) + 66, Y(0), Y(k), X(hx), X(hx), 'k = ' + fmt(k, 1), { side: 'right' });
        g += dimV(X(hx) + 122, Y(k), Y(k + L), X(rx), X(rx), 'L = ' + fmt(L, 0), { side: 'right' });
        g += dimV(X(-hx) - 56, Y(0), Y(k), X(-hx), X(-hx), '内六角 s = ' + fmt(sKey, 1));
        g += dimH(X(-rx), X(rx), Y(ymax) + 54, Y(ymax), Y(ymax), '⌀' + fmt(d, 1), { below: true });
        g += text(X(0), Y(ymax) + 108, '全螺纹 · 粗牙普通螺纹 P = ' + fmt(m.pitch, 2) + ' · GB/T 70.1', { size: 13.5, fill: C.ink3, anchor: 'middle', family: FONT.cn });
        return g;
      }
    };
  };

  /* 3. Hex nut (section) */
  BUILDERS.nut = function (p, m) {
    const d = p.d, mh = m.m, s = m.s, lockH = m.lockH || 0, totalH = mh + lockH;
    const hx = s / 2, rHole = m.root / 2, rPitch = m.d2 / 2, c = Math.min(0.15 * mh, 0.12 * s);
    return {
      xmin: -hx, xmax: hx, ymin: 0, ymax: totalH,
      draw(X, Y) {
        let g = '';
        // left & right section walls
        const outer = chamferRectPts(-hx, 0, hx, mh, c);
        g += polygon(outer.map((q) => [X(q[0]), Y(q[1])]), { fill: 'url(#ftHatch)', stroke: C.line, sw: 2.2 });
        // bore
        g += rect(X(-rHole), Y(-1), X(rHole) - X(-rHole), Y(mh + 1) - Y(-1), { fill: C.paper, stroke: C.line, sw: 2.0 });
        // thread lines
        g += line(X(-rPitch), Y(0), X(-rPitch), Y(totalH), { color: C.thin, w: 1.15 });
        g += line(X(rPitch), Y(0), X(rPitch), Y(totalH), { color: C.thin, w: 1.15 });
        // facet lines on outer silhouette
        g += line(X(-hx / 2), Y(c), X(-hx / 2), Y(mh - c), { color: C.line, w: 1.15 });
        g += line(X(hx / 2), Y(c), X(hx / 2), Y(mh - c), { color: C.line, w: 1.15 });
        if (lockH > 0) {
          g += polygon(chamferRectPts(-hx, mh, hx, mh + lockH, 0.8).map((q) => [X(q[0]), Y(q[1])]), {
            fill: '#efe7d4', stroke: C.line, sw: 2.0
          });
          g += rect(X(-rHole), Y(mh - 0.4), X(rHole) - X(-rHole), Y(lockH + 0.4) - Y(mh - 0.4), { fill: '#f7f2e6', stroke: C.line, sw: 1.6 });
          g += line(X(-hx + 3), Y(mh), X(hx - 3), Y(mh), { color: C.line, w: 1.4 });
        }
        g += centerLineV(X(0), Y(-0.22 * totalH) - 10, Y(totalH + 0.16 * totalH) + 10);
        return g;
      },
      dims(X, Y) {
        let g = '';
        g += dimH(X(-hx), X(hx), Y(0) - 42, Y(0), Y(0), 's = ' + fmt(s, 1));
        g += dimV(X(hx) + 66, Y(0), Y(totalH), X(hx), X(hx), 'm = ' + fmt(totalH, 1), { side: 'right' });
        if (lockH > 0) g += dimV(X(-hx) - 58, Y(mh), Y(totalH), X(-hx), X(-hx), '锁紧圈 ' + fmt(lockH, 1));
        g += dimH(X(-rHole), X(rHole), Y(totalH) + 50, Y(totalH), Y(totalH), 'D1 ≈ ' + fmt(m.root, 1), { below: true });
        g += text(X(0), Y(totalH) + 102, '剖视：内螺纹大径 D = ' + fmt(d, 1) + ' · 螺距 P = ' + fmt(m.pitch, 2) + ' · 细实线为螺纹小径', { size: 13.5, fill: C.ink3, anchor: 'middle', family: FONT.cn });
        return g;
      }
    };
  };

  /* 4. Plain washer (section) */
  BUILDERS.washer = function (p, m) {
    const r2 = p.d2 / 2, r1 = p.d1 / 2, h = p.h;
    return {
      xmin: -r2, xmax: r2, ymin: 0, ymax: h,
      draw(X, Y) {
        let g = '';
        g += rect(X(-r2), Y(0), X(-r1) - X(-r2), Y(h) - Y(0), { fill: 'url(#ftHatch)', stroke: C.line, sw: 2.2 });
        g += rect(X(r1), Y(0), X(r2) - X(r1), Y(h) - Y(0), { fill: 'url(#ftHatch)', stroke: C.line, sw: 2.2 });
        // chamfer hints on outer edges
        const c = Math.min(0.18 * h, 0.6);
        g += line(X(-r2), Y(c), X(-r2 + c), Y(0), { color: C.line, w: 1.4 });
        g += line(X(-r2), Y(h - c), X(-r2 + c), Y(h), { color: C.line, w: 1.4 });
        g += line(X(r2), Y(c), X(r2 - c), Y(0), { color: C.line, w: 1.4 });
        g += line(X(r2), Y(h - c), X(r2 - c), Y(h), { color: C.line, w: 1.4 });
        g += centerLineV(X(0), Y(0) - 46, Y(h) + 46);
        return g;
      },
      dims(X, Y) {
        let g = '';
        g += dimV(X(r2) + 64, Y(0), Y(h), X(r2), X(r2), 'h = ' + fmt(h, 1), { side: 'right', fs: 15 });
        g += dimH(X(-r2), X(r2), Y(h) + 52, Y(h), Y(h), 'd2 = ' + fmt(p.d2, 1), { below: true });
        g += dimH(X(-r1), X(r1), Y(h) + 102, Y(h), Y(h), 'd1 = ' + fmt(p.d1, 1), { below: true });
        g += dimV(X(-r2) - 56, Y(0), Y(h), X(-r2), X(-r2), 'h', { fs: 15 });
        g += text(X(0), Y(h) + 154, '剖视：支承面环形接触 · 内径间隙 c = ' + fmt(m.clearance, 2) + ' mm · 倒角 C' + fmt(Math.min(0.15 * h, 0.5), 1), { size: 13.5, fill: C.ink3, anchor: 'middle', family: FONT.cn });
        return g;
      }
    };
  };

  /* 5. Double-end stud */
  BUILDERS.stud = function (p, m) {
    const d = p.d, L = p.L, b1 = m.b1, b2 = m.b2, pitch = m.pitch;
    const rx = d / 2, root = m.root / 2, ymax = L;
    const y1 = L - b1;
    return {
      xmin: -rx, xmax: rx, ymin: 0, ymax,
      draw(X, Y) {
        let g = '';
        g += drawBody(X, Y, -rx, 0, rx, L, 'url(#ftSteel)');
        g += drawBody(X, Y, -rx, 0, rx, b2, 'url(#ftThread)');
        g += drawBody(X, Y, -rx, y1, rx, L, 'url(#ftThread)');
        g += drawThreadRoots(X, Y, rx, root, 1.6, b2);
        g += drawThreadRoots(X, Y, rx, root, y1, L - 1.6);
        g += threadEndChamfer(X, Y, rx, 0, -1, pitch);
        g += threadEndChamfer(X, Y, rx, L, 1, pitch);
        g += line(X(-rx), Y(b2), X(rx), Y(b2), { color: C.line, w: 1.2 });
        g += line(X(-rx), Y(y1), X(rx), Y(y1), { color: C.line, w: 1.2 });
        g += centerLineV(X(0), Y(0) - 40, Y(L) + 40);
        return g;
      },
      dims(X, Y) {
        let g = '';
        g += dimV(X(rx) + 70, Y(0), Y(L), X(rx), X(rx), 'L = ' + fmt(L, 0), { side: 'right' });
        g += dimV(X(-rx) - 58, Y(0), Y(b2), X(-rx), X(-rx), 'b2 = ' + fmt(b2, 1));
        g += dimV(X(-rx) - 58, Y(y1), Y(L), X(-rx), X(-rx), 'b1 = ' + fmt(b1, 1));
        g += dimH(X(-rx), X(rx), Y(L) + 54, Y(L), Y(L), '⌀' + fmt(d, 1), { below: true });
        g += text(X(0), Y(L) + 108, '两端粗牙普通螺纹 P = ' + fmt(pitch, 2) + ' · 中间杆部 ' + fmt(m.shank, 1) + ' mm', { size: 13.5, fill: C.ink3, anchor: 'middle', family: FONT.cn });
        return g;
      }
    };
  };

  /* 6. Anchor bolt (U hook) */
  BUILDERS.anchor = function (p, m) {
    const d = p.d, L = p.L, b = m.b, R = m.hookR, e = m.legE, pitch = m.pitch;
    const rx = d / 2, root = m.root / 2, ymax = L + R + rx;
    const xmin = -rx, xmax = 2 * R + rx;
    const arcCenter = [R, L];
    return {
      xmin, xmax, ymin: 0, ymax,
      draw(X, Y, sc) {
        let g = '';
        // shank down to bend start
        g += drawBody(X, Y, -rx, 0, rx, L, 'url(#ftSteel)');
        g += drawBody(X, Y, -rx, 0, rx, b, 'url(#ftThread)');
        g += drawThreadRoots(X, Y, rx, root, 1.6, b);
        g += threadEndChamfer(X, Y, rx, 0, -1, pitch);
        g += line(X(-rx), Y(b), X(rx), Y(b), { color: C.line, w: 1.2 });
        // hook: semicircle from (0, L) through (R, L+R) to (2R, L), then leg upwards
        const N = 26;
        const outer = [], inner = [];
        for (let i = 0; i <= N; i++) {
          const t = Math.PI * i / N;
          const ang = Math.PI - t; // pi -> 0
          const ox = R + (R + rx) * Math.cos(ang);
          const oy = L + (R + rx) * Math.sin(ang);
          const ix = R + (R - rx) * Math.cos(ang);
          const iy = L + (R - rx) * Math.sin(ang);
          outer.push([X(ox), Y(oy)]);
          inner.push([X(ix), Y(iy)]);
        }
        // leg outer (right side x = 2R+rx) and inner (x = 2R-rx) from y = L up to L - e
        const legTop = L - e;
        const hookPts = [];
        hookPts.push([X(-rx), Y(L)]);
        outer.forEach((q) => hookPts.push(q));
        hookPts.push([X(2 * R + rx), Y(legTop)]);
        hookPts.push([X(2 * R - rx), Y(legTop)]);
        inner.slice().reverse().forEach((q) => hookPts.push(q));
        hookPts.push([X(rx), Y(L)]);
        g += polygon(hookPts, { fill: 'url(#ftSteel)', stroke: C.line, sw: 2.2 });
        g += line(X(2 * R - rx), Y(legTop), X(2 * R - rx), Y(L + R), { color: C.line, w: 1.2 });
        // center line: shank + bend + leg
        g += centerLineV(X(0), Y(-0.08 * (L + R)) - 20, Y(L + R * 0.1) + 10);
        // dashed pitch arc
        const arc = 'M ' + n(X(R + R * Math.cos(Math.PI))) + ' ' + n(Y(L)) + ' A ' + n(R * sc) + ' ' + n(R * sc) + ' 0 0 0 ' + n(X(2 * R)) + ' ' + n(Y(L));
        g += path(arc, { stroke: C.center, w: 1.1, dash: '14 5 4 5' });
        g += centerLineV(X(2 * R), Y(legTop - 26), Y(L + R * 0.2));
        return g;
      },
      dims(X, Y) {
        let g = '';
        g += dimV(X(xmax) + 70, Y(0), Y(L), X(xmax), X(R), 'L = ' + fmt(L, 0), { side: 'right' });
        g += dimV(X(-rx) - 58, Y(0), Y(b), X(-rx), X(-rx), 'b = ' + fmt(b, 1));
        g += dimV(X(xmax) + 70, Y(L), Y(L - e), X(2 * R + rx), X(2 * R + rx), 'e = ' + fmt(e, 1), { side: 'right' });
        g += leader(X(R + (R + rx) * 0.7), Y(L + (R + rx) * 0.7), X(R) + 70, Y(L + R) + 46, 'R = ' + fmt(R, 1), {});
        g += dimH(X(-rx), X(rx), Y(L - e) - 40, Y(L - e), Y(L - e), '⌀' + fmt(d, 1));
        g += text((X(0) + X(2 * R)) / 2, Y(ymax) + 60, 'U 型弯钩 · 弯钩内半径 R = ' + fmt(R, 1) + ' mm · 弯钩直段 e = ' + fmt(e, 1) + ' mm', { size: 13.5, fill: C.ink3, anchor: 'middle', family: FONT.cn });
        return g;
      }
    };
  };

  /* ── end view drawing ──────────────────────── */
  function drawEndView(p, m, cx, cy, k) {
    const d = p.d, t = p.type;
    let g = '';
    const X = (v) => cx + v * k;
    const Y = (v) => cy + v * k;
    const threadArc = (r) => {
      // GB/T 线程外螺纹牙底 3/4 细实线圆弧
      const a0 = -Math.PI / 2, a1 = a0 + Math.PI * 1.5;
      const x0 = X(Math.cos(a0) * r), y0 = Y(Math.sin(a0) * r);
      const x1 = X(Math.cos(a1) * r), y1 = Y(Math.sin(a1) * r);
      return path('M ' + n(x0) + ' ' + n(y0) + ' A ' + n(r * k) + ' ' + n(r * k) + ' 0 1 1 ' + n(x1) + ' ' + n(y1), { stroke: C.thin, w: 1.2 });
    };
    const cross = (r) => centerLineH(X(-r - 4), X(r + 4), cy) + centerLineV(cx, Y(-r - 4), Y(r + 4));
    let dim = '';

    if (t === 'bolt') {
      const s = m.s, hx = s / 2, rx = d / 2, root = m.root / 2;
      const hex = hexPoints(cx, cy, s * k, 0);
      g += polygon(hex, { fill: 'url(#ftHead)', stroke: C.line, sw: 2.2 });
      // bearing face circle + shaft + thread arc
      g += circle(cx, cy, rx * k, { fill: '#eef4f6', stroke: C.line, sw: 2.0 });
      g += threadArc(root);
      g += cross(Math.sqrt(3) / 2 * hx);
      dim += dimH(X(-s / 2), X(s / 2), Y(Math.sqrt(3) / 2 * hx) + 46, Y(Math.sqrt(3) / 2 * hx), Y(Math.sqrt(3) / 2 * hx), 's = ' + fmt(s, 1), { below: true });
      dim += dimH(X(-rx), X(rx), Y(-Math.sqrt(3) / 2 * hx) - 42, Y(-Math.sqrt(3) / 2 * hx), Y(-Math.sqrt(3) / 2 * hx), '⌀' + fmt(d, 1));
    } else if (t === 'socket') {
      const dk = m.dk, sk = m.s, rx = d / 2, root = m.root / 2;
      g += circle(cx, cy, dk / 2 * k, { fill: 'url(#ftHead)', stroke: C.line, sw: 2.2 });
      g += circle(cx, cy, rx * k, { fill: 'none', stroke: C.line, sw: 1.6 });
      g += threadArc(root);
      const hx = sk / 2;
      g += polygon(hexPoints(cx, cy, sk * k, 0), { fill: '#b9ccd4', stroke: C.line, sw: 2.0 });
      // inner depth ring (inscribed circle of the hex socket)
      g += circle(cx, cy, sk / 2 * k * 0.94, { stroke: C.thin, sw: 1.0, dash: '4 4' });
      g += cross(dk / 2);
      dim += dimH(X(-hx), X(hx), Y(dk / 2) + 46, Y(dk / 2), Y(dk / 2), 's = ' + fmt(sk, 1), { below: true });
      dim += dimH(X(-dk / 2), X(dk / 2), Y(-dk / 2) - 42, Y(-dk / 2), Y(-dk / 2), 'dk = ' + fmt(dk, 1));
    } else if (t === 'nut') {
      const s = m.s, hx = s / 2, rHole = m.root / 2, rPitch = m.d2 / 2;
      const hex = hexPoints(cx, cy, s * k, 0);
      g += polygon(hex, { fill: 'url(#ftHead)', stroke: C.line, sw: 2.2 });
      g += circle(cx, cy, rHole * k, { fill: C.paper, stroke: C.line, sw: 2.0 });
      g += threadArc(rPitch);
      g += cross(Math.sqrt(3) / 2 * hx);
      dim += dimH(X(-s / 2), X(s / 2), Y(Math.sqrt(3) / 2 * hx) + 46, Y(Math.sqrt(3) / 2 * hx), Y(Math.sqrt(3) / 2 * hx), 's = ' + fmt(s, 1), { below: true });
      dim += dimH(X(-rHole), X(rHole), Y(-Math.sqrt(3) / 2 * hx) - 42, Y(-Math.sqrt(3) / 2 * hx), Y(-Math.sqrt(3) / 2 * hx), 'D1 ≈ ' + fmt(m.root, 1));
    } else if (t === 'washer') {
      const r2 = p.d2 / 2, r1 = p.d1 / 2;
      g += circle(cx, cy, r2 * k, { fill: 'url(#ftHead)', stroke: C.line, sw: 2.2 });
      g += circle(cx, cy, r1 * k, { fill: C.paper, stroke: C.line, sw: 2.0 });
      g += cross(r2);
      dim += dimH(X(-r2), X(r2), Y(r2) + 48, Y(r2), Y(r2), 'd2 = ' + fmt(p.d2, 1), { below: true });
      dim += dimH(X(-r1), X(r1), Y(-r2) - 42, Y(-r2), Y(-r2), 'd1 = ' + fmt(p.d1, 1));
    } else {
      // stud / anchor : threaded round end
      const rx = d / 2, root = m.root / 2, chamfer = rx - 0.08 * d;
      g += circle(cx, cy, rx * k, { fill: 'url(#ftHead)', stroke: C.line, sw: 2.2 });
      g += threadArc(root);
      g += circle(cx, cy, chamfer * k, { stroke: C.thin, sw: 1.1 });
      g += cross(rx);
      dim += dimH(X(-rx), X(rx), Y(rx) + 48, Y(rx), Y(rx), '⌀' + fmt(d, 1), { below: true });
      dim += leader(cx + Math.cos(-0.7) * root * k, cy + Math.sin(-0.7) * root * k, cx + rx * k * 0.95, cy - rx * k * 0.9, '小径 d3 = ' + fmt(m.root, 2), { fs: 13.5 });
    }
    return { svg: g, dims: dim, halfW: t === 'bolt' || t === 'nut' ? m.s / 2 : (t === 'washer' ? p.d2 / 2 : (t === 'socket' ? m.dk / 2 : d / 2)) };
  }

  function endMaxRadius(p, m) {
    const t = p.type;
    if (t === 'bolt' || t === 'nut') return m.s * 0.62;
    if (t === 'washer') return p.d2 / 2;
    if (t === 'socket') return m.dk / 2;
    return p.d / 2;
  }

  /* ── right column blocks ───────────────────── */
  function tableBlock(o) {
    const { x, y, w, title, tag, cols, rows } = o;
    const rowH = o.rowH || 23;
    const headH = o.headH || 25;
    const titleH = o.titleH || 30;
    const fs = o.fs || 13.5;
    const headFs = o.headFs || 11.5;
    const titleFs = o.titleFs || 14.5;
    const totalH = titleH + headH + rows.length * rowH;
    let s = rect(x, y, w, totalH, { fill: C.white });
    s += rect(x, y, w, titleH, { fill: '#edf4f6' });
    s += rect(x, y, 5, titleH, { fill: C.dim });
    s += text(x + 16, y + titleH / 2 + 0.5, title, { size: titleFs, weight: 700, fill: C.ink, middle: true });
    if (tag) s += text(x + w - 12, y + titleH / 2 + 0.5, tag, { size: 10, fill: C.ink3, anchor: 'end', middle: true, family: FONT.mono, ls: 0.6 });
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
      if (ri % 2 === 0) s += rect(x, ry, w, rowH, { fill: '#f8fbfc' });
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
          size: fs, fill: color, weight,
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

  function notesBlock(x, y, w, notes, maxBottom) {
    // GB/T 图框下内容区 y ≤ 916（标题栏上方），必要时压缩行高
    let rowH = 21;
    let h = 34 + notes.length * rowH + 10;
    if (maxBottom && y + h > maxBottom) {
      rowH = Math.max(17, Math.floor((maxBottom - y - 44) / Math.max(1, notes.length) * 10) / 10);
      h = 34 + notes.length * rowH + 10;
    }
    let s = rect(x, y, w, h, { fill: C.white, stroke: '#c7d8de', sw: 1.4, rx: 2 });
    s += rect(x + 1, y + 1, w - 2, 33, { fill: '#edf4f6' });
    s += rect(x, y, 5, 35, { fill: C.dim });
    s += text(x + 16, y + 18, '技术要求 TECHNICAL NOTES', { size: 14.5, weight: 700, fill: C.ink, middle: true });
    s += line(x, y + 34, x + w, y + 34, { color: '#c7d8de', w: 1.2 });
    notes.forEach((note, i) => {
      const ny = y + 34 + 17 + i * rowH;
      s += text(x + 13, ny, String(i + 1) + '.', { size: 11.6, fill: C.dimDark, weight: 700, family: FONT.mono });
      s += text(x + 31, ny, note, { size: 11.4, fill: C.ink2, family: FONT.cn, weight: 500 });
    });
    return { svg: s, h };
  }

  function brandIcon(cx, cy, color) {
    let s = '';
    // hex nut pictogram
    s += polygon(hexPoints(cx, cy, 26, 0), { fill: 'none', stroke: color, sw: 3.6 });
    s += circle(cx, cy, 7.5, { fill: 'none', stroke: color, sw: 3.6 });
    return s;
  }

  /* GB/T 10609.1-2008 标题栏（与齿轮箱图纸共用，置于图框右下角） */
  function titleBlock(design, scaleLabel) {
    const date = design.date || today();
    if (global.GBStandards) {
      return global.GBStandards.titleBlock({
        name: design.typeName + ' 零件简图',
        code: design.code, scale: scaleLabel || '1:1', sheetNo: 1, total: 1,
        material: design.materialLabel, finish: design.finishLabel,
        standard: design.std || 'GB/T', date: date,
        rev: design.rev || 'A', stage: 'S',
        design: '数字孪生', check: 'MES 校核', craft: '参数化设计', stdCheck: 'GB/T 校核', approve: 'NEXUS',
        unit: '紧固件 · 数字孪生设计中心'
      }, { theme: C });
    }
    return '';
  }

  /* ── sheet builder ─────────────────────────── */
  function niceScale(kFit) {
    const list = [0.1, 0.2, 0.25, 0.4, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12];
    let pick = list[0];
    for (let i = 0; i < list.length; i++) if (list[i] <= kFit + 1e-6) pick = list[i];
    return pick;
  }
  function scaleLabel(sc) {
    if (Math.abs(sc - 1) < 1e-6) return '1:1';
    if (sc > 1) return (Math.round(sc * 100) / 100) + ':1';
    return '1:' + (Math.round((1 / sc) * 100) / 100);
  }

  function buildSheet(design) {
    const p = design.params, m = design.metrics, t = p.type;
    const builder = BUILDERS[t];
    if (!builder) throw new Error('Unknown fastener type: ' + t);
    const geo = builder(p, m);

    let svg = defs() + frameSvg();

    // Header strip
    svg += text(64, 62, 'NEXUS FASTENER SERIES / ' + design.code, { size: 11, fill: C.dimDark, weight: 700, family: FONT.mono, ls: 1.4 });
    svg += text(64, 98, design.typeName + ' · 参数化零件简图', { size: 30, fill: C.ink, weight: 700, family: FONT.cn });
    svg += text(64, 128, design.designation, { size: 15.5, fill: C.ink2, weight: 600, family: FONT.cn });
    svg += text(1628, 70, design.code, { size: 19, fill: C.dimDark, weight: 700, anchor: 'end', family: FONT.mono, ls: 0.6 });
    svg += text(1628, 96, design.std, { size: 13, fill: C.ink3, weight: 600, anchor: 'end', family: FONT.mono, ls: 0.4 });
    svg += line(64, 142, 1628, 142, { color: '#c7d8de', w: 1.5 });

    // Elevation viewport
    const ev = { x: 64, y: 156, w: 836, h: 756 };
    svg += rect(ev.x, ev.y, ev.w, ev.h, { fill: '#ffffff', stroke: '#d5e2e7', sw: 1.2, rx: 2 });
    svg += rect(ev.x, ev.y, ev.w, 34, { fill: '#edf4f6' });
    svg += rect(ev.x, ev.y, 5, 34, { fill: C.dim });
    svg += text(ev.x + 18, ev.y + 18, t === 'bolt' || t === 'socket' ? '主视图 ELEVATION' : (t === 'nut' || t === 'washer' ? '剖视图 SECTION A–A' : '主视图 ELEVATION'), { size: 14.5, fill: C.ink, weight: 700, middle: true, family: FONT.cn });
    svg += text(ev.x + ev.w - 14, ev.y + 18, '单位 mm · 未注倒角 C0.5', { size: 11, fill: C.ink3, anchor: 'end', middle: true, family: FONT.cn });

    const partW = geo.xmax - geo.xmin, partH = geo.ymax - geo.ymin;
    const kFit = Math.min((ev.w - 250) / partW, (ev.h - 210) / partH);
    const sc = niceScale(kFit / 4);
    const k = sc * 4;
    const cx = ev.x + ev.w / 2 - 14;
    const cy = ev.y + 34 + (ev.h - 34) / 2 - 6;
    const ox = cx - ((geo.xmin + geo.xmax) / 2) * k;
    const oy = cy - ((geo.ymin + geo.ymax) / 2) * k;
    const X = (mm) => ox + mm * k;
    const Y = (mm) => oy + mm * k;
    svg += geo.draw(X, Y, k);
    svg += geo.dims(X, Y, k);

    // End view card
    const endCard = { x: 1100, y: 156, w: 528, h: 232 };
    svg += rect(endCard.x, endCard.y, endCard.w, endCard.h, { fill: '#ffffff', stroke: '#d5e2e7', sw: 1.2, rx: 2 });
    svg += rect(endCard.x, endCard.y, endCard.w, 34, { fill: '#edf4f6' });
    svg += rect(endCard.x, endCard.y, 5, 34, { fill: C.dim });
    svg += text(endCard.x + 18, endCard.y + 18, '端视图 END VIEW', { size: 14.5, fill: C.ink, weight: 700, middle: true, family: FONT.cn });
    svg += text(endCard.x + endCard.w - 14, endCard.y + 18, t === 'washer' ? '支承面' : (t === 'socket' ? '内六角' : '轴向投影'), { size: 11, fill: C.ink3, anchor: 'end', middle: true, family: FONT.cn });
    const endR = endMaxRadius(p, m);
    const kEnd = Math.min((endCard.w - 150) / (2 * endR), (endCard.h - 130) / (2 * endR), 22, Math.max(5, k * 2.4));
    const endCx = endCard.x + endCard.w / 2 + 8, endCy = endCard.y + 34 + (endCard.h - 34) / 2 - 10;
    const endDraw = drawEndView(p, m, endCx, endCy, kEnd);
    svg += endDraw.svg + endDraw.dims;

    // Parameter table
    const rows = design.tableRows || [];
    const tb = tableBlock({
      x: 1100, y: 398, w: 528, title: '主要参数 DESIGN DATA', tag: design.code,
      cols: [{ label: '项目 ITEM', w: 230 }, { label: '数值 VALUE', w: 170, align: 'center' }, { label: '单位 UNIT', w: 128, align: 'center' }],
      rows, rowH: 21.5, fs: 12.8, headFs: 11.4, titleH: 28, headH: 24
    });
    svg += tb.svg;

    // Notes (kept above the GB/T 10609.1 title block)
    const nb = notesBlock(1100, 398 + tb.h + 10, 528, design.notes || [], 916);
    svg += nb.svg;

    // Title block
    svg += titleBlock(design, scaleLabel(sc));

    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(design.typeName + ' 参数化工程简图') + '">' + svg + '</svg>';
  }

  function fileBase(design) {
    const p = design.params || {};
    const code = design.code || ('FST-' + (p.type || 'part').toUpperCase());
    return code.replace(/[^A-Za-z0-9\-]/g, '') + '_' + (p.type || 'part') + (design.fileSuffix ? '_' + design.fileSuffix : '');
  }

  function exportDxf(design) {
    if (!global.DxfExport) throw new Error('DXF 导出模块未加载');
    const svg = buildSheet(design);
    return global.DxfExport.fromSvg(svg, { withStats: true });
  }

  global.FastenerDrawing = {
    buildSheet,
    exportDxf,
    fileBase,
    defaultDate: today,
    standards: {
      frame: 'GB/T 14689-2008', titleBlock: 'GB/T 10609.1-2008',
      threads: 'GB/T 193 / 196', tolerance: 'GB/T 3103.1 / 3103.3'
    }
  };
})(typeof window !== 'undefined' ? window : this);
