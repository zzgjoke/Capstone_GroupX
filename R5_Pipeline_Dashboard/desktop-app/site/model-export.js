/* ============================================================
   NEXUS GEARWORKS · 3D Model Export & Studio Render
   ------------------------------------------------------------
   A. AutoCAD 3D DXF (R2007 / AC1021, ASCII, 1:1 mm)
      - Extracts every visible triangle mesh from a Three.js
        scene graph (gearbox 3D preview / fastener 3D model) and
        converts it to AutoCAD WCS (Z-up, millimetres).
      - Writes 3DFACE entities grouped into named layers with
        ACI + true colour, an isometric *Active VPORT, model
        extents and INSUNITS = 4.
      - In AutoCAD switch Visual Style to 真实 / 概念 / 着色 to see
        the shaded model; true colours are stored per face.
   B. Studio render (2400 × 1800 PNG)
      - Procedural backdrop, PMREM studio environment for metal
        reflections, soft contact shadow, high-resolution capture
        and a branded 2D render sheet.
   ============================================================ */
(function (global) {
  'use strict';

  const VERSION = 'R2007 / AC1021';
  const RENDER_W = 2400;
  const RENDER_H = 1800;

  /* ── numeric / colour helpers ─────────────────── */
  function fmt(v) {
    if (!isFinite(v)) return '0.000';
    const r = Math.round(v * 1000) / 1000;
    return (Object.is(r, -0) ? 0 : r).toFixed(3);
  }
  function fix(v) { return isFinite(v) ? Math.round(v * 100) / 100 : 0; }
  function hexToRgb(hex) {
    const n = (Number(hex) || 0) & 0xffffff;
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  function rgbInt(hex) { return (Number(hex) || 0) & 0xffffff; }
  function layerName(name, fallback) {
    const s = String(name == null ? '' : name).toUpperCase().replace(/[^A-Z0-9_\-]/g, '_').replace(/^_+/, '');
    return (s || fallback || 'MODEL').slice(0, 31);
  }
  const ACI_PALETTE = [
    [1, 0xff3b30], [2, 0xffcc00], [3, 0x34c759], [4, 0x00c7d4], [5, 0x2f6bff],
    [6, 0xaf52de], [7, 0xf2f5f7], [8, 0x8e9aa3], [9, 0x5a6570], [30, 0xff9f0a]
  ];
  function aciForHex(hex) {
    const c = hexToRgb(hex);
    let best = 7, bestD = Infinity;
    for (let i = 0; i < ACI_PALETTE.length; i++) {
      const p = hexToRgb(ACI_PALETTE[i][1]);
      const d = Math.pow(c.r - p.r, 2) + Math.pow(c.g - p.g, 2) + Math.pow(c.b - p.b, 2);
      if (d < bestD) { bestD = d; best = ACI_PALETTE[i][0]; }
    }
    return best;
  }

  /* ── Three.js scene graph → triangles (AutoCAD WCS, mm) ── */
  /*  Three.js (x, y, z) → CAD (X = x, Y = -z, Z = y), a proper
      rotation so the model stands upright with Z up and winding
      order is preserved. Result is centred in X/Y with min Z = 0. */
  function fromThree(root, opts) {
    opts = opts || {};
    if (!root || typeof root.traverse !== 'function') throw new Error('无效的三维模型对象');
    const scale = opts.scale > 0 ? opts.scale : 1;
    const minOpacity = opts.minOpacity != null ? opts.minOpacity : 0.55;
    const defaultLayer = String(opts.defaultLayer || 'MODEL').toUpperCase();
    const layers = {};
    const faces = [];
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    root.updateMatrixWorld(true);
    root.traverse(function (o) {
      if (!o || !o.isMesh || o.isLine || o.isLineSegments || o.isSprite || o.isPoints) return;
      if (o.userData && o.userData.cadSkip) return;
      const mat = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!mat || mat.visible === false) return;
      const opacity = mat.opacity == null ? 1 : mat.opacity;
      if (opacity < minOpacity) return; // glass / glow helpers are not solid CAD geometry
      const geo = o.geometry;
      const pos = geo && geo.attributes && geo.attributes.position;
      if (!pos) return;
      const layer = layerName((o.userData && o.userData.cadLayer) || defaultLayer, 'MODEL');
      let colorHex = 0xc7dadd;
      if (mat.color && typeof mat.color.getHex === 'function') colorHex = mat.color.getHex();
      if (o.userData && o.userData.cadColor != null) colorHex = o.userData.cadColor;
      let rec = layers[layer];
      if (!rec) {
        rec = layers[layer] = { name: layer, colorHex: colorHex, rgb: hexToRgb(colorHex), aci: aciForHex(colorHex), faces: 0 };
      }
      const e = o.matrixWorld.elements;
      const idx = geo.index;
      const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
      for (let t = 0; t < triCount; t++) {
        const i0 = idx ? idx.getX(t * 3) : t * 3;
        const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
        const x0 = pos.getX(i0), y0 = pos.getY(i0), z0 = pos.getZ(i0);
        const x1 = pos.getX(i1), y1 = pos.getY(i1), z1 = pos.getZ(i1);
        const x2 = pos.getX(i2), y2 = pos.getY(i2), z2 = pos.getZ(i2);
        // world matrix + axis mapping (x, y, z) → (X, -Z? ) ; CAD X = wx, Y = -wz, Z = wy, then × scale
        const ax = (e[0] * x0 + e[4] * y0 + e[8] * z0 + e[12]) * scale;
        const ay = -(e[2] * x0 + e[6] * y0 + e[10] * z0 + e[14]) * scale;
        const az = (e[1] * x0 + e[5] * y0 + e[9] * z0 + e[13]) * scale;
        const bx = (e[0] * x1 + e[4] * y1 + e[8] * z1 + e[12]) * scale;
        const by = -(e[2] * x1 + e[6] * y1 + e[10] * z1 + e[14]) * scale;
        const bz = (e[1] * x1 + e[5] * y1 + e[9] * z1 + e[13]) * scale;
        const cx = (e[0] * x2 + e[4] * y2 + e[8] * z2 + e[12]) * scale;
        const cy = -(e[2] * x2 + e[6] * y2 + e[10] * z2 + e[14]) * scale;
        const cz = (e[1] * x2 + e[5] * y2 + e[9] * z2 + e[13]) * scale;
        // skip degenerate triangles
        const ux = bx - ax, uy = by - ay, uz = bz - az;
        const vx = cx - ax, vy = cy - ay, vz = cz - az;
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        if (nx * nx + ny * ny + nz * nz < 1e-12) continue;
        faces.push({ layer: layer, color: colorHex, v: [ax, ay, az, bx, by, bz, cx, cy, cz] });
        rec.faces++;
        if (ax < minX) minX = ax; if (ax > maxX) maxX = ax;
        if (ay < minY) minY = ay; if (ay > maxY) maxY = ay;
        if (az < minZ) minZ = az; if (az > maxZ) maxZ = az;
        if (bx < minX) minX = bx; if (bx > maxX) maxX = bx;
        if (by < minY) minY = by; if (by > maxY) maxY = by;
        if (bz < minZ) minZ = bz; if (bz > maxZ) maxZ = bz;
        if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
        if (cz < minZ) minZ = cz; if (cz > maxZ) maxZ = cz;
      }
    });
    if (!faces.length) throw new Error('当前三维模型没有可导出的实体网格');

    const ox = (minX + maxX) / 2, oy = (minY + maxY) / 2, oz = minZ;
    for (let i = 0; i < faces.length; i++) {
      const v = faces[i].v;
      for (let k = 0; k < 9; k += 3) {
        v[k] -= ox; v[k + 1] -= oy; v[k + 2] -= oz;
      }
    }
    // faces are already centred in X/Y (0,0) with base at Z = 0
    const hx = (maxX - minX) / 2, hy = (maxY - minY) / 2, hz = maxZ - minZ;
    const bounds = {
      min: [fix(-hx), fix(-hy), 0],
      max: [fix(hx), fix(hy), fix(hz)],
      size: [fix(hx * 2), fix(hy * 2), fix(hz)],
      center: [0, 0, fix(hz / 2)],
      offsetApplied: [fix(ox), fix(oy), fix(oz)]
    };
    return { faces: faces, layers: layers, bounds: bounds };
  }

  /* ── 3D DXF writer (AC1021, 3DFACE) ──────────── */
  function toDxf(model, opts) {
    opts = opts || {};
    if (!model || !model.faces || !model.faces.length) throw new Error('三维模型为空');
    const out = [];
    const g = function (code, val) { out.push(String(code)); out.push(String(val)); };
    const rec = function (arr) { for (let i = 0; i < arr.length; i += 2) g(arr[i], arr[i + 1]); };
    const faces = model.faces;
    const layerNames = Object.keys(model.layers);
    const bounds = model.bounds;
    const size = bounds.size;
    const cx = bounds.center[0], cy = bounds.center[1], cz = bounds.center[2];

    // Isometric SE view that frames the whole model on open
    const isoW = (size[0] + size[1]) * 0.7071;
    const isoH = size[2] * 0.8165 + (size[0] + size[1]) * 0.4082;
    const viewH = Math.max(isoH, isoW / 1.6) * 1.28;
    const viewAspect = 1.6;

    let handle = 0x100;
    const handSeed = Math.max(0xFFFF, handle + faces.length + 0x100).toString(16).toUpperCase();
    const nextHandle = function () { const h = handle.toString(16).toUpperCase(); handle += 1; return h; };

    /* HEADER */
    g(0, 'SECTION'); g(2, 'HEADER');
    rec([9, '$ACADVER', 1, 'AC1021']);
    rec([9, '$DWGCODEPAGE', 3, 'ANSI_1252']);
    rec([9, '$HANDSEED', 5, handSeed]);
    rec([9, '$INSBASE', 10, '0.0', 20, '0.0', 30, '0.0']);
    rec([9, '$EXTMIN', 10, fmt(bounds.min[0]), 20, fmt(bounds.min[1]), 30, fmt(bounds.min[2])]);
    rec([9, '$EXTMAX', 10, fmt(bounds.max[0]), 20, fmt(bounds.max[1]), 30, fmt(bounds.max[2])]);
    rec([9, '$LIMMIN', 10, fmt(bounds.min[0]), 20, fmt(bounds.min[1])]);
    rec([9, '$LIMMAX', 10, fmt(bounds.max[0]), 20, fmt(bounds.max[1])]);
    rec([9, '$INSUNITS', 70, '4']);
    rec([9, '$MEASUREMENT', 70, '1']);
    rec([9, '$LTSCALE', 40, '1.0']);
    rec([9, '$CLAYER', 8, '0']);
    g(0, 'ENDSEC');

    g(0, 'SECTION'); g(2, 'CLASSES'); g(0, 'ENDSEC');

    /* TABLES */
    g(0, 'SECTION'); g(2, 'TABLES');
    // VPORT — opens on a SE isometric 3D view
    rec([0, 'TABLE', 2, 'VPORT', 5, '8', 330, '0', 100, 'AcDbSymbolTable', 70, '1']);
    rec([0, 'VPORT', 5, '20', 330, '8', 100, 'AcDbSymbolTableRecord', 100, 'AcDbViewportTableRecord', 2, '*Active', 70, '0',
      10, '0.0', 20, '0.0', 11, '1.0', 21, '1.0',
      12, '0.0', 22, '0.0', 13, '0.0', 23, '0.0',
      14, '10.0', 24, '10.0', 15, '10.0', 25, '10.0',
      16, '1.0', 26, '-1.0', 36, '1.0',
      17, fmt(cx), 27, fmt(cy), 37, fmt(cz),
      40, fmt(viewH), 41, fmt(viewAspect), 42, '50.0', 43, '0.0', 44, '0.0', 50, '0.0', 51, '0.0',
      71, '0', 72, '1000', 73, '1', 74, '3', 75, '0', 76, '0', 77, '0', 78, '0',
      281, '0', 65, '0', 110, '0.0', 120, '0.0', 130, '0.0',
      111, '1.0', 121, '0.0', 131, '0.0', 112, '0.0', 122, '1.0', 132, '0.0', 79, '0', 146, '0.0']);
    g(0, 'ENDTAB');

    // LTYPE
    const lts = [['ByBlock', ''], ['ByLayer', ''], ['Continuous', 'Solid line']];
    rec([0, 'TABLE', 2, 'LTYPE', 5, '2', 330, '0', 100, 'AcDbSymbolTable', 70, String(lts.length)]);
    lts.forEach(function (lt, i) {
      rec([0, 'LTYPE', 5, (0x40 + i).toString(16).toUpperCase(), 330, '2', 100, 'AcDbSymbolTableRecord', 100, 'AcDbLinetypeTableRecord',
        2, lt[0], 70, '0', 3, lt[1], 72, '65', 73, '0', 40, '0.0']);
    });
    g(0, 'ENDTAB');

    // LAYER — one layer per component, ACI + true colour
    const layerDefs = [{ name: '0', aci: 7, rgb: 0xffffff }].concat(layerNames.map(function (n) {
      const L = model.layers[n];
      return { name: n, aci: L.aci, rgb: rgbInt(L.colorHex) };
    }));
    rec([0, 'TABLE', 2, 'LAYER', 5, '1', 330, '0', 100, 'AcDbSymbolTable', 70, String(layerDefs.length)]);
    layerDefs.forEach(function (ld, i) {
      rec([0, 'LAYER', 5, (0x50 + i).toString(16).toUpperCase(), 330, '1', 100, 'AcDbSymbolTableRecord', 100, 'AcDbLayerTableRecord',
        2, ld.name, 70, '0', 62, String(ld.aci), 420, String(ld.rgb), 6, 'Continuous', 370, '25', 390, '13']);
    });
    g(0, 'ENDTAB');

    // STYLE
    rec([0, 'TABLE', 2, 'STYLE', 5, '5', 330, '0', 100, 'AcDbSymbolTable', 70, '1']);
    rec([0, 'STYLE', 5, '60', 330, '5', 100, 'AcDbSymbolTableRecord', 100, 'AcDbTextStyleTableRecord',
      2, 'Standard', 70, '0', 40, '0.0', 41, '1.0', 50, '0.0', 71, '0', 42, '2.5', 3, 'txt', 4, '']);
    g(0, 'ENDTAB');

    // VIEW / UCS empty
    [['VIEW', '7'], ['UCS', '6']].forEach(function (t) {
      rec([0, 'TABLE', 2, t[0], 5, t[1], 330, '0', 100, 'AcDbSymbolTable', 70, '0', 0, 'ENDTAB']);
    });

    // APPID
    rec([0, 'TABLE', 2, 'APPID', 5, '3', 330, '0', 100, 'AcDbSymbolTable', 70, '1']);
    rec([0, 'APPID', 5, '70', 330, '3', 100, 'AcDbSymbolTableRecord', 100, 'AcDbRegAppTableRecord', 2, 'ACAD', 70, '0']);
    g(0, 'ENDTAB');

    // DIMSTYLE
    rec([0, 'TABLE', 2, 'DIMSTYLE', 5, '4', 330, '0', 100, 'AcDbSymbolTable', 70, '1', 100, 'AcDbDimStyleTable']);
    rec([0, 'DIMSTYLE', 105, '71', 330, '4', 100, 'AcDbSymbolTableRecord', 100, 'AcDbDimStyleTableRecord', 2, 'Standard', 70, '0',
      40, '1.0', 41, '2.5', 42, '0.625', 43, '3.75', 44, '1.25', 140, '2.5', 141, '2.5', 147, '0.625', 271, '2', 340, '13']);
    g(0, 'ENDTAB');

    // BLOCK_RECORD
    rec([0, 'TABLE', 2, 'BLOCK_RECORD', 5, '9', 330, '0', 100, 'AcDbSymbolTable', 70, '2']);
    [['*Model_Space', '17', '1A'], ['*Paper_Space', '1B', '1E']].forEach(function (br) {
      rec([0, 'BLOCK_RECORD', 5, br[1], 330, '9', 100, 'AcDbSymbolTableRecord', 100, 'AcDbBlockTableRecord',
        2, br[0], 340, br[2], 70, '0', 280, '1', 281, '0']);
    });
    g(0, 'ENDTAB');
    g(0, 'ENDSEC');

    /* BLOCKS */
    g(0, 'SECTION'); g(2, 'BLOCKS');
    [['*Model_Space', '18', '19', '17'], ['*Paper_Space', '1C', '1D', '1B']].forEach(function (bl) {
      rec([0, 'BLOCK', 5, bl[1], 330, bl[3], 100, 'AcDbEntity', 8, '0', 100, 'AcDbBlockBegin', 2, bl[0], 70, '0',
        10, '0.0', 20, '0.0', 30, '0.0', 3, bl[0], 1, '']);
      rec([0, 'ENDBLK', 5, bl[2], 330, bl[3], 100, 'AcDbEntity', 8, '0', 100, 'AcDbBlockEnd']);
    });
    g(0, 'ENDSEC');

    /* ENTITIES — 3DFACE triangles (4th vertex repeats the 3rd) */
    g(0, 'SECTION'); g(2, 'ENTITIES');
    for (let i = 0; i < faces.length; i++) {
      const fc = faces[i];
      const v = fc.v;
      const h = nextHandle();
      rec([0, '3DFACE', 5, h, 330, '17', 100, 'AcDbEntity', 8, fc.layer, 420, String(rgbInt(fc.color)), 100, 'AcDbFace',
        10, fmt(v[0]), 20, fmt(v[1]), 30, fmt(v[2]),
        11, fmt(v[3]), 21, fmt(v[4]), 31, fmt(v[5]),
        12, fmt(v[6]), 22, fmt(v[7]), 32, fmt(v[8]),
        13, fmt(v[6]), 23, fmt(v[7]), 33, fmt(v[8])]);
    }
    g(0, 'ENDSEC');

    /* OBJECTS */
    g(0, 'SECTION'); g(2, 'OBJECTS');
    rec([0, 'DICTIONARY', 5, 'A', 330, '0', 100, 'AcDbDictionary', 281, '1', 3, 'ACAD_GROUP', 350, 'C', 3, 'ACAD_LAYOUT', 350, 'D']);
    rec([0, 'DICTIONARY', 5, 'C', 330, 'A', 100, 'AcDbDictionary', 281, '1']);
    rec([0, 'DICTIONARY', 5, 'D', 330, 'A', 100, 'AcDbDictionary', 281, '1', 3, 'Model', 350, '1A', 3, 'Layout1', 350, '1E']);
    [['Model', '1A', 'D', '17', '1024'], ['Layout1', '1E', 'D', '1B', '0']].forEach(function (ly) {
      rec([0, 'LAYOUT', 5, ly[1], 330, ly[2], 100, 'AcDbPlotSettings', 1, '', 4, 'A3', 6, '', 40, '7.5', 41, '20.0', 42, '7.5', 43, '20.0',
        44, '420.0', 45, '297.0', 46, '0.0', 47, '0.0', 48, '0.0', 49, '0.0', 140, '0.0', 141, '0.0', 142, '1.0', 143, '1.0',
        70, ly[4], 72, '1', 73, '0', 74, '5', 7, '', 75, '16', 76, '0', 77, '2', 78, '300', 147, '1.0', 148, '0.0', 149, '0.0',
        100, 'AcDbLayout', 1, ly[0], 70, '1', 71, ly[0] === 'Model' ? '0' : '1',
        10, fmt(bounds.min[0]), 20, fmt(bounds.min[1]), 11, fmt(bounds.max[0]), 21, fmt(bounds.max[1]),
        12, '0.0', 22, '0.0', 32, '0.0', 14, '1e+20', 24, '1e+20', 34, '1e+20', 15, '-1e+20', 25, '-1e+20', 35, '-1e+20',
        146, '0.0', 13, '0.0', 23, '0.0', 33, '0.0', 16, '1.0', 26, '0.0', 36, '0.0', 17, '0.0', 27, '1.0', 37, '0.0', 76, '1', 330, ly[3]]);
    });
    g(0, 'ENDSEC');
    g(0, 'EOF');

    const layerStats = {};
    layerNames.forEach(function (n) { layerStats[n] = model.layers[n].faces; });
    const stats = {
      faces: faces.length,
      entities: faces.length,
      layers: layerNames,
      layerFaces: layerStats,
      units: 'mm',
      version: 'AC1021',
      bounds: bounds,
      title: opts.title || ''
    };
    return { dxf: out.join('\r\n') + '\r\n', stats: stats };
  }

  function buildDxf(root, opts) {
    opts = opts || {};
    const model = fromThree(root, opts);
    return toDxf(model, opts);
  }

  /* ── Studio render helpers (Three.js) ─────────── */
  function three() {
    const T = global.THREE;
    if (!T) throw new Error('Three.js 未加载');
    return T;
  }

  function makeBackdropTexture(variant) {
    const T = three();
    const c = document.createElement('canvas');
    c.width = 1280; c.height = 960;
    const ctx = c.getContext('2d');
    const W = c.width, H = c.height;
    const warm = variant === 'fastener';
    // deep studio base
    let g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, warm ? '#0c2630' : '#0a2531');
    g.addColorStop(0.5, '#071922');
    g.addColorStop(1, '#02090d');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // cool key spot upper-left / centre
    let rg = ctx.createRadialGradient(W * 0.42, H * 0.34, 8, W * 0.42, H * 0.34, W * 0.72);
    rg.addColorStop(0, warm ? 'rgba(96, 214, 238, 0.42)' : 'rgba(78, 196, 224, 0.38)');
    rg.addColorStop(0.42, 'rgba(28, 104, 126, 0.16)');
    rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
    // warm rim right
    rg = ctx.createRadialGradient(W * 0.84, H * 0.62, 8, W * 0.84, H * 0.62, W * 0.5);
    rg.addColorStop(0, 'rgba(255, 170, 86, 0.20)');
    rg.addColorStop(0.55, 'rgba(140, 80, 30, 0.07)');
    rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
    // floor pool
    rg = ctx.createRadialGradient(W * 0.5, H * 0.86, 10, W * 0.5, H * 0.86, W * 0.62);
    rg.addColorStop(0, 'rgba(56, 142, 164, 0.22)');
    rg.addColorStop(0.55, 'rgba(18, 62, 76, 0.08)');
    rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
    // faint blueprint grid lines (studio floor perspective feel)
    ctx.save();
    ctx.globalAlpha = 0.05; ctx.strokeStyle = '#7fe6ff'; ctx.lineWidth = 1;
    for (let y = H * 0.62; y < H; y += 46) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    for (let x = -W; x < W * 2; x += 92) {
      ctx.beginPath(); ctx.moveTo(W * 0.5 + (x - W * 0.5) * 0.35, H * 0.62); ctx.lineTo(x, H); ctx.stroke();
    }
    ctx.restore();
    // vignette
    const vg = ctx.createRadialGradient(W * 0.5, H * 0.48, H * 0.32, W * 0.5, H * 0.48, H * 0.98);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0, 4, 8, 0.55)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    const tex = new T.CanvasTexture(c);
    tex.encoding = T.sRGBEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  function makeEnvironment(renderer) {
    const T = three();
    const envScene = new T.Scene();
    // gradient dome
    const dc = document.createElement('canvas');
    dc.width = 512; dc.height = 256;
    const dctx = dc.getContext('2d');
    const dg = dctx.createLinearGradient(0, 0, 0, 256);
    dg.addColorStop(0, '#cfefff');
    dg.addColorStop(0.3, '#7fb9cc');
    dg.addColorStop(0.52, '#254d5b');
    dg.addColorStop(0.72, '#0a1a21');
    dg.addColorStop(1, '#03080b');
    dctx.fillStyle = dg; dctx.fillRect(0, 0, 512, 256);
    // warm glow band on one side of horizon
    const wg = dctx.createRadialGradient(430, 150, 4, 430, 150, 150);
    wg.addColorStop(0, 'rgba(255, 186, 110, 0.85)'); wg.addColorStop(1, 'rgba(255, 186, 110, 0)');
    dctx.fillStyle = wg; dctx.fillRect(0, 0, 512, 256);
    const domeTex = new T.CanvasTexture(dc);
    domeTex.encoding = T.sRGBEncoding;
    const dome = new T.Mesh(new T.SphereGeometry(60, 32, 20), new T.MeshBasicMaterial({ map: domeTex, side: T.BackSide }));
    envScene.add(dome);
    // studio softboxes
    const panel = function (col, mult, pos, sx, sy) {
      const mat = new T.MeshBasicMaterial({ color: new T.Color(col).multiplyScalar(mult), side: T.DoubleSide });
      const mesh = new T.Mesh(new T.PlaneGeometry(1, 1), mat);
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.scale.set(sx, sy, 1);
      mesh.lookAt(0, 0, 0);
      envScene.add(mesh);
    };
    panel(0xffffff, 3.2, [10, 22, 12], [26, 15]);
    panel(0x86e8ff, 2.2, [-22, 8, 4], [16, 20]);
    panel(0xffcf9a, 1.5, [0, -16, 16], [24, 9]);
    panel(0xffffff, 1.6, [0, 8, 26], [22, 12]);
    panel(0x45f0ff, 1.2, [16, 2, -22], [18, 10]);
    const pmrem = new T.PMREMGenerator(renderer);
    let rt;
    try {
      rt = pmrem.fromScene(envScene, 0.05, 0.1, 200);
    } finally {
      pmrem.dispose();
      dome.geometry.dispose(); dome.material.dispose(); domeTex.dispose();
    }
    return { texture: rt.texture, target: rt };
  }

  function makeShadowMesh() {
    const T = three();
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(128, 128, 4, 128, 128, 126);
    g.addColorStop(0, 'rgba(0,0,0,0.78)');
    g.addColorStop(0.32, 'rgba(0,0,0,0.5)');
    g.addColorStop(0.66, 'rgba(0,0,0,0.17)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
    const tex = new T.CanvasTexture(c);
    const mat = new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.92, toneMapped: false });
    const mesh = new T.Mesh(new T.PlaneGeometry(1, 1), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.renderOrder = -1;
    mesh.visible = false;
    mesh.userData.ownTexture = tex;
    return mesh;
  }

  function createStudio(renderer, opts) {
    opts = opts || {};
    const bgTex = makeBackdropTexture(opts.variant || 'gearbox');
    const env = makeEnvironment(renderer);
    const shadow = makeShadowMesh();
    return {
      variant: opts.variant || 'gearbox',
      bgTex: bgTex,
      envTex: env.texture,
      envTarget: env.target,
      shadow: shadow
    };
  }

  /* ── 2D render sheet composition ─────────────── */
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function composeRender(src, W, H, meta) {
    W = W || RENDER_W; H = H || RENDER_H;
    meta = meta || {};
    const out = document.createElement('canvas');
    out.width = W; out.height = H;
    const ctx = out.getContext('2d');
    ctx.drawImage(src, 0, 0, W, H);
    const s = W / RENDER_W; // layout scale relative to 2400 × 1800
    const FONT_SANS = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", "SimHei", sans-serif';
    const FONT_MONO = '"Cascadia Mono", "Consolas", "SFMono-Regular", "Menlo", monospace';

    // bottom legibility gradient for the caption block
    const bg = ctx.createLinearGradient(0, H - 360 * s, 0, H);
    bg.addColorStop(0, 'rgba(2, 9, 13, 0)');
    bg.addColorStop(0.55, 'rgba(2, 9, 13, 0.62)');
    bg.addColorStop(1, 'rgba(2, 9, 13, 0.92)');
    ctx.fillStyle = bg; ctx.fillRect(0, H - 370 * s, W, 370 * s);

    // inset frame + corner accents
    ctx.strokeStyle = 'rgba(122, 220, 238, 0.28)';
    ctx.lineWidth = 2 * s;
    ctx.strokeRect(34 * s, 34 * s, W - 68 * s, H - 68 * s);
    ctx.strokeStyle = 'rgba(69, 240, 255, 0.85)';
    ctx.lineWidth = 4 * s;
    const cl = 34 * s, cx0 = 34 * s, cy0 = 34 * s, cx1 = W - 34 * s, cy1 = H - 34 * s;
    [[cx0, cy0, 1, 1], [cx1, cy0, -1, 1], [cx0, cy1, 1, -1], [cx1, cy1, -1, -1]].forEach(function (q) {
      ctx.beginPath();
      ctx.moveTo(q[0] + q[2] * cl, q[1]); ctx.lineTo(q[0], q[1]); ctx.lineTo(q[0], q[1] + q[3] * cl);
      ctx.stroke();
    });

    // top-left kicker
    ctx.fillStyle = '#45f0ff';
    ctx.fillRect(68 * s, 68 * s, 10 * s, 10 * s);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = '600 ' + (21 * s).toFixed(0) + 'px ' + FONT_MONO;
    ctx.fillStyle = 'rgba(170, 232, 244, 0.95)';
    ctx.fillText(meta.kicker || 'NEXUS GEARWORKS · 3D RENDER', 90 * s, 73 * s);

    // top-right badge
    ctx.textAlign = 'right';
    ctx.font = '600 ' + (22 * s).toFixed(0) + 'px ' + FONT_MONO;
    ctx.fillStyle = 'rgba(255, 207, 138, 0.95)';
    ctx.fillText(meta.code || '3D MODEL', W - 68 * s, 73 * s);
    ctx.textAlign = 'left';

    // bottom-left title
    const title = meta.title || '三维模型渲染';
    ctx.font = '700 ' + (66 * s).toFixed(0) + 'px ' + FONT_SANS;
    ctx.fillStyle = '#f2fdff';
    ctx.fillText(title, 66 * s, H - 208 * s);
    ctx.fillStyle = '#45f0ff';
    ctx.fillRect(68 * s, H - 158 * s, 92 * s, 4 * s);

    // subtitle lines
    const lines = meta.lines || [];
    ctx.font = '500 ' + (25 * s).toFixed(0) + 'px ' + FONT_SANS;
    ctx.fillStyle = 'rgba(190, 234, 243, 0.94)';
    lines.forEach(function (ln, i) {
      ctx.fillText(ln, 68 * s, H - 118 * s + i * 38 * s);
    });

    // bottom-right meta
    ctx.textAlign = 'right';
    ctx.font = '500 ' + (19 * s).toFixed(0) + 'px ' + FONT_MONO;
    ctx.fillStyle = 'rgba(150, 204, 216, 0.82)';
    if (meta.date) ctx.fillText(meta.date, W - 68 * s, H - 112 * s);
    ctx.fillStyle = 'rgba(120, 168, 180, 0.72)';
    ctx.fillText(meta.footer || 'STUDIO RENDER · 2400 × 1800 PNG', W - 68 * s, H - 78 * s);
    ctx.textAlign = 'left';
    return out;
  }

  /* ── solid bounds (ignores helper lines / glass / studio-hidden) ── */
  function measureSolid(root) {
    const T = three();
    const box = new T.Box3();
    const tmp = new T.Box3();
    let found = false;
    root.updateMatrixWorld(true);
    root.traverse(function (o) {
      if (!o || !o.isMesh || o.isLine || o.isLineSegments || o.isSprite || o.isPoints) return;
      if (o.userData && o.userData.studioHide) return;
      const mat = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!mat || mat.visible === false) return;
      const op = mat.opacity == null ? 1 : mat.opacity;
      if (op < 0.3) return;
      const geo = o.geometry;
      if (!geo || !geo.attributes || !geo.attributes.position) return;
      if (!geo.boundingBox) geo.computeBoundingBox();
      tmp.copy(geo.boundingBox).applyMatrix4(o.matrixWorld);
      if (!found) { box.copy(tmp); found = true; } else box.union(tmp);
    });
    if (!found) return null;
    const center = box.getCenter(new T.Vector3());
    const size = box.getSize(new T.Vector3());
    const radius = Math.max(0.5 * Math.sqrt(size.x * size.x + size.y * size.y + size.z * size.z), 1e-3);
    return { box: box, center: center, size: size, radius: radius };
  }

  function disposeStudio(studio) {
    if (!studio) return;
    try { if (studio.shadow) {
      if (studio.shadow.parent) studio.shadow.parent.remove(studio.shadow);
      if (studio.shadow.geometry) studio.shadow.geometry.dispose();
      const sm = studio.shadow.material;
      if (sm) { if (sm.map) sm.map.dispose(); sm.dispose(); }
    } } catch (err) { /* noop */ }
    try { if (studio.bgTex) studio.bgTex.dispose(); } catch (err) { /* noop */ }
    try { if (studio.envTarget) studio.envTarget.dispose(); } catch (err) { /* noop */ }
  }

  /* ── studio render: offscreen supersampled capture ──
     Builds a temporary WebGL renderer with a procedural backdrop,
     PMREM studio environment (metal reflections), soft contact shadow
     and a framed 3/4 camera, renders at W×H with supersampling, then
     composes the branded 2.5D render sheet. Scene / camera state is
     restored before returning. */
  function studioRender(cfg) {
    cfg = cfg || {};
    const T = three();
    const scene = cfg.scene, camera = cfg.camera;
    if (!scene || !camera) throw new Error('三维场景尚未就绪');
    const root = cfg.root || scene;
    const W = cfg.width || RENDER_W, H = cfg.height || RENDER_H;
    const ss = Math.max(1, Math.min(2, cfg.supersample || 1.5));
    const rw = Math.round(W * ss), rh = Math.round(H * ss);
    if (rw > 6000 || rh > 6000) throw new Error('渲染尺寸超出限制');

    const fit = measureSolid(root);
    if (!fit) throw new Error('当前三维模型没有可渲染的实体');

    const oldBg = scene.background, oldEnv = scene.environment;
    const oldPos = camera.position.clone(), oldQuat = camera.quaternion.clone();
    const oldAspect = camera.aspect, oldNear = camera.near, oldFar = camera.far;
    const hidden = [];
    root.traverse(function (o) {
      if (o && o.userData && o.userData.studioHide && o.visible) { o.visible = false; hidden.push(o); }
    });
    // the live scene lights are tuned for a dark preview; the studio environment
    // already contributes IBL, so temporarily tame direct lights to avoid clipping metals
    const lightScale = cfg.lightScale != null ? cfg.lightScale : 0.42;
    const lightSaved = [];
    scene.traverse(function (o) {
      if (o && o.isLight) { lightSaved.push([o, o.intensity]); o.intensity *= lightScale; }
    });

    let renderer = null, studio = null, shadow = null;
    try {
      renderer = new T.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
      renderer.setPixelRatio(1);
      renderer.setSize(rw, rh, false);
      renderer.outputEncoding = T.sRGBEncoding;
      renderer.toneMapping = T.ACESFilmicToneMapping;
      renderer.toneMappingExposure = cfg.exposure != null ? cfg.exposure : 1.08;
      renderer.setClearColor(0x041018, 1);

      studio = createStudio(renderer, { variant: cfg.variant || 'gearbox' });
      scene.background = studio.bgTex;
      scene.environment = studio.envTex;

      // soft contact shadow / floor pool
      if (cfg.shadow !== false) {
        shadow = studio.shadow;
        const R = fit.radius;
        shadow.position.set(fit.center.x, fit.box.min.y - R * 0.02, fit.center.z);
        shadow.scale.set(R * 3.4, R * 3.4, 1);
        shadow.visible = true;
        scene.add(shadow);
      }
      // optional temporary extra lights are supplied by the caller via cfg.beforeRender

      // frame a clean 3/4 studio view around the solid bounds
      const vFov = camera.fov * Math.PI / 180;
      const hFov = 2 * Math.atan(Math.tan(vFov / 2) * (W / H));
      const margin = cfg.margin != null ? cfg.margin : 1.1;
      const radius = fit.radius / Math.sin(Math.min(vFov, hFov) / 2) * margin;
      const az = cfg.azimuth != null ? cfg.azimuth : 0.6;
      const pol = cfg.polar != null ? cfg.polar : 1.1;
      const sinP = Math.sin(pol);
      camera.aspect = W / H;
      camera.near = Math.max(radius * 0.005, 0.01);
      camera.far = Math.max(radius * 80, 200);
      camera.position.set(
        fit.center.x + radius * sinP * Math.sin(az),
        fit.center.y + radius * Math.cos(pol),
        fit.center.z + radius * sinP * Math.cos(az)
      );
      camera.lookAt(fit.center);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);

      renderer.render(scene, camera);
      const canvas = composeRender(renderer.domElement, W, H, cfg.meta || {});
      return {
        canvas: canvas, width: W, height: H,
        framing: { radius: radius, center: fit.center.toArray(), size: fit.size.toArray() }
      };
    } finally {
      scene.background = oldBg;
      scene.environment = oldEnv;
      if (shadow) {
        scene.remove(shadow);
        shadow.visible = false;
      }
      hidden.forEach(function (o) { o.visible = true; });
      lightSaved.forEach(function (pair) { pair[0].intensity = pair[1]; });
      camera.position.copy(oldPos);
      camera.quaternion.copy(oldQuat);
      camera.aspect = oldAspect;
      camera.near = oldNear; camera.far = oldFar;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      disposeStudio(studio);
      if (renderer) {
        try { renderer.dispose(); } catch (err) { /* noop */ }
        try { if (renderer.forceContextLoss) renderer.forceContextLoss(); } catch (err) { /* noop */ }
      }
    }
  }

  /* PNG conversion helper (promise) */
  function canvasToBlob(canvas, type, quality) {
    return new Promise(function (resolve, reject) {
      try {
        canvas.toBlob(function (blob) {
          if (blob) resolve(blob);
          else reject(new Error('PNG 编码失败'));
        }, type || 'image/png', quality);
      } catch (err) { reject(err); }
    });
  }

  global.Model3D = {
    version: 'R2007 / AC1021 · 3DFACE',
    renderSize: [RENDER_W, RENDER_H],
    fromThree: fromThree,
    toDxf: toDxf,
    buildDxf: buildDxf,
    measureSolid: measureSolid,
    composeRender: composeRender,
    studioRender: studioRender,
    canvasToBlob: canvasToBlob
  };
})(typeof window !== 'undefined' ? window : this);
