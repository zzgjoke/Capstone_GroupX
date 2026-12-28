/* ============================================================
   NEXUS GEARWORKS · GB/T Drawing Frame & Title Block
   ------------------------------------------------------------
   * GB/T 14689-2008  A3 420 × 297 mm 图幅（不留装订边 e = 10 mm）
   * GB/T 10609.1-2008 标题栏（180 × 56 mm，置于图框右下角）
   * 输出与既有 4 px/mm SVG 坐标系一致（1680 × 1188），
     供 drawing.js / fastener-drawing.js 共用，并可经 dxf-export.js
     原样转换为 AutoCAD R2007 DXF。
   ============================================================ */
(function (global) {
  'use strict';

  const A3 = { widthMm: 420, heightMm: 297, width: 1680, height: 1188, pxPerMm: 4 };
  const FRAME = { x: 40, y: 40, w: 1600, h: 1108, right: 1640, bottom: 1148 };
  const TITLE = { x: 920, y: 924, w: 720, h: 224, leftW: 280, rightW: 440 };

  const FONT = {
    cn: "'Microsoft YaHei', 'PingFang SC', 'Noto Sans SC', 'SimHei', sans-serif",
    num: "'Bahnschrift', 'DIN Alternate', 'Segoe UI', 'Microsoft YaHei', Arial, sans-serif",
    mono: "'Cascadia Mono', 'Consolas', 'Courier New', 'Microsoft YaHei', monospace"
  };

  const DEFAULT_THEME = {
    paper: '#f5f8f9', white: '#ffffff',
    ink: '#122b35', ink2: '#33515c', ink3: '#65818b', line: '#1a333d',
    dim: '#0b7a93', dimDark: '#075a6c', navy: '#0c2530', cyan: '#5fe7f6',
    soft: '#edf4f6', soft2: '#e1edf0', soft3: '#f6fafb'
  };

  function esc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function num(v) { const r = Math.round(Number(v) * 100) / 100; return Object.is(r, -0) ? 0 : r; }
  function attrs(o) {
    let s = '';
    for (const k in o) {
      if (o[k] === undefined || o[k] === null || o[k] === '') continue;
      s += ' ' + k + '="' + esc(typeof o[k] === 'number' ? num(o[k]) : o[k]) + '"';
    }
    return s;
  }
  function line(x1, y1, x2, y2, o) {
    o = o || {};
    return '<line' + attrs({
      x1: num(x1), y1: num(y1), x2: num(x2), y2: num(y2),
      stroke: o.color || DEFAULT_THEME.line, 'stroke-width': o.w === undefined ? 1.2 : o.w,
      'stroke-dasharray': o.dash, 'stroke-linecap': o.cap || 'butt', 'data-layer': o.layer || 'TITLE'
    }) + '/>';
  }
  function rect(x, y, w, h, o) {
    o = o || {};
    return '<rect' + attrs({
      x: num(x), y: num(y), width: num(w), height: num(h), rx: o.rx,
      fill: o.fill === undefined ? 'none' : o.fill, stroke: o.stroke, 'stroke-width': o.sw,
      'data-layer': o.layer || 'TITLE'
    }) + '/>';
  }
  function text(x, y, str, o) {
    o = o || {};
    return '<text' + attrs({
      x: num(x), y: num(y), fill: o.fill || DEFAULT_THEME.ink, 'font-size': o.size || 12,
      'font-family': o.family || FONT.cn, 'font-weight': o.weight || 500,
      'text-anchor': o.anchor || 'start', 'dominant-baseline': o.middle ? 'central' : undefined,
      'letter-spacing': o.ls,
      transform: o.rotate !== undefined ? 'rotate(' + o.rotate + ' ' + num(x) + ' ' + num(y) + ')' : o.transform,
      'data-layer': o.layer || 'TITLE'
    }) + '>' + esc(str) + '</text>';
  }

  /* ── GB/T 14689 A3 sheet frame ─────────────── */
  function frameSvg(opts) {
    opts = opts || {};
    const C = Object.assign({}, DEFAULT_THEME, opts.theme || {});
    const grid = opts.grid || 'url(#grid)';
    const f = FRAME;
    let s = '';
    s += '<rect x="0" y="0" width="' + A3.width + '" height="' + A3.height + '" fill="' + C.paper + '"/>';
    // subtle 50 mm construction grid inside the drawing frame (decorative, not a cutting line)
    s += '<rect x="' + f.x + '" y="' + f.y + '" width="' + f.w + '" height="' + f.h + '" fill="' + grid + '" opacity="0.55"/>';
    // inner frame: thick continuous line (b ≈ 0.7 mm)
    s += '<rect x="' + f.x + '" y="' + f.y + '" width="' + f.w + '" height="' + f.h + '" fill="none" stroke="' + C.ink + '" stroke-width="3.2" data-layer="FRAME"/>';

    // zone reference grid: 8 columns × 6 rows in the 10 mm margins
    const cols = 8, rows = 6;
    const colW = f.w / cols, rowH = f.h / rows;
    for (let i = 0; i < cols; i++) {
      const cx = f.x + colW * (i + 0.5);
      s += text(cx, 25, String(i + 1), { size: 10.5, fill: C.ink3, anchor: 'middle', weight: 600, layer: 'FRAME' });
      s += text(cx, 1165, String(i + 1), { size: 10.5, fill: C.ink3, anchor: 'middle', weight: 600, layer: 'FRAME' });
      if (i > 0) {
        const x = f.x + colW * i;
        s += line(x, f.y, x, f.y - 8, { color: C.ink3, w: 1.0, layer: 'FRAME' });
        s += line(x, f.bottom, x, f.bottom + 8, { color: C.ink3, w: 1.0, layer: 'FRAME' });
      }
    }
    for (let i = 0; i < rows; i++) {
      const cy = f.y + rowH * (i + 0.5);
      const ch = String.fromCharCode(65 + i);
      s += text(20, cy, ch, { size: 10.5, fill: C.ink3, anchor: 'middle', weight: 600, middle: true, rotate: -90, layer: 'FRAME' });
      s += text(1660, cy, ch, { size: 10.5, fill: C.ink3, anchor: 'middle', weight: 600, middle: true, rotate: 90, layer: 'FRAME' });
      if (i > 0) {
        const y = f.y + rowH * i;
        s += line(f.x, y, f.x - 8, y, { color: C.ink3, w: 1.0, layer: 'FRAME' });
        s += line(f.right, y, f.right + 8, y, { color: C.ink3, w: 1.0, layer: 'FRAME' });
      }
    }
    // centring marks (对中符号), 5 mm long, starting at the frame line
    const mx = (f.x + f.right) / 2, my = (f.y + f.bottom) / 2;
    s += line(mx, f.y, mx, f.y + 20, { color: C.ink, w: 2.2, cap: 'square', layer: 'FRAME' });
    s += line(mx, f.bottom, mx, f.bottom - 20, { color: C.ink, w: 2.2, cap: 'square', layer: 'FRAME' });
    s += line(f.x, my, f.x + 20, my, { color: C.ink, w: 2.2, cap: 'square', layer: 'FRAME' });
    s += line(f.right, my, f.right - 20, my, { color: C.ink, w: 2.2, cap: 'square', layer: 'FRAME' });
    return s;
  }

  /* ── GB/T 10609.1 title block (180 × 56 mm) ── */
  function titleBlock(data, opts) {
    data = data || {};
    const C = Object.assign({}, DEFAULT_THEME, (opts && opts.theme) || {});
    const T = TITLE;
    const x = T.x, y = T.y, lw = T.leftW, rx = x + lw, rw = T.rightW;
    const date = data.date || '';
    let s = '';

    s += rect(x, y, T.w, T.h, { fill: C.white, stroke: C.ink, sw: 2.4, layer: 'TITLE' });

    /* left: revision strip + signature block + brand strip */
    // revision strip (标记 / 处数 / 分区 / 更改文件号 / 签名 / 日期)
    const rCols = [40, 40, 40, 70, 50, 40];
    const rLabels = ['标记', '处数', '分区', '更改文件号', '签名', '日期'];
    s += rect(x, y, lw, 28, { fill: C.soft, layer: 'TITLE' });
    let cx = x;
    for (let i = 0; i < rCols.length; i++) {
      if (i > 0) s += line(cx, y, cx, y + 28, { color: C.ink, w: 1.05, layer: 'TITLE' });
      s += text(cx + rCols[i] / 2, y + 14.5, rLabels[i], { size: 8.2, fill: C.ink2, weight: 700, anchor: 'middle', middle: true, layer: 'TITLE' });
      cx += rCols[i];
    }
    s += line(x, y + 28, x + lw, y + 28, { color: C.ink, w: 1.25, layer: 'TITLE' });

    // signature rows: 设计 / 审核 / 工艺 / 标准化 / 批准
    const sigRows = [
      ['设计', data.design || '数字孪生'],
      ['审核', data.check || 'MES 校核'],
      ['工艺', data.craft || '参数化设计'],
      ['标准化', data.stdCheck || 'GB/T 校核'],
      ['批准', data.approve || 'NEXUS']
    ];
    const sigTop = y + 28, sigH = 30;
    sigRows.forEach((row, i) => {
      const ry = sigTop + i * sigH;
      s += rect(x, ry, 52, sigH, { fill: C.soft3, layer: 'TITLE' });
      s += text(x + 26, ry + sigH / 2 + 0.5, row[0], { size: 11.2, fill: C.ink, weight: 700, anchor: 'middle', middle: true, layer: 'TITLE' });
      s += text(x + 60, ry + sigH / 2 + 0.5, row[1], { size: row[1].length > 5 ? 10.4 : 11.4, fill: C.ink2, weight: 600, middle: true, layer: 'TITLE' });
      s += text(x + 161, ry + sigH / 2 + 0.5, '日期', { size: 8.2, fill: C.ink3, weight: 600, anchor: 'middle', middle: true, layer: 'TITLE' });
      s += text(x + 238, ry + sigH / 2 + 0.5, date, { size: 10.2, fill: C.ink2, weight: 500, anchor: 'middle', middle: true, layer: 'TITLE' });
      s += line(x, ry, x + lw, ry, { color: C.ink, w: 1.0, layer: 'TITLE' });
    });
    // vertical rules inside signature rows
    [52, 150, 196].forEach((dx) => s += line(x + dx, sigTop, x + dx, sigTop + sigRows.length * sigH, { color: C.ink, w: 1.0, layer: 'TITLE' }));

    // bottom brand strip
    const by = sigTop + sigRows.length * sigH;
    const bh = T.h - (by - y);
    s += rect(x, by, lw, bh, { fill: C.navy, stroke: C.ink, sw: 1.25, layer: 'TITLE' });
    s += text(x + 12, by + 18, 'NEXUS GEARWORKS', { size: 14.2, fill: '#ffffff', weight: 700, ls: 1.2, family: FONT.num, layer: 'TITLE' });
    s += text(x + 12, by + 35, data.unit || '数字孪生设计中心 · 精密传动', { size: 9.6, fill: C.cyan, weight: 500, family: FONT.cn, layer: 'TITLE' });
    s += text(x + lw - 10, by + 35, 'GB/T 10609.1', { size: 8.0, fill: '#8ed6e2', anchor: 'end', family: FONT.mono, layer: 'TITLE' });

    // left/right divider
    s += line(rx, y, rx, y + T.h, { color: C.ink, w: 1.7, layer: 'TITLE' });

    /* right: title, code, scale, sheet, material, finish, standard, revision..., unit */
    const cell = (cx, cy, cw, ch, label, value, opt) => {
      opt = opt || {};
      if (opt.fill) s += rect(cx, cy, cw, ch, { fill: opt.fill, layer: 'TITLE' });
      if (label) s += text(cx + 10, cy + 12.5, label, { size: opt.labelFs || 8.4, fill: C.ink3, weight: 700, ls: 0.45, family: FONT.mono, layer: 'TITLE' });
      const lift = opt.middle ? ch / 2 + 0.5 : ch - 9;
      s += text(cx + 11, cy + lift, value == null ? '' : value, {
        size: opt.fs || 13.5, fill: opt.color || C.ink, weight: opt.weight || 600,
        family: opt.family || FONT.num, layer: 'TITLE'
      });
    };

    // 1) drawing name 64 px
    s += rect(rx, y, rw, 64, { fill: C.white, layer: 'TITLE' });
    s += text(rx + 11, y + 14, '图样名称 TITLE', { size: 8.6, fill: C.ink3, weight: 700, ls: 0.55, family: FONT.mono, layer: 'TITLE' });
    const nm = String(data.name || data.title || '');
    const nameFs = nm.length > 17 ? 18.0 : (nm.length > 13 ? 20.0 : (nm.length > 9 ? 21.5 : 23.5));
    s += text(rx + 12, y + 49, nm, { size: nameFs, fill: C.ink, weight: 700, family: FONT.cn, layer: 'TITLE' });
    s += line(rx, y + 64, rx + rw, y + 64, { color: C.ink, w: 1.4, layer: 'TITLE' });

    // 2) code | scale | sheet  38 px
    let ry = y + 64;
    cell(rx, ry, 248, 38, '图号 DWG NO.', data.code || '', { fs: 15.2, fill: C.dimDark, weight: 700, family: FONT.mono });
    s += line(rx + 248, ry, rx + 248, ry + 38, { color: C.ink, w: 1.1, layer: 'TITLE' });
    cell(rx + 248, ry, 96, 38, '比例 SCALE', data.scale || '—', { fs: 14.5 });
    s += line(rx + 344, ry, rx + 344, ry + 38, { color: C.ink, w: 1.1, layer: 'TITLE' });
    cell(rx + 344, ry, 96, 38, '张次 SHEET', (data.sheetNo != null ? data.sheetNo : '1') + ' / ' + (data.total != null ? data.total : '1'), { fs: 14.2 });
    s += line(rx, ry + 38, rx + rw, ry + 38, { color: C.ink, w: 1.3, layer: 'TITLE' });

    // 3) material | finish  36 px
    ry += 38;
    cell(rx, ry, 230, 36, '材料 MATERIAL', data.material || '—', { fs: 12.6, family: FONT.cn });
    s += line(rx + 230, ry, rx + 230, ry + 36, { color: C.ink, w: 1.1, layer: 'TITLE' });
    cell(rx + 230, ry, 210, 36, '表面处理 FINISH', data.finish || '—', { fs: 12.4, family: FONT.cn });
    s += line(rx, ry + 36, rx + rw, ry + 36, { color: C.ink, w: 1.3, layer: 'TITLE' });

    // 4) standard  36 px
    ry += 36;
    const std = String(data.standard || 'GB/T');
    cell(rx, ry, rw, 36, '标准依据 STANDARD', std, { fs: std.length > 46 ? 9.8 : (std.length > 36 ? 10.6 : 11.6), family: FONT.cn });
    s += line(rx, ry + 36, rx + rw, ry + 36, { color: C.ink, w: 1.3, layer: 'TITLE' });

    // 5) rev | stage | weight | date  24 px
    ry += 36;
    s += rect(rx, ry, rw, 24, { fill: C.soft3, layer: 'TITLE' });
    const meta = [
      [0, 76, '版本 REV.', data.rev || 'A'],
      [76, 76, '阶段标记', data.stage || 'S'],
      [152, 108, '重量 kg', data.weight != null && data.weight !== '' ? data.weight : '—'],
      [260, 180, '日期 DATE', date]
    ];
    meta.forEach((m, i) => {
      const mx0 = rx + m[0];
      if (i > 0) s += line(mx0, ry, mx0, ry + 24, { color: C.ink, w: 1.0, layer: 'TITLE' });
      s += text(mx0 + 9, ry + 9.5, m[2], { size: 7.3, fill: C.ink3, weight: 700, family: FONT.mono, layer: 'TITLE' });
      s += text(mx0 + 9, ry + 20, String(m[3]), { size: 10.6, fill: C.ink, weight: 600, family: FONT.num, layer: 'TITLE' });
    });
    s += line(rx, ry + 24, rx + rw, ry + 24, { color: C.ink, w: 1.3, layer: 'TITLE' });

    // 6) unit / owner  26 px
    ry += 24;
    s += rect(rx, ry, rw, 26, { fill: C.white, layer: 'TITLE' });
    s += text(rx + 11, ry + 16.5, data.owner || (data.unit || '数字孪生设计中心') + ' · NEXUS GEARWORKS', { size: 10.8, fill: C.ink2, weight: 600, family: FONT.cn, layer: 'TITLE' });

    // internal vertical / outer border reinforcement
    s += line(x, y, x + T.w, y, { color: C.ink, w: 2.4, layer: 'TITLE' });
    s += line(x, y + T.h, x + T.w, y + T.h, { color: C.ink, w: 2.4, layer: 'TITLE' });
    s += line(x, y, x, y + T.h, { color: C.ink, w: 2.4, layer: 'TITLE' });
    s += line(x + T.w, y, x + T.w, y + T.h, { color: C.ink, w: 2.4, layer: 'TITLE' });
    return s;
  }

  global.GBStandards = {
    A3: A3, FRAME: FRAME, TITLE: TITLE, FONT: FONT,
    frameSvg: frameSvg,
    titleBlock: titleBlock,
    standards: {
      frame: 'GB/T 14689-2008',
      titleBlock: 'GB/T 10609.1-2008',
      sheetSize: 'A3 420 × 297 mm',
      projection: '第一角画法'
    }
  };
})(typeof window !== 'undefined' ? window : this);
