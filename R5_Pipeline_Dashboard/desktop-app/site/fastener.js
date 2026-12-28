/* ============================================================
   NEXUS FASTENER SERIES · Parametric Fastener Designer UI
   Modal workspace: type library, live controls, Three.js preview,
   solver metrics, checks, A3 sheet, exports and MES sync.
   Depends on: three.min.js, fastener-core.js, fastener-drawing.js
   ============================================================ */
(function (global) {
  'use strict';

  const THREE = global.THREE;
  const Core = global.FastenerCore;
  const Sheet = global.FastenerDrawing;
  if (!THREE || !Core || !Sheet) {
    console.warn('[FastenerDesigner] missing dependency (three / core / drawing)');
    return;
  }

  const { TYPES, TYPE_KEYS, FINISHES, freshParams, carryParams, normalizeFastener, nominalChanged, styleChanged, rangeFor, computeFastener, buildDesign, gradeOptions, finishOptions, clamp, fmt } = Core;

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));
  const API = () => global.__digitalTwin || null;
  function toast(msg, dur) {
    const api = API();
    if (api && typeof api.showToast === 'function') api.showToast(msg, dur);
    else console.info('[toast]', msg);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  const lerp = (a, b, t) => a + (b - a) * t;

  const ICONS = {
    bolt: '<svg viewBox="0 0 24 24"><path d="M7 4h10l2 3H5l2-3Z"/><path d="M9 7v13M15 7v13M7 10h10M7 13h10M7 16h10"/></svg>',
    socket: '<svg viewBox="0 0 24 24"><rect x="6" y="3" width="12" height="6" rx="1"/><path d="m12 4.4 2.4 1.3v2.6L12 9.6 9.6 8.3V5.7L12 4.4Z"/><path d="M8.6 9v11M15.4 9v11M8.6 12h6.8M8.6 15h6.8M8.6 18h6.8"/></svg>',
    nut: '<svg viewBox="0 0 24 24"><path d="m12 2.8 8 4.6v9.2l-8 4.6-8-4.6V7.4l8-4.6Z"/><circle cx="12" cy="12" r="4.2"/></svg>',
    washer: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.2"/></svg>',
    stud: '<svg viewBox="0 0 24 24"><path d="M12 3v18M8.6 3.8h6.8M8.6 6.8h6.8M8.6 17.2h6.8M8.6 20.2h6.8"/></svg>',
    anchor: '<svg viewBox="0 0 24 24"><path d="M8.5 3.2h7M8.5 6h7M8.5 8.8h7M12 3v12.6c0 3 1.8 4.6 4 4.6s4-1.6 4-4.6V10"/></svg>'
  };

  /* ── state ─────────────────────────────────── */
  const ft = {
    open: false, type: 'bolt', params: null, metrics: null, memory: {},
    mode: 'model', focus: false,
    zoom: 1, panX: 0, panY: 0, panning: false, panStartX: 0, panStartY: 0, panOX: 0, panOY: 0,
    scene: null, camera: null, renderer: null, group: null, lights: null,
    boundingRadius: 40, fitRadius: 160, manualZoom: false,
    view: { azimuth: 0.66, polar: 1.16, radius: 160 },
    dragging: false, lastX: 0, lastY: 0, time: 0
  };

  let ftEl = null;

  function grabEls() {
    ftEl = {
      root: $('#fastener'),
      canvas: $('#fastenerCanvas'),
      close: $('#fastenerClose'),
      typeGrid: $('#ftTypeGrid'),
      fields: $('#ftFields'),
      presets: $('#ftPresets'),
      reset: $('#ftReset'),
      exportBtn: $('#ftExport'),
      sync: $('#ftSync'),
      stageCode: $('#ftStageCode'),
      stageSpec: $('#ftStageSpec'),
      tagStd: $('#ftTagStd'),
      tagMaterial: $('#ftTagMaterial'),
      metrics: $('#ftMetrics'),
      designation: $('#ftDesignation'),
      mechanics: $('#ftMechanics'),
      checks: $('#ftChecks'),
      status: $('#ftStatus'),
      footMono: $('#ftFootMono'),
      modeBtns: $$('[data-ft-mode]'),
      openDrawing: $('#ftOpenDrawing'),
      backModel: $('#ftBackModel'),
      drawingPane: $('#ftDrawingPane'),
      sheetViewport: $('#ftSheetViewport'),
      sheetMove: $('#ftSheetMove'),
      sheetHolder: $('#ftSheetHolder'),
      sheetTitle: $('#ftSheetHudTitle'),
      sheetCode: $('#ftSheetCode'),
      sheetStage: $('#ftSheetStage'),
      zoomLabel: $('#ftZoomLabel'),
      zoomIn: $('#ftZoomIn'),
      zoomOut: $('#ftZoomOut'),
      zoomFit: $('#ftZoomFit'),
      focus: $('#ftFocus'),
      exportSvg: $('#ftExportSvg'),
      exportPng: $('#ftExportPng'),
      exportDxf: $('#ftExportDxf'),
      export3d: $('#ftExport3d'),
      renderPng3d: $('#ftRenderPng'),
      printBtn: $('#ftPrint')
    };
  }

  /* ── controls rendering ────────────────────── */
  function updateTypeGridActive() {
    const activeType = (ft.params && ft.params.type) || ft.type || 'bolt';
    $$('[data-ft-type]', ftEl.typeGrid).forEach((b) => {
      const on = b.dataset.ftType === activeType;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function renderTypeGrid() {
    ftEl.typeGrid.innerHTML = TYPE_KEYS.map((k) => {
      const t = TYPES[k];
      return '<button type="button" class="ft-type-btn" data-ft-type="' + k + '" aria-pressed="false" title="' + esc(t.name) + '">'
        + '<span class="ft-type-ico">' + ICONS[k] + '</span>'
        + '<span class="ft-type-txt"><b>' + esc(t.short) + '</b><small>' + t.code + ' · ' + esc(t.std.split(' / ')[0]) + '</small></span>'
        + '</button>';
    }).join('');
    $$('[data-ft-type]', ftEl.typeGrid).forEach((btn) => {
      btn.addEventListener('click', () => setType(btn.dataset.ftType));
    });
    updateTypeGridActive();
  }

  function rangeHtml(f) {
    const unit = f.unit || '';
    return '<div class="dctl">'
      + '<div class="dctl-head"><label for="ftR_' + f.key + '">' + esc(f.label) + ' <em>' + f.sym + '</em></label><output id="ftO_' + f.key + '"></output></div>'
      + '<div class="dctl-body">'
      + '<input type="range" id="ftR_' + f.key + '" data-ft-param="' + f.key + '">'
      + '<label class="dctl-num" title="直接输入' + esc(f.label) + '">'
      + '<input type="number" id="ftN_' + f.key + '" data-ft-num="' + f.key + '" inputmode="decimal" aria-label="' + esc(f.label) + '数值输入 (' + esc(unit) + ')">'
      + '<i>' + esc(unit) + '</i></label>'
      + '</div>'
      + '<div class="dctl-scale"><span></span><span></span></div>'
      + '</div>';
  }

  function selectHtml(f) {
    let opts = '';
    if (f.options === 'grades') {
      opts = gradeOptions(ft.params.type).map((o) => '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>').join('');
    } else if (f.options === 'finish') {
      opts = finishOptions().map((o) => '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>').join('');
    } else {
      opts = f.options.map((o) => '<option value="' + esc(o[0]) + '">' + esc(o[1]) + '</option>').join('');
    }
    return '<label class="dselect' + (f.span ? ' span2' : '') + '"><span>' + esc(f.label) + '</span><select data-ft-param="' + f.key + '">' + opts + '</select></label>';
  }

  function renderFields() {
    const type = ft.params.type;
    const fs = TYPES[type].fields;
    let html = '<div class="designer-section-label"><span>GEOMETRY</span><b>02</b></div>';
    fs.ranges.forEach((f) => { html += rangeHtml(f); });
    html += '<div class="designer-section-label"><span>MATERIAL &amp; LOAD</span><b>03</b></div>';
    html += '<div class="ft-load-row">'
      + '<label class="dnum" for="ftNum_load"><span>' + esc(fs.load.label) + ' <em>' + fs.load.sym + '</em></span>'
      + '<div class="dnum-field"><input type="number" id="ftNum_load" data-ft-param="load" min="0.5" max="200" step="0.5" inputmode="decimal"><i>' + esc(fs.load.unit) + '</i></div></label>'
      + '<span class="ft-load-hint">' + esc(fs.load.hint) + '</span>'
      + '</div>';
    const rows = [];
    let cur = [];
    fs.selects.forEach((f) => {
      if (f.span) { if (cur.length) { rows.push(cur); cur = []; } rows.push([f]); }
      else { cur.push(f); if (cur.length === 2) { rows.push(cur); cur = []; } }
    });
    if (cur.length) rows.push(cur);
    rows.forEach((r) => {
      html += '<div class="dselect-row' + (r.length === 1 ? ' single' : '') + '">' + r.map(selectHtml).join('') + '</div>';
    });
    ftEl.fields.innerHTML = html;

    fs.ranges.forEach((f) => {
      const el = $('#ftR_' + f.key);
      if (el) el.addEventListener('input', () => onRangeInput(f.key));
      const num = $('#ftN_' + f.key);
      if (num) {
        num.addEventListener('input', () => onNumInput(f.key));
        num.addEventListener('change', () => onNumCommit(f.key));
        num.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); num.blur(); } });
      }
    });
    fs.selects.forEach((f) => {
      const el = $('[data-ft-param="' + f.key + '"]', ftEl.fields);
      if (el) el.addEventListener('change', () => onSelectChange(f.key, el.value));
    });
    const loadEl = $('#ftNum_load');
    if (loadEl) {
      loadEl.addEventListener('change', onLoadChange);
      loadEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); loadEl.blur(); } });
    }
  }

  function setRangeFill(input) {
    if (!input) return;
    const min = Number(input.min), max = Number(input.max), value = Number(input.value);
    const pct = max > min ? (value - min) / (max - min) * 100 : 0;
    input.style.setProperty('--fill', clamp(pct, 0, 100).toFixed(1) + '%');
  }

  function syncFields(opts) {
    opts = opts || {};
    const p = ft.params, type = p.type;
    TYPES[type].fields.ranges.forEach((f) => {
      const el = $('#ftR_' + f.key);
      if (!el) return;
      const r = rangeFor(type, f.key, p);
      el.min = r.min; el.max = r.max; el.step = r.step;
      el.value = p[f.key];
      setRangeFill(el);
      const out = $('#ftO_' + f.key);
      if (out) {
        const isFull = f.fullHint && f.key === 'b' && type === 'bolt' && p.b >= p.L - 0.01;
        const txt = f.fmt ? f.fmt(p[f.key], p) : p[f.key];
        const unitTxt = f.key === 'd' ? '' : (f.unit || '');
        out.innerHTML = isFull ? '全螺纹' : esc(String(txt)) + (unitTxt ? ' <small>' + unitTxt + '</small>' : '');
      }
      const num = $('#ftN_' + f.key);
      if (num) {
        num.min = r.min; num.max = r.max; num.step = r.step;
        if (opts.force || document.activeElement !== num) {
          num.value = p[f.key];
          num.classList.remove('is-invalid');
        }
        num.setAttribute('aria-label', f.label + '数值输入 (' + (f.unit || '') + ')，范围 ' + r.min + ' – ' + r.max);
      }
      const scale = el.parentNode.parentNode.querySelector('.dctl-scale');
      if (scale) {
        const spans = scale.querySelectorAll('span');
        if (spans.length === 2) {
          spans[0].textContent = f.fmt ? f.fmt(r.min, p) : String(r.min);
          spans[1].textContent = (f.fullHint && type === 'bolt' && r.max === p.L) ? (r.max + ' 全螺纹') : String(f.maxLabel || r.max);
        }
      }
    });
    TYPES[type].fields.selects.forEach((f) => {
      const el = $('[data-ft-param="' + f.key + '"]', ftEl.fields);
      if (el) el.value = p[f.key];
    });
    const loadEl = $('#ftNum_load');
    if (loadEl && (opts.force || document.activeElement !== loadEl)) loadEl.value = p.load;
  }

  function renderPresets() {
    const presets = TYPES[ft.params.type].presets || [];
    ftEl.presets.innerHTML = presets.map((pr, i) => '<button type="button" data-ft-preset="' + i + '">' + esc(pr.name) + '</button>').join('');
    $$('[data-ft-preset]', ftEl.presets).forEach((b) => {
      b.addEventListener('click', () => {
        const pr = TYPES[ft.params.type].presets[Number(b.dataset.ftPreset)];
        if (!pr) return;
        commitLoad();
        applyParams(Object.assign({}, ft.params, pr.values));
        toast('已载入预设 · ' + pr.name);
      });
    });
  }

  function readNumber(el) {
    const v = Number(el && el.value);
    return (el && el.value !== '' && isFinite(v)) ? v : null;
  }

  function commitLoad() {
    const el = $('#ftNum_load');
    if (!el) return;
    const v = readNumber(el);
    if (v !== null && Math.abs(v - ft.params.load) > 1e-9) {
      applyParams(Object.assign({}, ft.params, { load: v }));
    } else {
      el.value = ft.params.load;
    }
  }

  function onRangeInput(key) {
    const el = $('#ftR_' + key);
    if (!el) return;
    const v = Number(el.value);
    if (!isFinite(v)) return;
    if (key === 'd') {
      applyParams(nominalChanged(ft.params.type, ft.params, v));
    } else {
      const next = Object.assign({}, ft.params);
      next[key] = v;
      applyParams(next);
    }
  }

  function onNumInput(key) {
    const el = $('#ftN_' + key);
    if (!el || el.value === '' || !Number.isFinite(Number(el.value))) return;
    const v = Number(el.value);
    const type = ft.params.type;
    if (key === 'd') {
      applyParams(nominalChanged(type, ft.params, v));
    } else {
      const next = Object.assign({}, ft.params);
      next[key] = v;
      applyParams(next);
    }
    const r = rangeFor(type, key, ft.params);
    const bad = v < r.min - 1e-9 || v > r.max + 1e-9;
    el.classList.toggle('is-invalid', bad);
  }

  function onNumCommit(key) {
    const el = $('#ftN_' + key);
    if (!el) return;
    if (el.value === '' || !Number.isFinite(Number(el.value))) {
      syncFields({ force: true });
      return;
    }
    const v = Number(el.value);
    const type = ft.params.type;
    let next;
    if (key === 'd') next = nominalChanged(type, ft.params, v);
    else { next = Object.assign({}, ft.params); next[key] = v; }
    applyParams(next, { force: true });
  }

  function onSelectChange(key, value) {
    commitLoad();
    if (key === 'nutStyle') applyParams(styleChanged(ft.params, value));
    else {
      const next = Object.assign({}, ft.params);
      next[key] = value;
      applyParams(next);
    }
  }

  function onLoadChange() {
    commitLoad();
  }

  /* ── state application / output ────────────── */
  function applyParams(next, opts) {
    opts = opts || {};
    const normalized = normalizeFastener(next, ft.type);
    ft.params = normalized;
    ft.type = normalized.type;
    ft.memory[ft.type] = Object.assign({}, normalized);
    ft.metrics = computeFastener(normalized);
    syncFields({ force: !!opts.force });
    syncOut();
    if (ft.scene) rebuildMesh();
    if (ft.open && ft.mode === 'drawing') updateSheet();
  }

  function syncOut() {
    const p = ft.params, m = ft.metrics, t = TYPES[p.type];
    ftEl.metrics.innerHTML = m.cards.map((c) => '<div class="dm-card"><span>' + esc(c.label) + '</span><strong>' + esc(c.value) + '</strong><small>' + esc(c.code) + '</small></div>').join('');
    ftEl.designation.textContent = m.designation;
    ftEl.mechanics.textContent = m.mechanics;
    ftEl.checks.innerHTML = m.checks.map((c) => '<div class="check-item"><span>' + esc(c.name) + '</span><b class="' + c.level + '">' + esc(c.text) + '</b></div>').join('');
    setStatus(m.status.level, m.status.text);
    ftEl.stageCode.textContent = m.code;
    ftEl.stageSpec.textContent = m.sizeTag.replace('X', ' × ');
    ftEl.tagStd.textContent = t.name + ' · ' + m.std;
    ftEl.tagMaterial.textContent = m.materialLabel + ' · ' + m.finishLabel;
    ftEl.footMono.textContent = m.code + ' · ' + m.gradeLabel + ' · ' + m.finishLabel + ' · F ' + fmt(p.load, 1) + ' kN' + (m.torque != null ? ' · T ' + fmt(m.torque, 1) + ' N·m' : '');
    ftEl.root.dataset.type = p.type;
    updateTypeGridActive();
  }

  function setStatus(level, text) {
    const dot = ftEl.status.querySelector('i'), span = ftEl.status.querySelector('span');
    if (dot) dot.className = level;
    if (span) span.textContent = text;
  }

  function setType(type) {
    if (!TYPES[type] || ft.params.type === type) return;
    commitLoad();
    ft.memory[ft.type] = Object.assign({}, ft.params);
    ft.type = type;
    const next = ft.memory[type] ? normalizeFastener(ft.memory[type], type) : carryParams(type, ft.params);
    ft.params = normalizeFastener(next, type);
    renderFields();
    renderPresets();
    resetView();
    applyParams(ft.params);
    toast('已切换至 · ' + TYPES[type].name);
  }

  function resetView() {
    ft.view.azimuth = 0.66;
    ft.view.polar = 1.16;
    ft.manualZoom = false;
    ft.dragging = false;
    if (ft.group) ft.group.rotation.y = 0;
    if (ft.camera) {
      ft.fitRadius = computeFitRadius();
      ft.view.radius = ft.fitRadius;
    }
  }

  /* ── 3D preview ────────────────────────────── */
  class HelixCurve extends THREE.Curve {
    constructor(radius, pitch, turns, yStart) {
      super();
      this.radius = radius;
      this.pitch = pitch;
      this.turns = turns;
      this.yStart = yStart;
    }
    getPoint(t, target) {
      const out = target || new THREE.Vector3();
      const a = Math.PI * 2 * this.turns * t;
      return out.set(Math.cos(a) * this.radius, this.yStart + this.pitch * this.turns * t, Math.sin(a) * this.radius);
    }
  }

  function hexShape(acrossFlats) {
    const R = acrossFlats / Math.sqrt(3);
    const shape = new THREE.Shape();
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 6 + i * Math.PI / 3;
      const x = Math.cos(a) * R, y = Math.sin(a) * R;
      if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
    }
    shape.closePath();
    return shape;
  }

  function hexPrismGeometry(acrossFlats, depth, bevel) {
    const shape = hexShape(acrossFlats);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: depth, steps: 1, curveSegments: 1, bevelEnabled: bevel > 0, bevelSegments: 2,
      bevelSize: bevel, bevelThickness: bevel * 0.9
    });
    geo.rotateX(-Math.PI / 2);
    return geo;
  }

  function hexRingGeometry(acrossFlats, depth, holeR, bevel) {
    const shape = hexShape(acrossFlats);
    const hole = new THREE.Path();
    hole.absarc(0, 0, holeR, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: depth, steps: 1, curveSegments: 28, bevelEnabled: bevel > 0, bevelSegments: 2,
      bevelSize: bevel, bevelThickness: bevel * 0.9
    });
    geo.rotateX(-Math.PI / 2);
    return geo;
  }

  function ringGeometry(outerR, innerR, depth, bevel) {
    const shape = new THREE.Shape();
    shape.absarc(0, 0, outerR, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, innerR, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: depth, steps: 1, curveSegments: 64, bevelEnabled: bevel > 0, bevelSegments: 2,
      bevelSize: bevel, bevelThickness: bevel * 0.8
    });
    geo.rotateX(-Math.PI / 2);
    return geo;
  }

  /* cadLayer / cadColor tag meshes for 3D DXF export (model-export.js) */
  function addMesh(parent, geo, mat, x, y, z, cadLayer, cadColor) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x || 0, y || 0, z || 0);
    if (cadLayer) mesh.userData.cadLayer = cadLayer;
    if (cadColor != null) mesh.userData.cadColor = cadColor;
    parent.add(mesh);
    return mesh;
  }

  function addCylinder(parent, radius, yLow, yHigh, mat, radialSegments, cadLayer, cadColor) {
    const h = yHigh - yLow;
    if (h <= 0.001) return null;
    const geo = new THREE.CylinderGeometry(radius, radius, h, radialSegments || 36);
    return addMesh(parent, geo, mat, 0, (yLow + yHigh) / 2, 0, cadLayer, cadColor);
  }

  function addThread(parent, R, yLow, yHigh, pitch, coreMat, ridgeMat) {
    const len = yHigh - yLow;
    if (len <= 0.01) return;
    const coreR = Math.max(R * 0.35, R - 0.7 * pitch);
    addCylinder(parent, coreR, yLow, yHigh, coreMat, 28, 'THREAD');
    const tubeR = 0.34 * pitch;
    const helixR = R - tubeR;
    const turns = len / pitch;
    const segs = clamp(Math.round(turns * 18), 24, 640);
    const curve = new HelixCurve(helixR, pitch, turns, yLow);
    const geo = new THREE.TubeGeometry(curve, segs, tubeR, 6, false);
    addMesh(parent, geo, ridgeMat, 0, 0, 0, 'THREAD');
  }

  function buildFastenerGroup(p, m) {
    const finish = FINISHES[p.finish] || FINISHES.zinc;
    const bodyMat = new THREE.MeshStandardMaterial({ color: finish.color, metalness: finish.metalness, roughness: finish.roughness });
    const ridgeMat = new THREE.MeshStandardMaterial({ color: finish.color, metalness: finish.metalness, roughness: Math.min(0.6, finish.roughness + 0.08) });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x10191f, metalness: 0.35, roughness: 0.68 });
    const nylonMat = new THREE.MeshStandardMaterial({ color: 0xe6ddc4, metalness: 0.05, roughness: 0.82 });

    const group = new THREE.Group();
    const inner = new THREE.Group();
    group.add(inner);

    const S = Core.SIZES[p.d];
    const pitch = S.pitch, R = p.d / 2, d = p.d;

    if (p.type === 'bolt') {
      const L = p.L, b = Math.min(p.b, L), k = S.hexK, s = S.hexS;
      if (L - b > 0.05) addCylinder(inner, R, -L + b, 0, bodyMat, 36, 'BODY');
      addThread(inner, R, -L, L - b > 0.05 ? -L + b : 0, pitch, ridgeMat, ridgeMat);
      addMesh(inner, hexPrismGeometry(s, k, Math.min(0.1 * k, 0.13 * s)), bodyMat, 0, 0, 0, 'BODY');
      // washer face ring under head
      addCylinder(inner, Math.min(R * 1.04, s * 0.3), -0.35, 0.25, bodyMat, 36, 'BODY');
    } else if (p.type === 'socket') {
      const L = p.L, k = p.k, dk = p.dk, sKey = p.s;
      addThread(inner, R, -L, 0, pitch, ridgeMat, ridgeMat);
      const head = new THREE.Mesh(new THREE.CylinderGeometry(dk / 2 * 0.955, dk / 2, k, 48, 1), bodyMat);
      head.position.y = k / 2;
      head.userData.cadLayer = 'BODY';
      inner.add(head);
      // subtle chamfer ring on top
      const topChamfer = new THREE.Mesh(new THREE.CylinderGeometry(dk / 2 * 0.93, dk / 2 * 0.955, k * 0.06, 48, 1), bodyMat);
      topChamfer.position.y = k - k * 0.03;
      topChamfer.userData.cadLayer = 'BODY';
      inner.add(topChamfer);
      const depth = Math.max(k * 0.56, k - 2.2);
      addMesh(inner, hexPrismGeometry(sKey, depth, 0.28), darkMat, 0, k - depth + 0.04, 0, 'SOCKET', 0x4a5a66);
    } else if (p.type === 'nut') {
      const s = p.s, lockH = m.lockH || 0, bodyH = m.bodyH;
      const holeR = Math.max(0.2 * d, (m.d3 + 0.25 * pitch) / 2);
      addMesh(inner, hexRingGeometry(s, Math.max(bodyH, 0.5), holeR, Math.min(0.09 * bodyH, 0.12 * s)), bodyMat, 0, 0, 0, 'BODY');
      if (lockH > 0) {
        addMesh(inner, hexRingGeometry(s, lockH, holeR, Math.min(0.2, 0.25 * lockH)), nylonMat, 0, bodyH, 0, 'NYLON', 0xe6ddc4);
      }
      // internal thread helix visible inside the bore (kept within the nut height)
      const turns = clamp(bodyH / pitch + 0.2, 1, 34);
      const tubeR = 0.14 * pitch;
      const helixR = Math.max(0.5, holeR - 0.12 * pitch);
      const geo = new THREE.TubeGeometry(new HelixCurve(helixR, pitch, turns, 0.3), clamp(Math.round(turns * 18), 24, 480), tubeR, 6, false);
      addMesh(inner, geo, ridgeMat, 0, 0, 0, 'THREAD');
    } else if (p.type === 'washer') {
      const outerR = p.d2 / 2, innerR = p.d1 / 2, h = p.h;
      const geo = ringGeometry(outerR, innerR, h, Math.min(0.16 * h, 0.45));
      addMesh(inner, geo, bodyMat, 0, -h / 2, 0, 'BODY');
    } else if (p.type === 'stud') {
      const L = p.L, b1 = m.b1, b2 = m.b2, shank = m.shank;
      if (shank > 0.05) addCylinder(inner, R, -L + b1, -b2, bodyMat, 36, 'BODY');
      addThread(inner, R, -b2, 0, pitch, ridgeMat, ridgeMat);
      addThread(inner, R, -L, -L + b1, pitch, ridgeMat, ridgeMat);
    } else if (p.type === 'anchor') {
      const L = p.L, b = m.b, hookR = m.hookR, legE = m.legE;
      addCylinder(inner, R, -L, -b, bodyMat, 36, 'BODY');
      addThread(inner, R, -b, 0, pitch, ridgeMat, ridgeMat);
      // U hook below bend start
      const pts = [];
      pts.push(new THREE.Vector3(0, -L + 0.6, 0));
      const N = 22;
      for (let i = 0; i <= N; i++) {
        const th = Math.PI - Math.PI * i / N;
        pts.push(new THREE.Vector3(hookR + hookR * Math.cos(th), -L - hookR * Math.sin(th), 0));
      }
      pts.push(new THREE.Vector3(2 * hookR, -L + legE * 0.5, 0));
      pts.push(new THREE.Vector3(2 * hookR, -L + legE, 0));
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
      addMesh(inner, new THREE.TubeGeometry(curve, 96, R, 18, false), bodyMat, 0, 0, 0, 'BODY');
      addMesh(inner, new THREE.SphereGeometry(R, 20, 14), bodyMat, 2 * hookR, -L + legE, 0, 'BODY');
    }

    // centre the model on the origin and measure its bounding sphere
    inner.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(inner);
    const center = box.getCenter(new THREE.Vector3());
    inner.position.sub(center);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    group.userData.radius = Math.max(sphere.radius, 8);
    group.userData.maxDim = Math.max(box.getSize(new THREE.Vector3()).x, box.getSize(new THREE.Vector3()).y, box.getSize(new THREE.Vector3()).z);
    return group;
  }

  function disposeGroup(group) {
    if (!group) return;
    group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((mat) => { if (mat.dispose) mat.dispose(); });
      }
    });
  }

  function fastenerPixelRatio() {
    const dpr = Math.max(1, global.devicePixelRatio || 1);
    return Math.min(2, Math.max(dpr, dpr <= 1.25 ? 1.5 : dpr));
  }

  function initScene() {
    const renderer = new THREE.WebGLRenderer({ canvas: ftEl.canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(fastenerPixelRatio());
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.5, 8000);
    scene.add(new THREE.HemisphereLight(0xbfe6f0, 0x04121a, 0.86));
    scene.add(new THREE.AmbientLight(0x4c7f8d, 0.46));
    const key = new THREE.DirectionalLight(0xffffff, 1.85);
    const rim = new THREE.DirectionalLight(0x45f0ff, 0.95);
    const warm = new THREE.PointLight(0xffb545, 1.05, 0);
    const fill = new THREE.DirectionalLight(0x7fb6c8, 0.55);
    scene.add(key, rim, warm, fill);

    ft.renderer = renderer;
    ft.scene = scene;
    ft.camera = camera;
    ft.lights = { key, rim, warm, fill };
  }

  function computeFitRadius() {
    if (!ft.camera) return 160;
    const R = ft.boundingRadius || 40;
    const vF = ft.camera.fov * Math.PI / 180;
    const aspect = Math.max(ft.camera.aspect || 1.4, 0.45);
    const hF = 2 * Math.atan(Math.tan(vF / 2) * aspect);
    return R / Math.sin(Math.min(vF, hF) / 2) * 1.1;
  }

  function rebuildMesh() {
    if (!ft.scene || !ft.metrics) return;
    if (ft.group) {
      ft.scene.remove(ft.group);
      disposeGroup(ft.group);
      ft.group = null;
    }
    const group = buildFastenerGroup(ft.params, ft.metrics);
    ft.scene.add(group);
    ft.group = group;
    ft.boundingRadius = group.userData.radius || 40;
    const D = Math.max(group.userData.maxDim || 60, 20);
    if (ft.lights) {
      ft.lights.key.position.set(D * 1.1, D * 1.5, D * 1.4);
      ft.lights.rim.position.set(-D * 1.5, D * 0.4, -D * 1.2);
      ft.lights.warm.position.set(D * 0.9, -D * 1.2, D * 1.1);
      ft.lights.fill.position.set(-D * 1.1, D * 0.3, D * 1.3);
    }
    if (ft.camera) {
      ft.camera.near = Math.max(0.1, D * 0.01);
      ft.camera.far = Math.max(2000, D * 60);
      ft.camera.updateProjectionMatrix();
      ft.fitRadius = computeFitRadius();
      if (!ft.manualZoom || ft.view.radius < ft.fitRadius * 0.2) ft.view.radius = ft.fitRadius;
    }
  }

  function resize() {
    if (!ft.renderer || !ft.camera) return;
    const w = ftEl.canvas.clientWidth || 600;
    const h = ftEl.canvas.clientHeight || 480;
    const ratio = fastenerPixelRatio();
    if (Math.abs(ft.renderer.getPixelRatio() - ratio) > 0.002) ft.renderer.setPixelRatio(ratio);
    ft.renderer.setSize(w, h, false);
    ft.camera.aspect = w / h;
    ft.camera.updateProjectionMatrix();
    ft.fitRadius = computeFitRadius();
    if (!ft.manualZoom) ft.view.radius = ft.fitRadius;
  }

  function positionCamera() {
    if (!ft.camera) return;
    const v = ft.view;
    const sinP = Math.sin(v.polar);
    ft.camera.position.set(v.radius * sinP * Math.sin(v.azimuth), v.radius * Math.cos(v.polar), v.radius * sinP * Math.cos(v.azimuth));
    ft.camera.lookAt(0, 0, 0);
  }

  function updateFastener(dt) {
    if (!ft.open || !ft.renderer || !ft.group) return;
    ft.time += dt;
    if (!ft.dragging) ft.group.rotation.y += dt * 0.3;
    if (!ft.manualZoom) ft.view.radius = lerp(ft.view.radius, ft.fitRadius, 1 - Math.exp(-dt * 5));
    positionCamera();
    ft.renderer.render(ft.scene, ft.camera);
  }

  /* ── sheet workspace ───────────────────────── */
  function currentDesign() {
    return buildDesign(ft.params, ft.metrics);
  }

  function updateSheet() {
    if (!ftEl.sheetHolder) return;
    const design = currentDesign();
    let svg = '';
    try {
      svg = Sheet.buildSheet(design);
    } catch (err) {
      console.error('[FastenerDrawing]', err);
      svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1680 1188"><rect width="1680" height="1188" fill="#f5f8f9"/>'
        + '<text x="60" y="100" font-size="30" fill="#bd7412">图纸生成失败：' + esc(String(err && err.message || err)) + '</text></svg>';
    }
    ftEl.sheetHolder.innerHTML = svg;
    if (ftEl.sheetTitle) ftEl.sheetTitle.textContent = TYPES[ft.params.type].name + ' 零件简图';
    if (ftEl.sheetCode) ftEl.sheetCode.textContent = design.code;
    if (ftEl.sheetStage) ftEl.sheetStage.textContent = '张次 1 / 1';
    ftEl.root.dataset.sheet = design.code;
    if (ft.mode === 'drawing') requestAnimationFrame(layoutSheet);
  }

  function applySheetTransform() {
    if (ftEl.sheetMove) {
      ftEl.sheetMove.style.transform = 'translate(' + ft.panX.toFixed(1) + 'px,' + ft.panY.toFixed(1) + 'px) scale(' + ft.zoom.toFixed(4) + ')';
    }
    if (ftEl.zoomLabel) ftEl.zoomLabel.textContent = Math.round(ft.zoom * 100) + '%';
  }

  function layoutSheet() {
    const vp = ftEl.sheetViewport, stage = ftEl.sheetMove;
    if (!vp || !stage) return;
    const pad = ft.focus ? 0 : 22;
    const vw = vp.clientWidth - pad * 2, vh = vp.clientHeight - pad * 2;
    if (vw <= 0 || vh <= 0) return;
    const ar = 1680 / 1188;
    let w = vw, h = vw / ar;
    if (h > vh) { h = vh; w = vh * ar; }
    stage.style.width = Math.floor(w) + 'px';
    stage.style.height = Math.floor(h) + 'px';
    applySheetTransform();
  }

  function fitSheet() {
    ft.zoom = 1; ft.panX = 0; ft.panY = 0;
    layoutSheet();
  }

  function setZoom(next) {
    ft.zoom = clamp(next, 0.4, 6);
    if (Math.abs(ft.zoom - 1) < 0.02) { ft.zoom = 1; ft.panX = 0; ft.panY = 0; }
    applySheetTransform();
  }

  function refreshModeUI() {
    if (!ftEl.root) return;
    ftEl.root.classList.toggle('mode-drawing', ft.mode === 'drawing');
    ftEl.root.classList.toggle('dz-focus', !!ft.focus);
    ftEl.modeBtns.forEach((b) => {
      const on = b.dataset.ftMode === ft.mode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (ftEl.focus) {
      ftEl.focus.classList.toggle('active', !!ft.focus);
      const label = ftEl.focus.querySelector('span');
      if (label) label.textContent = ft.focus ? '退出全屏' : '全屏查看';
    }
  }

  function setMode(mode) {
    ft.mode = mode === 'drawing' ? 'drawing' : 'model';
    if (ft.mode !== 'drawing') ft.focus = false;
    refreshModeUI();
    if (ft.mode === 'drawing') {
      updateSheet();
      requestAnimationFrame(() => { layoutSheet(); if (ftEl.focus) ftEl.focus.focus({ preventScroll: true }); });
    } else {
      requestAnimationFrame(() => {
        resize();
        if (ftEl.canvas) ftEl.canvas.focus({ preventScroll: true });
        if (ft.open && ft.mode === 'model') ensureFastenerLoop();
      });
    }
  }

  function setFocus(on) {
    ft.focus = typeof on === 'boolean' ? on : !ft.focus;
    refreshModeUI();
    requestAnimationFrame(() => { layoutSheet(); if (ft.focus && ftEl.focus) ftEl.focus.focus({ preventScroll: true }); });
  }

  function currentSvgMarkup() {
    const svg = ftEl.sheetHolder ? ftEl.sheetHolder.querySelector('svg') : null;
    return svg ? svg.outerHTML : '';
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  }

  function fileBase() {
    return Sheet.fileBase(currentDesign());
  }

  function exportSvg() {
    const svg = currentSvgMarkup();
    if (!svg) return;
    const name = fileBase() + '.svg';
    downloadBlob(new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n' + svg], { type: 'image/svg+xml;charset=utf-8' }), name);
    toast('SVG 简图已导出 · ' + name);
  }

  function exportDxf() {
    let out;
    try {
      if (!Sheet || !Sheet.exportDxf) throw new Error('DXF 导出模块未加载');
      out = Sheet.exportDxf(currentDesign());
    } catch (err) {
      console.error('[DXF]', err);
      toast('DXF 导出失败 · ' + String(err && err.message || err));
      return;
    }
    if (!out || !out.dxf) { toast('DXF 导出失败 · 当前简图为空'); return; }
    const name = fileBase() + '.dxf';
    downloadBlob(new Blob([out.dxf], { type: 'application/dxf;charset=utf-8' }), name);
    toast('DXF 简图已导出 · ' + name + ' · ' + out.stats.entities + ' 个图元');
  }

  function exportPng() {
    const svg = currentSvgMarkup();
    if (!svg) return;
    const name = fileBase() + '.png';
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const cv = document.createElement('canvas');
        cv.width = 3360; cv.height = 2376;
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#f5f8f9';
        ctx.fillRect(0, 0, cv.width, cv.height);
        ctx.drawImage(img, 0, 0, cv.width, cv.height);
        cv.toBlob((png) => {
          if (png) downloadBlob(png, name);
          toast('PNG 简图已导出 · ' + name);
        }, 'image/png');
      } catch (err) {
        toast('PNG 导出失败 · 请改用导出 SVG');
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      toast('PNG 导出失败 · 请改用导出 SVG');
    };
    img.src = url;
  }

  /* ── 3D model export (AutoCAD 3D DXF) & studio render ── */
  function build3dDxf() {
    if (!global.Model3D) throw new Error('三维导出模块未加载');
    if (!ft.params) throw new Error('请先打开紧固件设计器');
    if (!ft.metrics) ft.metrics = computeFastener(ft.params);
    if (!ft.group) {
      if (!ft.scene) initScene();
      rebuildMesh();
    }
    if (!ft.group) throw new Error('三维模型尚未建立');
    const ry = ft.group.rotation.y;
    ft.group.rotation.y = 0; // canonical orientation for CAD
    try {
      return global.Model3D.buildDxf(ft.group, {
        scale: 1,
        defaultLayer: 'BODY',
        title: currentDesign().designation
      });
    } finally {
      ft.group.rotation.y = ry;
      ft.group.updateMatrixWorld(true);
    }
  }

  function export3dDxf() {
    let out;
    try {
      out = build3dDxf();
    } catch (err) {
      console.error('[3D DXF]', err);
      toast('3D DXF 导出失败 · ' + String(err && err.message || err), 3200);
      return;
    }
    const name = fileBase() + '_3D.dxf';
    downloadBlob(new Blob([out.dxf], { type: 'application/dxf;charset=utf-8' }), name);
    const s = out.stats;
    toast('3D DXF 已导出 · ' + name + ' · ' + s.faces + ' 个三角面 · ' + s.layers.length + ' 个图层 · mm', 3600);
  }

  function fastenerRenderMeta() {
    const p = ft.params, m = ft.metrics || computeFastener(p);
    const date = new Date();
    const pad2 = (n) => (n < 10 ? '0' : '') + n;
    const typeName = TYPES[p.type] ? TYPES[p.type].name : '';
    const torqueTxt = m.torque != null ? m.torque.toFixed(1) + ' N·m' : '—';
    const stressTxt = m.sigma != null ? ' · σ ' + m.sigma.toFixed(0) + ' MPa' : '';
    const utilTxt = m.utilization != null ? ' · 利用率 ' + (m.utilization * 100).toFixed(0) + '%' : '';
    return {
      kicker: 'NEXUS GEARWORKS · 3D STUDIO RENDER',
      code: m.code + ' · 3D',
      title: typeName + ' ' + String(m.sizeTag || '').replace('X', '×') + ' · 三维渲染',
      lines: [
        [m.std, m.gradeLabel, m.materialLabel, m.finishLabel].filter(Boolean).join(' · '),
        'F ' + p.load + ' kN · T ' + torqueTxt + stressTxt + utilTxt
      ],
      date: date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate()),
      footer: 'STUDIO RENDER · 2400 × 1800 PNG · 3D DXF READY'
    };
  }

  function render3d(opts) {
    opts = opts || {};
    if (!global.Model3D) throw new Error('三维渲染模块未加载');
    if (!ft.params) throw new Error('请先打开紧固件设计器');
    if (!ft.metrics) ft.metrics = computeFastener(ft.params);
    if (!ft.scene) initScene();
    if (!ft.group) rebuildMesh();
    if (!ft.scene) throw new Error('三维场景尚未就绪');
    const ry = ft.group ? ft.group.rotation.y : 0;
    // pause auto-rotation at a clean 3/4 pose
    if (ft.group) { ft.group.rotation.y = 0.35; ft.group.updateMatrixWorld(true); }
    try {
      return global.Model3D.studioRender({
        scene: ft.scene,
        camera: ft.camera,
        root: ft.group || ft.scene,
        variant: 'fastener',
        azimuth: 0.62,
        polar: 1.1,
        margin: 1.12,
        exposure: 1.05,
        meta: fastenerRenderMeta(),
        width: opts.width,
        height: opts.height,
        supersample: opts.supersample
      });
    } finally {
      if (ft.group) { ft.group.rotation.y = ry; ft.group.updateMatrixWorld(true); }
    }
  }

  function render3dPng() {
    let res;
    try {
      res = render3d();
    } catch (err) {
      console.error('[3D render]', err);
      toast('三维渲染失败 · ' + String(err && err.message || err), 3200);
      return;
    }
    const name = fileBase() + '_render.png';
    if (ftEl.renderPng3d) ftEl.renderPng3d.classList.add('working');
    global.Model3D.canvasToBlob(res.canvas, 'image/png').then((blob) => {
      downloadBlob(blob, name);
      toast('三维渲染图已导出 · ' + name + ' · ' + res.width + ' × ' + res.height + ' PNG', 3400);
    }).catch((err) => {
      console.error('[3D render]', err);
      toast('三维渲染图导出失败 · ' + String(err && err.message || err), 3200);
    }).then(() => {
      if (ftEl.renderPng3d) ftEl.renderPng3d.classList.remove('working');
      if (ft.open && ft.mode === 'model') resize();
    });
  }

  function printSheet() {
    const svg = currentSvgMarkup();
    if (!svg) return;
    let frame = $('#ftPrintFrame');
    if (!frame) {
      frame = document.createElement('iframe');
      frame.id = 'ftPrintFrame';
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
      document.body.appendChild(frame);
    }
    const doc = frame.contentWindow.document;
    const title = currentDesign().code + ' · A3';
    doc.open();
    doc.write('<!doctype html><html><head><meta charset="utf-8"><title>' + title + '</title><style>'
      + '@page{size:A3 landscape;margin:0}html,body{margin:0;padding:0;background:#fff}'
      + 'svg{display:block;width:420mm;height:297mm}</style></head><body>' + svg + '</body></html>');
    doc.close();
    toast('打印视图已就绪 · 目标纸张 A3 横向 / 另存为 PDF');
    const prevFocus = document.activeElement;
    setTimeout(() => {
      try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (err) { console.warn('[print]', err); }
      // hand keyboard focus back to the main document so Esc / F11 keep working after printing
      try {
        window.focus();
        if (prevFocus && prevFocus !== document.body && typeof prevFocus.focus === 'function') prevFocus.focus({ preventScroll: true });
      } catch (err) { /* noop */ }
    }, 160);
  }

  function exportJson() {
    commitLoad();
    const p = ft.params, m = ft.metrics;
    const isWasher = p.type === 'washer';
    const data = {
      fastenerLibrary: 'FST-LIB',
      generatedAt: new Date().toISOString(),
      type: p.type,
      typeName: TYPES[p.type].name,
      standard: m.std,
      designation: m.designation,
      drawingCode: m.code,
      parameters: Object.assign({}, p),
      geometry: {
        nominalDiameter_mm: p.d,
        pitch_mm: isWasher ? null : m.pitch,
        pitchDiameter_mm: isWasher ? null : Number(m.d2.toFixed(3)),
        minorDiameter_mm: isWasher ? null : Number(m.d3.toFixed(3)),
        stressArea_mm2: isWasher ? Number(m.area.toFixed(3)) : Number(m.As.toFixed(3)),
        threadLength_mm: m.b != null ? m.b : null, gripLength_mm: m.shank != null ? m.shank : (p.type === 'bolt' ? p.L - p.b : null),
        acrossFlats_mm: m.s != null ? m.s : null, headHeight_mm: m.k != null ? m.k : null,
        headDiameter_mm: m.dk != null ? m.dk : null, socketSize_mm: m.sKey != null ? m.sKey : null,
        nutHeight_mm: m.m != null ? m.m : null, innerDiameter_mm: m.d1 != null ? m.d1 : null,
        outerDiameter_mm: m.d2 != null && p.type === 'washer' ? m.d2 : null, thickness_mm: m.h != null ? m.h : null,
        threadLengthStudEnd_mm: m.b1 != null ? m.b1 : null, threadLengthNutEnd_mm: m.b2 != null ? m.b2 : null,
        hookRadius_mm: m.hookR != null ? m.hookR : null, hookLeg_mm: m.legE != null ? m.legE : null,
        estimatedMass_g: Number(m.mass.toFixed(2))
      },
      mechanical: {
        preload_kN: p.load, frictionCoefficient: m.mu, tighteningTorque_Nm: m.torque != null ? Number(m.torque.toFixed(2)) : null,
        torqueCoefficient: m.K != null ? Number(m.K.toFixed(3)) : null, preloadStress_MPa: m.sigma != null ? Number(m.sigma.toFixed(2)) : null,
        proofStrength_MPa: m.proof, stressUtilization: m.sigma != null ? Number((m.sigma / m.proof).toFixed(3)) : null,
        bearingPressure_MPa: m.pB != null ? Number(m.pB.toFixed(2)) : null, allowableBearing_MPa: m.pAllow != null ? Number(m.pAllow.toFixed(1)) : null,
        bearingUtilization: m.pAllow ? Number((m.pB / m.pAllow).toFixed(3)) : null,
        engagementTurns: m.turns != null ? Number(m.turns.toFixed(2)) : null
      },
      material: {
        grade: p.grade, gradeLabel: m.gradeLabel, material: m.materialLabel,
        finish: p.finish, finishLabel: m.finishLabel
      },
      checks: m.checks.map((c) => ({ item: c.name, result: c.text, level: c.level })),
      status: m.status
    };
    const name = m.code + '-parametric.json';
    downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), name);
    toast('参数文件已导出 · ' + name);
  }

  function syncToMes() {
    commitLoad();
    const p = ft.params, m = ft.metrics;
    const payload = {
      type: p.type, typeName: TYPES[p.type].name, typeShort: m.typeShort, code: m.code,
      designation: m.designation, sizeLabel: m.sizeTag.replace('X', '×'), standard: m.std,
      gradeLabel: m.gradeLabel, finishLabel: m.finishLabel,
      preload_kN: p.load, torque_Nm: m.torque, effort_pct: m.utilization * 100,
      status: m.status,
      params: Object.assign({}, p),
      metrics: {
        d: p.d, pitch: m.pitch, d2: m.d2, d3: m.d3, As: m.As, sigma: m.sigma, proof: m.proof,
        utilization: m.utilization, bearingPressure: m.pB, allowableBearing: m.pAllow,
        mass_g: m.mass, torque: m.torque, friction: m.mu, engagementTurns: m.turns
      },
      checks: m.checks
    };
    closeFastener();
    const api = API();
    if (api && typeof api.syncFastener === 'function') api.syncFastener(payload);
    else toast('紧固件参数已同步至 MES · ' + m.designation, 3000);
  }

  /* ── open / close ──────────────────────────── */
  function openFastener(opts) {
    if (!ensureInit()) return;
    opts = opts || {};
    const wasOpen = ft.open;
    let next = null;
    if (opts.params) {
      next = normalizeFastener(opts.params, opts.type || (opts.params && opts.params.type));
    } else if (opts.type && TYPES[opts.type]) {
      if (!ft.params) next = freshParams(opts.type, { load: 25 });
      else if (ft.params.type !== opts.type) {
        next = ft.memory[opts.type]
          ? normalizeFastener(ft.memory[opts.type], opts.type)
          : (wasOpen ? carryParams(opts.type, ft.params) : freshParams(opts.type, { load: 25 }));
      }
    }
    if (!ft.params) {
      ft.params = next || normalizeFastener(freshParams(opts.type || 'bolt', { load: 25 }), opts.type);
    } else if (next) {
      ft.params = next;
    }
    ft.open = true;
    ft.type = ft.params.type;
    ft.memory[ft.type] = Object.assign({}, ft.params);
    ft.metrics = computeFastener(ft.params);
    ft.mode = 'model';
    ft.focus = false;
    ft.zoom = 1; ft.panX = 0; ft.panY = 0; ft.panning = false;
    resetView();
    renderFields();
    renderPresets();
    syncFields();
    syncOut();
    ftEl.root.classList.add('open');
    ftEl.root.setAttribute('aria-hidden', 'false');
    document.body.classList.add('designer-open');
    const api = API();
    if (api && typeof api.stopTour === 'function') api.stopTour(false);
    if (!ft.scene) initScene();
    rebuildMesh();
    refreshModeUI();
    if (!wasOpen) {
      requestAnimationFrame(() => {
        resize();
        if (ftEl.close) ftEl.close.focus({ preventScroll: true });
      });
    }
    if (opts.mode === 'drawing') {
      setMode('drawing');
    } else if (wasOpen) {
      requestAnimationFrame(() => {
        resize();
        if (ftEl.close) ftEl.close.focus({ preventScroll: true });
      });
    }
    if (ft.mode === 'model') ensureFastenerLoop();
    setTimeout(() => {
      if (ft.mode === 'drawing') layoutSheet(); else resize();
    }, 90);
  }

  function closeFastener() {
    if (!ft.open || !ftEl) return;
    ft.open = false;
    ft.dragging = false;
    ft.panning = false;
    ft.focus = false;
    ftEl.root.classList.remove('open', 'mode-drawing', 'dz-focus');
    ftEl.root.setAttribute('aria-hidden', 'true');
    if (!document.querySelector('#designer.open')) document.body.classList.remove('designer-open');
    if (ftEl.canvas) ftEl.canvas.style.cursor = 'grab';
  }

  function resetDefaults() {
    commitLoad();
    applyParams(freshParams(ft.params.type, {}));
    resetView();
    toast('参数已重置为默认设计 · ' + TYPES[ft.params.type].name);
  }

  /* ── events ────────────────────────────────── */
  function bindEvents() {
    if (ftEl.close) ftEl.close.addEventListener('click', closeFastener);
    $$('[data-fastener-close]').forEach((el) => el.addEventListener('click', closeFastener));
    if (ftEl.reset) ftEl.reset.addEventListener('click', resetDefaults);
    if (ftEl.exportBtn) ftEl.exportBtn.addEventListener('click', exportJson);
    if (ftEl.sync) ftEl.sync.addEventListener('click', syncToMes);
    ftEl.modeBtns.forEach((b) => b.addEventListener('click', () => setMode(b.dataset.ftMode)));
    if (ftEl.openDrawing) ftEl.openDrawing.addEventListener('click', () => setMode('drawing'));
    if (ftEl.backModel) ftEl.backModel.addEventListener('click', () => setMode('model'));
    if (ftEl.zoomIn) ftEl.zoomIn.addEventListener('click', () => setZoom(ft.zoom * 1.2));
    if (ftEl.zoomOut) ftEl.zoomOut.addEventListener('click', () => setZoom(ft.zoom / 1.2));
    if (ftEl.zoomFit) ftEl.zoomFit.addEventListener('click', fitSheet);
    if (ftEl.focus) ftEl.focus.addEventListener('click', () => setFocus());
    if (ftEl.exportSvg) ftEl.exportSvg.addEventListener('click', exportSvg);
    if (ftEl.exportPng) ftEl.exportPng.addEventListener('click', exportPng);
    if (ftEl.exportDxf) ftEl.exportDxf.addEventListener('click', exportDxf);
    if (ftEl.export3d) ftEl.export3d.addEventListener('click', export3dDxf);
    if (ftEl.renderPng3d) ftEl.renderPng3d.addEventListener('click', render3dPng);
    if (ftEl.printBtn) ftEl.printBtn.addEventListener('click', printSheet);

    // 3D orbit
    const canvas = ftEl.canvas;
    canvas.addEventListener('pointerdown', (e) => {
      if (!ft.open) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      ft.dragging = true;
      ft.lastX = e.clientX; ft.lastY = e.clientY;
      canvas.style.cursor = 'grabbing';
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!ft.dragging) return;
      const dx = e.clientX - ft.lastX, dy = e.clientY - ft.lastY;
      ft.lastX = e.clientX; ft.lastY = e.clientY;
      ft.view.azimuth -= dx * 0.008;
      ft.view.polar = clamp(ft.view.polar - dy * 0.006, 0.3, 2.15);
    });
    const endDrag = () => { ft.dragging = false; canvas.style.cursor = 'grab'; };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('pointerleave', () => { if (ft.dragging) endDrag(); });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => {
      if (!ft.open) return;
      e.preventDefault();
      ft.manualZoom = true;
      ft.view.radius = clamp(ft.view.radius * Math.exp(e.deltaY * 0.001), ft.fitRadius * 0.35, ft.fitRadius * 2.8);
    }, { passive: false });

    // sheet pan / zoom
    if (ftEl.sheetViewport) {
      const vp = ftEl.sheetViewport;
      vp.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        ft.panning = true;
        ft.panStartX = e.clientX; ft.panStartY = e.clientY;
        ft.panOX = ft.panX; ft.panOY = ft.panY;
        vp.classList.add('panning');
        try { vp.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
      });
      vp.addEventListener('pointermove', (e) => {
        if (!ft.panning) return;
        ft.panX = ft.panOX + (e.clientX - ft.panStartX);
        ft.panY = ft.panOY + (e.clientY - ft.panStartY);
        applySheetTransform();
      });
      const endPan = () => { ft.panning = false; vp.classList.remove('panning'); };
      vp.addEventListener('pointerup', endPan);
      vp.addEventListener('pointercancel', endPan);
      vp.addEventListener('wheel', (e) => {
        e.preventDefault();
        if (e.shiftKey) { ft.panX += e.deltaY * 0.7; applySheetTransform(); }
        else setZoom(ft.zoom * Math.exp(-e.deltaY * 0.0014));
      }, { passive: false });
      vp.addEventListener('dblclick', fitSheet);
    }
  }

  let resizeBound = false;
  function ensureInit() {
    if (ftEl) return true;
    if (!document.getElementById('fastener')) return false;
    grabEls();
    renderTypeGrid();
    bindEvents();
    if (!resizeBound) {
      resizeBound = true;
      global.addEventListener('resize', () => {
        if (!ft.open) return;
        if (ft.mode === 'drawing') layoutSheet(); else resize();
      });
    }
    return true;
  }

  /* Escape precedence: exit fullscreen sheet -> leave sheet -> close modal */
  function handleEscape() {
    if (!ft.open) return false;
    if (ft.focus) { setFocus(false); return true; }
    if (ft.mode === 'drawing') { setMode('model'); return true; }
    closeFastener();
    return true;
  }

  let ftLoopActive = false;
  let ftLastFrame = 0;
  function fastenerLoop(now) {
    if (!ft.open || ft.mode !== 'model') {
      ftLoopActive = false;
      ftLastFrame = 0;
      return;
    }
    const dt = Math.min(0.05, ftLastFrame ? (now - ftLastFrame) / 1000 : 0.016);
    ftLastFrame = now;
    updateFastener(dt);
    if (ft.open && ft.mode === 'model') {
      global.requestAnimationFrame(fastenerLoop);
    } else {
      ftLoopActive = false;
      ftLastFrame = 0;
    }
  }

  function ensureFastenerLoop() {
    if (ftLoopActive || !ft.open || ft.mode !== 'model') return;
    ftLoopActive = true;
    ftLastFrame = 0;
    global.requestAnimationFrame(fastenerLoop);
  }

  function boot() {
    if (!ensureInit()) return;
    const orderBtn = document.getElementById('orderFastenerBtn');
    if (orderBtn) orderBtn.addEventListener('click', () => { openFastener(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  global.FastenerDesigner = {
    open: openFastener,
    close: closeFastener,
    isOpen: () => ft.open,
    toggle: () => { ensureInit(); if (ft.open) closeFastener(); else openFastener(); },
    handleEscape,
    setType,
    setMode,
    setFocus,
    fit: fitSheet,
    update: updateFastener,
    exportSvg,
    exportPng,
    exportDxf,
    export3dDxf,
    render3dPng,
    render3d,
    build3dDxf,
    print: printSheet,
    exportJson,
    sync: syncToMes,
    state: ft,
    types: TYPE_KEYS,
    defaults: () => freshParams('bolt', {}),
    normalize: normalizeFastener,
    compute: (params) => computeFastener(normalizeFastener(params || ft.params)),
    buildSheet: (params) => {
      const p = normalizeFastener(params || ft.params);
      return Sheet.buildSheet(buildDesign(p, computeFastener(p)));
    },
    sheetDesign: () => currentDesign(),
    refresh: () => { if (ft.open) { applyParams(Object.assign({}, ft.params)); } }
  };
})(typeof window !== 'undefined' ? window : this);
