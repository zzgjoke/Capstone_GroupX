/* ============================================================
   NEXUS FASTENER SERIES · Parametric Fastener Core
   Data tables, parameter normalisation, engineering solver,
   design-data builder shared by the 3D UI, the sheet engine
   and the MES sync hook.
   ============================================================ */
(function (global) {
  'use strict';

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const roundTo = (v, step) => Math.round(Math.round(v / step) * step * 1e6) / 1e6;
  const fmt = (v, d) => {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    const p = Math.pow(10, d === undefined ? 2 : d);
    return String(Math.round(v * p) / p);
  };

  /* ── GB/T 193 / GB/T 196 粗牙普通螺纹 + GB/T 5782/6170/97.1 等标准件尺寸（mm） ── */
  const SIZES = {
    6:  { d: 6,  pitch: 1.0,  hexK: 4.0,  hexS: 10, nutM: 5.2,  nutS: 10, sDk: 10, sK: 6,  sKey: 5,  wD1: 6.4,  wD2: 12, wH: 1.6 },
    8:  { d: 8,  pitch: 1.25, hexK: 5.3,  hexS: 13, nutM: 6.8,  nutS: 13, sDk: 13, sK: 8,  sKey: 6,  wD1: 8.4,  wD2: 16, wH: 1.6 },
    10: { d: 10, pitch: 1.5,  hexK: 6.4,  hexS: 16, nutM: 8.4,  nutS: 16, sDk: 16, sK: 10, sKey: 8,  wD1: 10.5, wD2: 20, wH: 2.0 },
    12: { d: 12, pitch: 1.75, hexK: 7.5,  hexS: 18, nutM: 10.8, nutS: 18, sDk: 18, sK: 12, sKey: 10, wD1: 13,   wD2: 24, wH: 2.5 },
    14: { d: 14, pitch: 2.0,  hexK: 8.8,  hexS: 21, nutM: 12.8, nutS: 21, sDk: 21, sK: 14, sKey: 12, wD1: 15,   wD2: 28, wH: 2.5 },
    16: { d: 16, pitch: 2.0,  hexK: 10.0, hexS: 24, nutM: 14.8, nutS: 24, sDk: 24, sK: 16, sKey: 14, wD1: 17,   wD2: 30, wH: 3.0 },
    18: { d: 18, pitch: 2.5,  hexK: 11.5, hexS: 27, nutM: 15.8, nutS: 27, sDk: 27, sK: 18, sKey: 14, wD1: 19,   wD2: 34, wH: 3.0 },
    20: { d: 20, pitch: 2.5,  hexK: 12.5, hexS: 30, nutM: 18.0, nutS: 30, sDk: 30, sK: 20, sKey: 17, wD1: 21,   wD2: 37, wH: 3.0 },
    22: { d: 22, pitch: 2.5,  hexK: 14.0, hexS: 34, nutM: 19.4, nutS: 34, sDk: 33, sK: 22, sKey: 17, wD1: 23,   wD2: 39, wH: 3.0 },
    24: { d: 24, pitch: 3.0,  hexK: 15.0, hexS: 36, nutM: 21.5, nutS: 36, sDk: 36, sK: 24, sKey: 19, wD1: 25,   wD2: 44, wH: 4.0 }
  };
  /* GB/T 6172.1-2016 六角薄螺母（m）、GB/T 889.1-2015 1型非金属嵌件六角锁紧螺母（总高 m / 尼龙圈高） */
  const NUT_THIN_M = { 6: 3.2, 8: 4.0, 10: 5.0, 12: 6.0, 14: 7.0, 16: 8.0, 18: 9.0, 20: 10.0, 22: 11.0, 24: 12.0 };
  const NUT_LOCK_M = { 6: 6.0, 8: 8.0, 10: 10.0, 12: 12.0, 14: 14.0, 16: 16.0, 18: 18.0, 20: 20.0, 22: 22.0, 24: 24.0 };
  const NUT_LOCK_H = { 6: 1.6, 8: 2.0, 10: 2.5, 12: 3.0, 14: 3.2, 16: 3.6, 18: 4.0, 20: 4.4, 22: 4.8, 24: 5.2 };
  const SIZE_KEYS = Object.keys(SIZES).map(Number);
  const evenD = (v) => {
    const n = Number(v);
    if (!isFinite(n)) return 12;
    let best = SIZE_KEYS[0];
    for (let i = 0; i < SIZE_KEYS.length; i++) if (Math.abs(SIZE_KEYS[i] - n) < Math.abs(best - n)) best = SIZE_KEYS[i];
    return best;
  };

  /* ── strength classes / materials ──────────── */
  const BOLT_GRADES = {
    '4.8':  { proof: 310, tensile: 400, material: 'Q235 碳素钢' },
    '8.8':  { proof: 580, tensile: 800, material: '40Cr 合金钢' },
    '10.9': { proof: 830, tensile: 1040, material: '40Cr 合金钢' },
    '12.9': { proof: 970, tensile: 1220, material: '42CrMo 合金钢' },
    'A2-70': { proof: 450, tensile: 700, material: 'A2 奥氏体不锈钢' }
  };
  const NUT_GRADES = {
    '5':  { proof: 520, material: 'Q235 碳素钢' },
    '8':  { proof: 800, material: '45 钢' },
    '10': { proof: 1040, material: '40Cr 合金钢' },
    '12': { proof: 1150, material: '42CrMo 合金钢' },
    'A2-70': { proof: 450, material: 'A2 奥氏体不锈钢' }
  };
  const WASHER_GRADES = {
    '200HV': { allow: 200, material: 'Q235 钢', label: '200 HV 钢' },
    '300HV': { allow: 300, material: '45 钢', label: '300 HV 钢' },
    'A2':    { allow: 180, material: 'A2 不锈钢', label: 'A2 不锈钢' }
  };
  const FINISHES = {
    black:     { label: '发黑处理', mu: 0.14, color: 0x4d5963, roughness: 0.42, metalness: 0.86, short: 'Black' },
    zinc:      { label: '镀锌钝化', mu: 0.16, color: 0xc9d6dd, roughness: 0.24, metalness: 0.94, short: 'Zn' },
    dacromet:  { label: '达克罗涂层', mu: 0.12, color: 0xa9b4b7, roughness: 0.5, metalness: 0.72, short: 'Dac' },
    stainless: { label: '不锈钢本色', mu: 0.2, color: 0xd9e0e4, roughness: 0.22, metalness: 0.96, short: 'SS' }
  };

  /* ── type metadata / UI schema ─────────────── */
  const TYPES = {
    bolt: {
      id: 'bolt', code: 'HB', name: '六角头螺栓', short: '六角螺栓',
      std: 'GB/T 5782 / 5783', gradeKind: 'bolt',
      fields: {
        ranges: [
          { key: 'd', label: '公称直径', sym: 'd', unit: 'mm', min: 6, max: 24, step: 2, fmt: (v) => 'M' + v },
          { key: 'L', label: '公称长度', sym: 'L', unit: 'mm', min: 20, max: 160, step: 5 },
          { key: 'b', label: '螺纹长度', sym: 'b', unit: 'mm', min: 8, max: 160, step: 1, fullHint: true }
        ],
        selects: [
          { key: 'grade', label: '性能等级', options: 'grades' },
          { key: 'finish', label: '表面处理', options: 'finish' }
        ],
        load: { label: '预紧力', sym: 'F', unit: 'kN', hint: '设计夹紧力 0.5–200 kN' }
      },
      presets: [
        { name: 'M8×30 支架', values: { d: 8, L: 30, b: 22, grade: '8.8', finish: 'zinc', load: 12 } },
        { name: 'M12×50 通用', values: { d: 12, L: 50, b: 30, grade: '8.8', finish: 'zinc', load: 25 } },
        { name: 'M20×100 重载', values: { d: 20, L: 100, b: 46, grade: '10.9', finish: 'dacromet', load: 80 } }
      ]
    },
    socket: {
      id: 'socket', code: 'SH', name: '内六角圆柱头螺钉', short: '内六角螺钉',
      std: 'GB/T 70.1', gradeKind: 'bolt',
      fields: {
        ranges: [
          { key: 'd', label: '公称直径', sym: 'd', unit: 'mm', min: 6, max: 24, step: 2, fmt: (v) => 'M' + v },
          { key: 'L', label: '公称长度', sym: 'L', unit: 'mm', min: 15, max: 160, step: 5 },
          { key: 'dk', label: '头部直径', sym: 'dk', unit: 'mm', min: 8, max: 50, step: 0.5 },
          { key: 'k', label: '头部高度', sym: 'k', unit: 'mm', min: 4, max: 30, step: 0.5 },
          { key: 's', label: '内六角尺寸', sym: 's', unit: 'mm', min: 2.5, max: 25, step: 0.5 }
        ],
        selects: [
          { key: 'grade', label: '性能等级', options: 'grades' },
          { key: 'finish', label: '表面处理', options: 'finish' }
        ],
        load: { label: '预紧力', sym: 'F', unit: 'kN', hint: '设计夹紧力 0.5–200 kN' }
      },
      presets: [
        { name: 'M6×25 精密', values: { d: 6, L: 25, dk: 10, k: 6, s: 5, grade: '12.9', finish: 'black', load: 6 } },
        { name: 'M12×40 通用', values: { d: 12, L: 40, dk: 18, k: 12, s: 10, grade: '12.9', finish: 'black', load: 30 } },
        { name: 'M20×80 重载', values: { d: 20, L: 80, dk: 30, k: 20, s: 17, grade: '12.9', finish: 'dacromet', load: 90 } }
      ]
    },
    nut: {
      id: 'nut', code: 'HN', name: '六角螺母', short: '六角螺母',
      std: 'GB/T 6170 / 6172.1 / 889.1', gradeKind: 'nut',
      fields: {
        ranges: [
          { key: 'd', label: '公称直径', sym: 'd', unit: 'mm', min: 6, max: 24, step: 2, fmt: (v) => 'M' + v },
          { key: 'm', label: '螺母厚度', sym: 'm', unit: 'mm', min: 3, max: 40, step: 0.5 },
          { key: 's', label: '对边宽度', sym: 's', unit: 'mm', min: 8, max: 55, step: 0.5 }
        ],
        selects: [
          { key: 'nutStyle', label: '螺母型式', options: [['standard', '标准型 GB/T 6170'], ['thin', '薄型 GB/T 6172.1'], ['lock', '锁紧型 GB/T 889.1']] },
          { key: 'grade', label: '性能等级', options: 'grades' },
          { key: 'finish', label: '表面处理', options: 'finish', span: true }
        ],
        load: { label: '预紧力', sym: 'F', unit: 'kN', hint: '设计夹紧力 0.5–200 kN' }
      },
      presets: [
        { name: 'M8 标准', values: { d: 8, m: 6.8, s: 13, nutStyle: 'standard', grade: '8', finish: 'zinc', load: 12 } },
        { name: 'M12 锁紧', values: { d: 12, m: 12, s: 18, nutStyle: 'lock', grade: '10', finish: 'dacromet', load: 30 } },
        { name: 'M20 薄型', values: { d: 20, m: 10, s: 30, nutStyle: 'thin', grade: '8', finish: 'black', load: 60 } }
      ]
    },
    washer: {
      id: 'washer', code: 'PW', name: '平垫圈', short: '平垫圈',
      std: 'GB/T 97.1', gradeKind: 'washer',
      fields: {
        ranges: [
          { key: 'd', label: '公称规格', sym: 'd', unit: 'mm', min: 6, max: 24, step: 2, fmt: (v) => 'M' + v },
          { key: 'd1', label: '内径', sym: 'd1', unit: 'mm', min: 6, max: 30, step: 0.1 },
          { key: 'd2', label: '外径', sym: 'd2', unit: 'mm', min: 10, max: 72, step: 0.5 },
          { key: 'h', label: '厚度', sym: 'h', unit: 'mm', min: 0.5, max: 8, step: 0.1 }
        ],
        selects: [
          { key: 'grade', label: '硬度等级', options: 'grades' },
          { key: 'finish', label: '表面处理', options: 'finish' }
        ],
        load: { label: '轴向载荷', sym: 'F', unit: 'kN', hint: '被连接件压紧力 0.5–200 kN' }
      },
      presets: [
        { name: 'M6 轻型', values: { d: 6, d1: 6.4, d2: 12, h: 1.6, grade: '200HV', finish: 'zinc', load: 6 } },
        { name: 'M12 通用', values: { d: 12, d1: 13, d2: 24, h: 2.5, grade: '200HV', finish: 'zinc', load: 25 } },
        { name: 'M20 重型', values: { d: 20, d1: 21, d2: 37, h: 3, grade: '300HV', finish: 'dacromet', load: 80 } }
      ]
    },
    stud: {
      id: 'stud', code: 'DS', name: '双头螺柱', short: '双头螺柱',
      std: 'GB/T 897 / 898 / 899 / 900', gradeKind: 'bolt',
      fields: {
        ranges: [
          { key: 'd', label: '公称直径', sym: 'd', unit: 'mm', min: 6, max: 24, step: 2, fmt: (v) => 'M' + v },
          { key: 'L', label: '公称长度', sym: 'L', unit: 'mm', min: 30, max: 220, step: 5 },
          { key: 'b1', label: '旋入端长度', sym: 'b1', unit: 'mm', min: 6, max: 100, step: 1 },
          { key: 'b2', label: '螺母端长度', sym: 'b2', unit: 'mm', min: 8, max: 120, step: 1 }
        ],
        selects: [
          { key: 'grade', label: '性能等级', options: 'grades' },
          { key: 'finish', label: '表面处理', options: 'finish' }
        ],
        load: { label: '预紧力', sym: 'F', unit: 'kN', hint: '设计夹紧力 0.5–200 kN' }
      },
      presets: [
        { name: 'M10×80 通用', values: { d: 10, L: 80, b1: 10, b2: 13, grade: '8.8', finish: 'black', load: 20 } },
        { name: 'M16×120 重载', values: { d: 16, L: 120, b1: 16, b2: 20, grade: '8.8', finish: 'black', load: 40 } },
        { name: 'M24×200 重型', values: { d: 24, L: 200, b1: 24, b2: 30, grade: '10.9', finish: 'dacromet', load: 100 } }
      ]
    },
    anchor: {
      id: 'anchor', code: 'AB', name: '地脚螺栓', short: '地脚螺栓',
      std: 'GB/T 799', gradeKind: 'bolt',
      fields: {
        ranges: [
          { key: 'd', label: '公称直径', sym: 'd', unit: 'mm', min: 6, max: 24, step: 2, fmt: (v) => 'M' + v },
          { key: 'L', label: '埋入长度', sym: 'L', unit: 'mm', min: 100, max: 600, step: 10 },
          { key: 'b', label: '螺纹长度', sym: 'b', unit: 'mm', min: 20, max: 200, step: 5 }
        ],
        selects: [
          { key: 'grade', label: '性能等级', options: 'grades' },
          { key: 'finish', label: '表面处理', options: 'finish' }
        ],
        load: { label: '预紧力', sym: 'F', unit: 'kN', hint: '设计夹紧力 0.5–200 kN' }
      },
      presets: [
        { name: 'M12×250 设备', values: { d: 12, L: 250, b: 50, grade: '4.8', finish: 'zinc', load: 18 } },
        { name: 'M16×300 通用', values: { d: 16, L: 300, b: 70, grade: '8.8', finish: 'zinc', load: 30 } },
        { name: 'M24×500 重型', values: { d: 24, L: 500, b: 100, grade: '8.8', finish: 'dacromet', load: 80 } }
      ]
    }
  };
  const TYPE_KEYS = ['bolt', 'socket', 'nut', 'washer', 'stud', 'anchor'];

  const TYPE_DEFAULTS = {
    bolt:   { d: 12, L: 50,  grade: '8.8',   finish: 'zinc',  load: 25 },
    socket: { d: 12, L: 40,  grade: '12.9',  finish: 'black', load: 30 },
    nut:    { d: 12,        grade: '8',     finish: 'zinc',  load: 25 },
    washer: { d: 12,        grade: '200HV', finish: 'zinc',  load: 25 },
    stud:   { d: 16, L: 120, grade: '8.8',   finish: 'black', load: 40 },
    anchor: { d: 16, L: 300, grade: '8.8',   finish: 'zinc',  load: 30 }
  };

  function gradesFor(type) {
    const kind = TYPES[type].gradeKind;
    if (kind === 'nut') return NUT_GRADES;
    if (kind === 'washer') return WASHER_GRADES;
    return BOLT_GRADES;
  }
  function gradeOptions(type) {
    const kind = TYPES[type].gradeKind;
    if (kind === 'nut') return Object.keys(NUT_GRADES).map((k) => [k, k + ' 级 · σp ' + NUT_GRADES[k].proof]);
    if (kind === 'washer') return Object.keys(WASHER_GRADES).map((k) => [k, WASHER_GRADES[k].label]);
    return Object.keys(BOLT_GRADES).map((k) => [k, k + (k === 'A2-70' ? '' : ' 级') + ' · σp ' + BOLT_GRADES[k].proof]);
  }
  function finishOptions() {
    return Object.keys(FINISHES).map((k) => [k, FINISHES[k].label]);
  }
  function gradeText(grade) {
    return grade === 'A2-70' ? 'A2-70' : grade + ' 级';
  }
  const lockHFor = (d) => {
    const k = evenD(d);
    return NUT_LOCK_H[k] !== undefined ? NUT_LOCK_H[k] : roundTo(0.2 * k, 0.5);
  };
  function nutDefaultM(d, style) {
    const k = evenD(d);
    const S = SIZES[k];
    if (style === 'thin') return NUT_THIN_M[k] !== undefined ? NUT_THIN_M[k] : roundTo(0.55 * k, 0.5);
    if (style === 'lock') return NUT_LOCK_M[k] !== undefined ? NUT_LOCK_M[k] : roundTo(0.8 * k + lockHFor(k), 0.5);
    return S.nutM;
  }

  /* ── parameter factories ───────────────────── */
  function baseParams(type, base) {
    type = TYPES[type] ? type : 'bolt';
    base = base || {};
    const def = TYPE_DEFAULTS[type];
    const d = evenD(base.d !== undefined ? base.d : def.d);
    const S = SIZES[d];
    const p = { type, d };
    p.grade = gradesFor(type)[base.grade] ? base.grade : def.grade;
    p.finish = FINISHES[base.finish] ? base.finish : def.finish;
    p.load = clamp(Number(base.load !== undefined && isFinite(Number(base.load)) ? Number(base.load) : def.load), 0.5, 200);
    if (type === 'bolt') {
      p.L = 50; p.b = Math.min(p.L, 2 * d + 6);
    } else if (type === 'socket') {
      p.L = 40; p.dk = S.sDk; p.k = S.sK; p.s = S.sKey;
    } else if (type === 'nut') {
      p.nutStyle = 'standard'; p.m = S.nutM; p.s = S.nutS;
    } else if (type === 'washer') {
      p.d1 = S.wD1; p.d2 = S.wD2; p.h = S.wH;
    } else if (type === 'stud') {
      p.L = 120; p.b1 = d; p.b2 = Math.ceil(1.25 * d);
    } else if (type === 'anchor') {
      p.L = 300; p.b = clamp(Math.round((4 * d + 10) / 5) * 5, 30, p.L - 30);
    }
    return p;
  }

  function freshParams(type, base) {
    const t = TYPES[type] ? type : 'bolt';
    return normalizeFastener(baseParams(t, base), t);
  }

  function carryParams(type, cur) {
    // keep the shared context (diameter, load, finish, compatible grade) when switching type
    const base = { d: cur.d, load: cur.load, finish: cur.finish };
    if (gradesFor(type)[cur.grade]) base.grade = cur.grade;
    return freshParams(type, base);
  }

  function normalizeFastener(raw, typeHint) {
    raw = raw || {};
    const type = TYPES[raw.type] ? raw.type : (TYPES[typeHint] ? typeHint : 'bolt');
    const def = baseParams(type, {});
    const src = Object.assign({}, def, raw, { type });
    const num = (k) => {
      const v = Number(src[k]);
      return isFinite(v) && src[k] !== '' && src[k] !== null ? v : def[k];
    };
    const out = { type };
    out.d = evenD(src.d !== undefined ? src.d : def.d);
    const S = SIZES[out.d];
    const gmap = gradesFor(type);
    out.grade = gmap[src.grade] ? src.grade : def.grade;
    out.finish = FINISHES[src.finish] ? src.finish : def.finish;
    out.load = clamp(roundTo(num('load'), 0.5), 0.5, 200);

    if (type === 'bolt') {
      out.L = clamp(roundTo(num('L'), 5), 20, 160);
      const lo = Math.min(out.L, Math.max(8, Math.ceil(3 * S.pitch)));
      out.b = clamp(Math.round(num('b')), lo, out.L);
    } else if (type === 'socket') {
      out.L = clamp(roundTo(num('L'), 5), 15, 160);
      out.dk = clamp(roundTo(num('dk'), 0.5), roundTo(Math.max(8, 1.3 * out.d), 0.5), roundTo(Math.min(50, 2.2 * out.d), 0.5));
      out.k = clamp(roundTo(num('k'), 0.5), 4, 30);
      const sMax = roundTo(Math.min(25, Math.max(3, out.dk * 0.75)), 0.5);
      out.s = clamp(roundTo(num('s'), 0.5), 2.5, sMax);
    } else if (type === 'nut') {
      out.nutStyle = ['standard', 'thin', 'lock'].indexOf(src.nutStyle) >= 0 ? src.nutStyle : 'standard';
      const sLo = Math.max(8, roundTo(1.1 * out.d, 0.5)), sHi = Math.min(55, roundTo(2.0 * out.d, 0.5));
      out.s = clamp(roundTo(num('s'), 0.5), sLo, sHi);
      let mLo = Math.max(3, roundTo(0.35 * out.d, 0.5));
      if (out.nutStyle === 'lock') mLo = Math.max(mLo, lockHFor(out.d) + 4);
      const mHi = Math.min(40, Math.max(mLo, roundTo(1.8 * out.d + (out.nutStyle === 'lock' ? 2 : 0), 0.5)));
      out.m = clamp(roundTo(num('m'), 0.5), mLo, mHi);
    } else if (type === 'washer') {
      const d1Lo = roundTo(out.d + 0.1, 0.1), d1Hi = roundTo(Math.min(out.d + 3, 30), 0.1);
      out.d1 = clamp(roundTo(num('d1'), 0.1), d1Lo, d1Hi);
      out.d2 = clamp(roundTo(num('d2'), 0.5), roundTo(out.d1 + 2.0, 0.5), 72);
      out.h = clamp(roundTo(num('h'), 0.1), 0.5, 8);
    } else if (type === 'stud') {
      out.L = clamp(roundTo(num('L'), 5), 30, 220);
      let b1 = clamp(Math.round(num('b1')), 6, Math.min(100, out.L - 12));
      let b2 = clamp(Math.round(num('b2')), 6, Math.min(120, out.L - 12));
      const maxSum = out.L - 2;
      if (b1 + b2 > maxSum) b2 = Math.max(6, maxSum - b1);
      if (b1 + b2 > maxSum) b1 = Math.max(6, maxSum - b2);
      out.b1 = b1; out.b2 = b2;
    } else if (type === 'anchor') {
      out.L = clamp(roundTo(num('L'), 10), 100, 600);
      out.b = clamp(roundTo(num('b'), 5), 20, Math.max(20, Math.min(200, out.L - 30)));
    }
    return out;
  }

  /* nominal-diameter driven re-derivation */
  function nominalChanged(type, raw, newD) {
    const p = Object.assign({}, raw, { d: newD });
    const S = SIZES[evenD(newD)];
    if (type === 'bolt') {
      p.b = Math.min(p.L, 2 * p.d + 6);
    } else if (type === 'socket') {
      p.dk = S.sDk; p.k = S.sK; p.s = S.sKey;
    } else if (type === 'nut') {
      p.s = S.nutS; p.m = nutDefaultM(p.d, p.nutStyle);
    } else if (type === 'washer') {
      p.d1 = S.wD1; p.d2 = S.wD2; p.h = S.wH;
    } else if (type === 'stud') {
      p.b1 = p.d; p.b2 = Math.ceil(1.25 * p.d);
    } else if (type === 'anchor') {
      p.b = clamp(Math.round((4 * p.d + 10) / 5) * 5, 30, p.L - 30);
    }
    return normalizeFastener(p, type);
  }

  function styleChanged(raw, style) {
    const p = Object.assign({}, raw, { nutStyle: style });
    p.m = nutDefaultM(p.d, style);
    return normalizeFastener(p, raw.type);
  }

  /* dynamic slider limits (keeps the range input in step with coupled parameters) */
  function rangeFor(type, key, p) {
    const S = SIZES[p.d];
    const f = TYPES[type].fields.ranges.find((r) => r.key === key);
    const base = { min: f.min, max: f.max, step: f.step };
    if (type === 'bolt' && key === 'b') {
      base.min = Math.min(p.L, Math.max(8, Math.ceil(3 * S.pitch)));
      base.max = p.L;
    } else if (type === 'socket' && key === 'dk') {
      base.min = roundTo(Math.max(8, 1.3 * p.d), 0.5);
      base.max = roundTo(Math.min(50, 2.2 * p.d), 0.5);
    } else if (type === 'socket' && key === 's') {
      base.max = roundTo(Math.min(25, Math.max(3, p.dk * 0.75)), 0.5);
    } else if (type === 'nut' && key === 's') {
      base.min = Math.max(8, roundTo(1.1 * p.d, 0.5));
      base.max = Math.min(55, roundTo(2.0 * p.d, 0.5));
    } else if (type === 'nut' && key === 'm') {
      let lo = Math.max(3, roundTo(0.35 * p.d, 0.5));
      if (p.nutStyle === 'lock') lo = Math.max(lo, lockHFor(p.d) + 4);
      base.min = lo;
      base.max = Math.min(40, Math.max(lo, roundTo(1.8 * p.d + (p.nutStyle === 'lock' ? 2 : 0), 0.5)));
    } else if (type === 'washer' && key === 'd1') {
      base.min = roundTo(p.d + 0.1, 0.1);
      base.max = roundTo(Math.min(p.d + 3, 30), 0.1);
    } else if (type === 'washer' && key === 'd2') {
      base.min = roundTo(p.d1 + 2.0, 0.5);
      base.max = 72;
    } else if (type === 'stud' && key === 'b1') {
      base.max = Math.min(100, p.L - 12);
    } else if (type === 'stud' && key === 'b2') {
      base.max = Math.min(120, p.L - 12);
    } else if (type === 'anchor' && key === 'b') {
      base.max = Math.max(20, Math.min(200, p.L - 30));
    }
    return base;
  }

  /* ── engineering solver ────────────────────── */
  function checkStress(sigma, proof) {
    const u = sigma / proof;
    const pct = (u * 100).toFixed(0) + '%';
    if (u <= 0.85) return { name: '预紧应力 σ/σp', text: pct + ' · 通过', level: 'ok', ratio: u };
    if (u <= 1.0) return { name: '预紧应力 σ/σp', text: pct + ' · 偏高', level: 'warn', ratio: u };
    return { name: '预紧应力 σ/σp', text: pct + ' · 超限', level: 'bad', ratio: u };
  }
  function checkBearing(pB, pAllow, name) {
    const u = pB / pAllow;
    const pct = (u * 100).toFixed(0) + '%';
    const label = name || '支承面压应力';
    if (u <= 0.85) return { name: label, text: pct + ' · 通过', level: 'ok', ratio: u };
    if (u <= 1.0) return { name: label, text: pct + ' · 偏高', level: 'warn', ratio: u };
    return { name: label, text: pct + ' · 超限', level: 'bad', ratio: u };
  }
  function checkMin(name, v, okAt, warnAt, textOf, okWord) {
    const t = textOf ? textOf(v) : fmt(v, 2);
    const w = okWord ? okWord.replace('·', '').trim() : '通过';
    if (v >= okAt) return { name, text: t + ' · ' + w, level: 'ok', ratio: v };
    if (v >= warnAt) return { name, text: t + ' · ' + (w === '足够' ? '偏短' : '偏低'), level: 'warn', ratio: v };
    return { name, text: t + ' · 不足', level: 'bad', ratio: v };
  }
  function checkMax(name, v, okAt, warnAt, textOf, okWord) {
    const t = textOf ? textOf(v) : fmt(v, 2);
    const w = okWord ? okWord.replace('·', '').trim() : '通过';
    if (v <= okAt) return { name, text: t + ' · ' + w, level: 'ok', ratio: v };
    if (v <= warnAt) return { name, text: t + ' · 偏大', level: 'warn', ratio: v };
    return { name, text: t + ' · 过大', level: 'bad', ratio: v };
  }

  function computeFastener(p) {
    const t = p.type;
    const S = SIZES[p.d];
    const d = p.d, pitch = S.pitch, L = p.L;
    const d2 = d - 0.6495 * pitch;
    const d3 = d - 1.2269 * pitch;
    const As = Math.PI / 4 * Math.pow(d - 0.9382 * pitch, 2);
    const root = d3;
    const finish = FINISHES[p.finish] || FINISHES.zinc;
    const mu = finish.mu;
    const F = p.load * 1000;
    const massOf = (vol) => vol * 7.85e-6 * 1000; // grams
    const cos30 = Math.cos(Math.PI / 6);
    const torqueOf = (dn) => F * (pitch / (2 * Math.PI) + mu * d2 / (2 * cos30) + mu * dn / 2) / 1000;

    const base = {
      d, pitch, d2, d3, root, As, F, mu,
      finishLabel: finish.label, gradeLabel: gradeText(p.grade),
      typeName: TYPES[t].name, typeShort: TYPES[t].short, std: TYPES[t].std
    };
    let m;

    if (t === 'bolt') {
      const g = BOLT_GRADES[p.grade];
      const s = S.hexS, k = S.hexK, b = p.b, full = b >= L - 0.01;
      const dHole = d + (d >= 10 ? 1.5 : 1.0);
      const dw = 0.92 * s;
      const dn = (dw + dHole) / 2;
      const T = torqueOf(dn);
      const K = T * 1000 / (F * d);
      const sigma = F / As, util = sigma / g.proof;
      const Ab = Math.PI / 4 * (dw * dw - dHole * dHole);
      const pB = F / Ab, pAllow = 0.9 * g.proof;
      const grip = L - b;
      const vol = Math.PI / 4 * d * d * L * (full ? 0.88 : 0.91) + 0.866 * s * s * k * 0.92;
      const mass = massOf(vol);
      m = Object.assign({}, base, {
        s, k, b, full, dHole, dw, dn, torque: T, K, sigma, proof: g.proof, utilization: util, pB, pAllow, mass,
        designation: '六角头螺栓 M' + d + '×' + L + ' ' + gradeText(p.grade) + ' · ' + finish.label,
        std: full ? 'GB/T 5783' : 'GB/T 5782',
        materialLabel: g.material,
        cards: [
          { label: '螺纹规格', value: 'M' + d, code: '粗牙 · P ' + fmt(pitch, 2) },
          { label: '应力截面积', value: fmt(As, 1), code: 'As / mm²' },
          { label: '预紧力', value: fmt(p.load, 1), code: 'F / kN' },
          { label: '拧紧扭矩', value: fmt(T, 1), code: 'T / N·m' },
          { label: '拧紧系数', value: fmt(K, 2), code: 'K = T / (F·d)' },
          { label: '预紧应力', value: fmt(sigma, 0), code: 'σ / MPa' },
          { label: '应力利用率', value: (util * 100).toFixed(0) + '%', code: 'σ / σp' },
          { label: '单件质量', value: mass < 10 ? fmt(mass, 1) : fmt(mass, 0), code: 'm / g' }
        ],
        tableRows: [
          ['公称直径 d', 'M' + d, '—'], ['螺距 P', fmt(pitch, 2), 'mm'], ['公称长度 L', fmt(L, 0), 'mm'],
          ['螺纹长度 b', full ? '全螺纹' : fmt(b, 1), full ? '—' : 'mm'], ['对边宽度 s', fmt(s, 1), 'mm'],
          ['头部高度 k', fmt(k, 1), 'mm'], ['性能等级', p.grade, '—'], ['表面处理', finish.label, '—'],
          ['预紧力 F', fmt(p.load, 1), 'kN'], ['拧紧扭矩 T', fmt(T, 1), 'N·m'], ['应力截面积 As', fmt(As, 1), 'mm²'],
          ['预紧应力 σ', fmt(sigma, 0), 'MPa'], ['单件质量 m', fmt(mass, 1), 'g']
        ],
        checks: [
          checkStress(sigma, g.proof),
          checkBearing(pB, pAllow, '支承面压应力'),
          checkMin('螺纹长度 b', b, S.nutM, 0.8 * S.nutM, (v) => fmt(v, 0) + ' mm', ' · 足够'),
          checkMax('杆部细长比 L/d', L / d, 10, 14, (v) => fmt(v, 1), ' · 通过'),
          checkMin('对边宽度比 s/d', s / d, 1.4, 1.25, (v) => fmt(v, 2), ' · 通过')
        ]
      });
      m.mechanics = 'σ = F/As = ' + fmt(p.load, 1) + ' kN / ' + fmt(As, 1) + ' mm² = ' + fmt(sigma, 0) + ' MPa · [σp] ' + g.proof + ' MPa\n' +
        'T = ' + fmt(T, 1) + ' N·m · K = ' + fmt(K, 2) + ' · d2 ' + fmt(d2, 2) + ' · d3 ' + fmt(d3, 2) + ' · ' + (full ? '全螺纹' : '光杆 l = ' + fmt(grip, 1) + ' mm');
      m.notes = [
        '未注尺寸公差按 GB/T 3103.1 m 级执行，螺纹公差带 6g。',
        '性能等级 ' + p.grade + '，保证载荷与硬度按 GB/T 3098.1 验收。',
        '表面处理：' + finish.label + '，镀层厚度与驱氢按工艺规范执行。',
        '粗牙普通螺纹 P = ' + fmt(pitch, 2) + ' mm，螺纹表面不得有裂纹、毛刺。',
        '拧紧扭矩 T = ' + fmt(T, 1) + ' N·m（μ = ' + fmt(mu, 2) + '，扭矩法拧紧），按 50% 预紧力复核。'
      ];
    } else if (t === 'socket') {
      const g = BOLT_GRADES[p.grade];
      const dk = p.dk, k = p.k, sKey = p.s, b = L;
      const dHole = d + (d >= 10 ? 1.5 : 1.0);
      const dw = dk, dn = (dw + dHole) / 2;
      const T = torqueOf(dn);
      const K = T * 1000 / (F * d);
      const sigma = F / As, util = sigma / g.proof;
      const Ab = Math.PI / 4 * (dw * dw - dHole * dHole);
      const pB = F / Ab, pAllow = 0.9 * g.proof;
      const vol = Math.PI / 4 * d * d * L * 0.86 + Math.PI / 4 * dk * dk * k - 0.866 * sKey * sKey * 0.62 * k;
      const mass = massOf(vol);
      m = Object.assign({}, base, {
        dk, k, sKey, s: sKey, b, full: true, dHole, dw, dn, torque: T, K, sigma, proof: g.proof, utilization: util, pB, pAllow, mass,
        designation: '内六角圆柱头螺钉 M' + d + '×' + L + ' ' + gradeText(p.grade) + ' · ' + finish.label,
        std: 'GB/T 70.1', materialLabel: g.material,
        cards: [
          { label: '螺纹规格', value: 'M' + d + '×' + L, code: '全螺纹 · P ' + fmt(pitch, 2) },
          { label: '应力截面积', value: fmt(As, 1), code: 'As / mm²' },
          { label: '头部直径', value: fmt(dk, 1), code: 'dk / mm' },
          { label: '头部高度', value: fmt(k, 1), code: 'k / mm' },
          { label: '内六角', value: fmt(sKey, 1), code: 's / mm' },
          { label: '预紧力', value: fmt(p.load, 1), code: 'F / kN' },
          { label: '拧紧扭矩', value: fmt(T, 1), code: 'T / N·m' },
          { label: '单件质量', value: mass < 10 ? fmt(mass, 1) : fmt(mass, 0), code: 'm / g' }
        ],
        tableRows: [
          ['公称直径 d', 'M' + d, '—'], ['螺距 P', fmt(pitch, 2), 'mm'], ['公称长度 L', fmt(L, 0), 'mm'],
          ['头部直径 dk', fmt(dk, 1), 'mm'], ['头部高度 k', fmt(k, 1), 'mm'], ['内六角尺寸 s', fmt(sKey, 1), 'mm'],
          ['性能等级', p.grade, '—'], ['表面处理', finish.label, '—'], ['预紧力 F', fmt(p.load, 1), 'kN'],
          ['拧紧扭矩 T', fmt(T, 1), 'N·m'], ['应力截面积 As', fmt(As, 1), 'mm²'], ['预紧应力 σ', fmt(sigma, 0), 'MPa'],
          ['单件质量 m', fmt(mass, 1), 'g']
        ],
        checks: [
          checkStress(sigma, g.proof),
          checkBearing(pB, pAllow, '支承面压应力'),
          checkMin('头部尺寸比 dk/d', dk / d, 1.45, 1.3, (v) => fmt(v, 2), ' · 通过'),
          checkMin('头部高度比 k/d', k / d, 0.75, 0.6, (v) => fmt(v, 2), ' · 通过'),
          checkMax('杆部细长比 L/d', L / d, 10, 14, (v) => fmt(v, 1), ' · 通过')
        ]
      });
      m.mechanics = 'σ = F/As = ' + fmt(p.load, 1) + ' kN / ' + fmt(As, 1) + ' mm² = ' + fmt(sigma, 0) + ' MPa · [σp] ' + g.proof + ' MPa\n' +
        'T = ' + fmt(T, 1) + ' N·m · K = ' + fmt(K, 2) + ' · dk ' + fmt(dk, 1) + ' · k ' + fmt(k, 1) + ' · 内六角 ' + fmt(sKey, 1) + ' mm';
      m.notes = [
        '未注尺寸公差按 GB/T 3103.1 A 级执行，螺纹公差带 6g。',
        '性能等级 ' + p.grade + '，内六角孔不得有裂纹、毛刺与滑牙缺陷。',
        '表面处理：' + finish.label + '，镀层厚度 8–12 μm，驱氢按工艺规范执行。',
        '头部支承面与杆部轴线垂直度 ≤ 0.02 mm，头部全跳动 ≤ 0.05 mm。',
        '拧紧扭矩 T = ' + fmt(T, 1) + ' N·m（μ = ' + fmt(mu, 2) + '），按 50% 预紧力复核。'
      ];
    } else if (t === 'nut') {
      const g = NUT_GRADES[p.grade];
      const s = p.s, mTot = p.m;
      const lockH = p.nutStyle === 'lock' ? lockHFor(d) : 0;
      const bodyH = mTot - lockH;
      const dHole = d + (d >= 10 ? 1.5 : 1.0);
      const dw = 0.95 * s, dn = (dw + dHole) / 2;
      const T = torqueOf(dn);
      const K = T * 1000 / (F * d);
      const sigma = F / As, util = sigma / g.proof;
      const Ab = Math.PI / 4 * (dw * dw - dHole * dHole);
      const pB = F / Ab, pAllow = 0.85 * g.proof;
      const turns = bodyH / pitch;
      const vol = (0.866 * s * s * 0.93 - Math.PI / 4 * Math.pow(d3 + 0.4 * pitch, 2)) * mTot;
      const mass = massOf(vol);
      const styleName = p.nutStyle === 'thin' ? '薄型六角螺母' : (p.nutStyle === 'lock' ? '锁紧六角螺母' : '六角螺母');
      const std = p.nutStyle === 'thin' ? 'GB/T 6172.1' : (p.nutStyle === 'lock' ? 'GB/T 889.1' : 'GB/T 6170');
      m = Object.assign({}, base, {
        s, m: mTot, bodyH, lockH, dw, dn, torque: T, K, sigma, proof: g.proof, utilization: util, pB, pAllow, turns, mass,
        designation: styleName + ' M' + d + ' ' + gradeText(p.grade) + ' · ' + finish.label,
        std, materialLabel: g.material,
        cards: [
          { label: '螺纹规格', value: 'M' + d, code: '粗牙 · P ' + fmt(pitch, 2) },
          { label: '对边宽度', value: fmt(s, 1), code: 's / mm' },
          { label: '螺母厚度', value: fmt(mTot, 1), code: 'm / mm' },
          { label: '旋合圈数', value: fmt(turns, 1), code: 'm / P' },
          { label: '预紧力', value: fmt(p.load, 1), code: 'F / kN' },
          { label: '拧紧扭矩', value: fmt(T, 1), code: 'T / N·m' },
          { label: '预紧应力', value: fmt(sigma, 0), code: 'σ / MPa' },
          { label: '单件质量', value: mass < 10 ? fmt(mass, 1) : fmt(mass, 0), code: 'm / g' }
        ],
        tableRows: [
          ['公称直径 d', 'M' + d, '—'], ['螺距 P', fmt(pitch, 2), 'mm'], ['对边宽度 s', fmt(s, 1), 'mm'],
          ['螺母厚度 m', fmt(mTot, 1), 'mm'], ['型式和尺寸', p.nutStyle === 'thin' ? '薄型' : (p.nutStyle === 'lock' ? '锁紧型' : '标准型'), '—'],
          ['性能等级', p.grade, '—'], ['表面处理', finish.label, '—'], ['预紧力 F', fmt(p.load, 1), 'kN'],
          ['拧紧扭矩 T', fmt(T, 1), 'N·m'], ['旋合圈数 m/P', fmt(turns, 1), '圈'], ['应力截面积 As', fmt(As, 1), 'mm²'],
          ['预紧应力 σ', fmt(sigma, 0), 'MPa'], ['单件质量 m', fmt(mass, 1), 'g']
        ],
        checks: [
          checkStress(sigma, g.proof),
          checkBearing(pB, pAllow, '支承面压应力'),
          checkMin('旋合圈数 m/P', turns, 5, 4, (v) => fmt(v, 1) + ' 圈', ' · 通过'),
          checkMin('对边宽度比 s/d', s / d, 1.45, 1.25, (v) => fmt(v, 2), ' · 通过'),
          checkMin('厚度比 m/d', mTot / d, 0.7, 0.5, (v) => fmt(v, 2), ' · 通过')
        ]
      });
      m.mechanics = 'σ = F/As = ' + fmt(p.load, 1) + ' kN / ' + fmt(As, 1) + ' mm² = ' + fmt(sigma, 0) + ' MPa · [σp] ' + g.proof + ' MPa\n' +
        'T = ' + fmt(T, 1) + ' N·m · K = ' + fmt(K, 2) + ' · 旋合 ' + fmt(turns, 1) + ' 圈' + (lockH ? ' · 锁紧圈 ' + fmt(lockH, 1) + ' mm' : '');
      m.notes = [
        '未注尺寸公差按 GB/T 3103.1 m 级执行，螺纹公差带 6H。',
        '性能等级 ' + p.grade + '，保证载荷与硬度按 GB/T 3098.2 验收。',
        '表面处理：' + finish.label + '，镀层厚度与驱氢按工艺规范执行。' + (p.nutStyle === 'lock' ? '尼龙锁紧圈应完整、无气泡。' : ''),
        '螺母支承面与螺纹轴线垂直度 ≤ 0.03 mm，锐边倒钝。',
        '匹配螺栓预紧至 T = ' + fmt(T, 1) + ' N·m（μ = ' + fmt(mu, 2) + '），按 50% 预紧力复核。'
      ];
    } else if (t === 'washer') {
      const g = WASHER_GRADES[p.grade];
      const d1 = p.d1, d2 = p.d2, h = p.h;
      const area = Math.PI / 4 * (d2 * d2 - d1 * d1);
      const pB = F / area, pAllow = g.allow;
      const clearance = (d1 - d) / 2;
      const vol = area * h * 0.985;
      const mass = massOf(vol);
      let cCheck;
      if (clearance >= 0.15 && clearance <= 0.6) cCheck = { name: '内径间隙 c', text: fmt(clearance, 2) + ' mm · 通过', level: 'ok' };
      else if (clearance >= 0.05 && clearance <= 0.9) cCheck = { name: '内径间隙 c', text: fmt(clearance, 2) + ' mm · 偏离', level: 'warn' };
      else cCheck = { name: '内径间隙 c', text: fmt(clearance, 2) + ' mm · 超限', level: 'bad' };
      const rd = d2 / d, rh = h / d;
      const rdCheck = checkMin('外径比 d2/d', rd, 1.8, 1.5, (v) => fmt(v, 2), ' · 通过');
      let rhCheck;
      if (rh >= 0.1 && rh <= 0.3) rhCheck = { name: '厚度比 h/d', text: fmt(rh, 3) + ' · 通过', level: 'ok' };
      else if (rh >= 0.06 && rh <= 0.4) rhCheck = { name: '厚度比 h/d', text: fmt(rh, 3) + ' · 偏离', level: 'warn' };
      else rhCheck = { name: '厚度比 h/d', text: fmt(rh, 3) + ' · 超限', level: 'bad' };
      m = Object.assign({}, base, {
        d1, d2, h, area, pB, pAllow, clearance, torque: null, K: null, sigma: null, proof: null, utilization: pB / pAllow, mass,
        designation: '平垫圈 ' + d + ' ' + g.label + ' · ' + finish.label,
        std: 'GB/T 97.1', materialLabel: g.material, gradeLabel: g.label,
        cards: [
          { label: '公称规格', value: 'M' + d, code: '适配螺纹' },
          { label: '内径', value: fmt(d1, 1), code: 'd1 / mm' },
          { label: '外径', value: fmt(d2, 1), code: 'd2 / mm' },
          { label: '厚度', value: fmt(h, 1), code: 'h / mm' },
          { label: '支承面积', value: fmt(area, 1), code: 'A / mm²' },
          { label: '支承面压应力', value: fmt(pB, 1), code: 'p / MPa' },
          { label: '内径间隙', value: fmt(clearance, 2), code: 'c / mm' },
          { label: '单件质量', value: mass < 10 ? fmt(mass, 1) : fmt(mass, 0), code: 'm / g' }
        ],
        tableRows: [
          ['公称规格', 'M' + d, '—'], ['内径 d1', fmt(d1, 1), 'mm'], ['外径 d2', fmt(d2, 1), 'mm'], ['厚度 h', fmt(h, 1), 'mm'],
          ['硬度等级', g.label, '—'], ['表面处理', finish.label, '—'], ['轴向载荷 F', fmt(p.load, 1), 'kN'],
          ['支承面积 A', fmt(area, 1), 'mm²'], ['支承面压应力 p', fmt(pB, 1), 'MPa'], ['内径间隙 c', fmt(clearance, 2), 'mm'],
          ['单件质量 m', fmt(mass, 1), 'g']
        ],
        checks: [
          checkBearing(pB, pAllow, '支承面压应力'),
          cCheck,
          rdCheck,
          rhCheck
        ]
      });
      m.mechanics = 'p = F/A = ' + fmt(p.load, 1) + ' kN / ' + fmt(area, 1) + ' mm² = ' + fmt(pB, 1) + ' MPa · [p] ' + g.allow + ' MPa (' + (pB / pAllow * 100).toFixed(0) + '%)\n' +
        'd1 ' + fmt(d1, 1) + ' · d2 ' + fmt(d2, 1) + ' · h ' + fmt(h, 1) + ' mm · 内径间隙 c ' + fmt(clearance, 2) + ' mm · 硬度 ' + g.label;
      m.notes = [
        '未注尺寸公差按 GB/T 3103.3 C 级执行，表面平整、无毛刺与裂纹。',
        '硬度等级 ' + g.label + '，硬度试验按 GB/T 4340.1 验收。',
        '表面处理：' + finish.label + '，镀层应均匀，不得有漏镀与起皮。',
        '垫圈两端面平行度 ≤ 0.03 mm，适用螺栓规格 M' + d + '（GB/T 97.1）。',
        '设计载荷 F = ' + fmt(p.load, 1) + ' kN，支承面压应力不得超过 ' + g.allow + ' MPa。'
      ];
    } else if (t === 'stud') {
      const g = BOLT_GRADES[p.grade];
      const b1 = p.b1, b2 = p.b2, shank = L - b1 - b2;
      const sN = S.nutS, dHole = d + (d >= 10 ? 1.5 : 1.0);
      const dw = 0.95 * sN, dn = (dw + dHole) / 2;
      const T = torqueOf(dn);
      const K = T * 1000 / (F * d);
      const sigma = F / As, util = sigma / g.proof;
      const Ab = Math.PI / 4 * (dw * dw - dHole * dHole);
      const pB = F / Ab, pAllow = 0.9 * g.proof;
      const vol = Math.PI / 4 * d * d * (shank + (b1 + b2) * 0.88);
      const mass = massOf(vol);
      m = Object.assign({}, base, {
        b1, b2, shank, dw, dn, torque: T, K, sigma, proof: g.proof, utilization: util, pB, pAllow, mass,
        designation: '双头螺柱 M' + d + '×' + L + ' ' + gradeText(p.grade) + ' · ' + finish.label,
        std: b1 <= d + 0.01 ? 'GB/T 897' : (b1 <= 1.25 * d + 0.01 ? 'GB/T 898' : (b1 <= 1.5 * d + 0.01 ? 'GB/T 899' : 'GB/T 900')), materialLabel: g.material,
        cards: [
          { label: '螺纹规格', value: 'M' + d + '×' + L, code: '粗牙 · P ' + fmt(pitch, 2) },
          { label: '应力截面积', value: fmt(As, 1), code: 'As / mm²' },
          { label: '旋入端长度', value: fmt(b1, 0), code: 'b1 / mm' },
          { label: '螺母端长度', value: fmt(b2, 0), code: 'b2 / mm' },
          { label: '预紧力', value: fmt(p.load, 1), code: 'F / kN' },
          { label: '拧紧扭矩', value: fmt(T, 1), code: 'T / N·m' },
          { label: '预紧应力', value: fmt(sigma, 0), code: 'σ / MPa' },
          { label: '单件质量', value: mass < 10 ? fmt(mass, 1) : fmt(mass, 0), code: 'm / g' }
        ],
        tableRows: [
          ['公称直径 d', 'M' + d, '—'], ['螺距 P', fmt(pitch, 2), 'mm'], ['公称长度 L', fmt(L, 0), 'mm'],
          ['旋入端长度 b1', fmt(b1, 0), 'mm'], ['螺母端长度 b2', fmt(b2, 0), 'mm'], ['光杆长度', fmt(shank, 0), 'mm'],
          ['性能等级', p.grade, '—'], ['表面处理', finish.label, '—'], ['预紧力 F', fmt(p.load, 1), 'kN'],
          ['拧紧扭矩 T', fmt(T, 1), 'N·m'], ['应力截面积 As', fmt(As, 1), 'mm²'], ['预紧应力 σ', fmt(sigma, 0), 'MPa'],
          ['单件质量 m', fmt(mass, 1), 'g']
        ],
        checks: [
          checkStress(sigma, g.proof),
          checkBearing(pB, pAllow, '支承面压应力'),
          checkMin('旋入端长度比 b1/d', b1 / d, 1.0, 0.8, (v) => fmt(v, 2), ' · 通过'),
          checkMin('螺母端长度比 b2/d', b2 / d, 0.8, 0.6, (v) => fmt(v, 2), ' · 通过'),
          checkMax('杆部细长比 L/d', L / d, 10, 14, (v) => fmt(v, 1), ' · 通过')
        ]
      });
      m.mechanics = 'σ = F/As = ' + fmt(p.load, 1) + ' kN / ' + fmt(As, 1) + ' mm² = ' + fmt(sigma, 0) + ' MPa · [σp] ' + g.proof + ' MPa\n' +
        'T = ' + fmt(T, 1) + ' N·m · K = ' + fmt(K, 2) + ' · 旋入端 b1 ' + fmt(b1, 0) + ' · 螺母端 b2 ' + fmt(b2, 0) + ' · 光杆 ' + fmt(shank, 0) + ' mm';
      m.notes = [
        '未注尺寸公差按 GB/T 3103.1 m 级执行，两端螺纹公差带 6g。',
        '性能等级 ' + p.grade + '，保证载荷与硬度按 GB/T 3098.1 验收。',
        '表面处理：' + finish.label + '，螺纹部分镀层厚度与驱氢按工艺规范执行。',
        '两端螺纹轴线同轴度 ≤ 0.05 mm，弯折与磕碰不得存在。',
        '拧紧扭矩 T = ' + fmt(T, 1) + ' N·m（μ = ' + fmt(mu, 2) + '），按 50% 预紧力复核。'
      ];
    } else { // anchor
      const g = BOLT_GRADES[p.grade];
      const b = p.b, R = roundTo(2.5 * d, 0.5), e = roundTo(4 * d, 0.5);
      const sN = S.nutS, dHole = d + (d >= 10 ? 1.5 : 1.0);
      const dw = 0.95 * sN, dn = (dw + dHole) / 2;
      const T = torqueOf(dn);
      const K = T * 1000 / (F * d);
      const sigma = F / As, util = sigma / g.proof;
      const Ab = Math.PI / 4 * (dw * dw - dHole * dHole);
      const pB = F / Ab, pAllow = 0.9 * g.proof;
      const vol = Math.PI / 4 * d * d * ((L - b) + b * 0.88 + Math.PI * R + e);
      const mass = massOf(vol);
      m = Object.assign({}, base, {
        b, hookR: R, legE: e, totalHeight: L + R, dw, dn, torque: T, K, sigma, proof: g.proof, utilization: util, pB, pAllow, mass,
        designation: '地脚螺栓 M' + d + '×' + L + ' ' + gradeText(p.grade) + ' · ' + finish.label,
        std: 'GB/T 799', materialLabel: g.material,
        cards: [
          { label: '螺纹规格', value: 'M' + d, code: '粗牙 · P ' + fmt(pitch, 2) },
          { label: '埋入长度', value: fmt(L, 0), code: 'L / mm' },
          { label: '螺纹长度', value: fmt(b, 0), code: 'b / mm' },
          { label: '弯钩半径', value: fmt(R, 1), code: 'R / mm' },
          { label: '预紧力', value: fmt(p.load, 1), code: 'F / kN' },
          { label: '拧紧扭矩', value: fmt(T, 1), code: 'T / N·m' },
          { label: '预紧应力', value: fmt(sigma, 0), code: 'σ / MPa' },
          { label: '单件质量', value: mass < 100 ? fmt(mass, 1) : fmt(mass, 0), code: 'm / g' }
        ],
        tableRows: [
          ['公称直径 d', 'M' + d, '—'], ['螺距 P', fmt(pitch, 2), 'mm'], ['埋入长度 L', fmt(L, 0), 'mm'],
          ['螺纹长度 b', fmt(b, 0), 'mm'], ['弯钩内半径 R', fmt(R, 1), 'mm'], ['弯钩直段 e', fmt(e, 1), 'mm'],
          ['性能等级', p.grade, '—'], ['表面处理', finish.label, '—'], ['预紧力 F', fmt(p.load, 1), 'kN'],
          ['拧紧扭矩 T', fmt(T, 1), 'N·m'], ['应力截面积 As', fmt(As, 1), 'mm²'], ['预紧应力 σ', fmt(sigma, 0), 'MPa'],
          ['单件质量 m', fmt(mass, 1), 'g']
        ],
        checks: [
          checkStress(sigma, g.proof),
          checkMin('螺纹长度比 b/d', b / d, 4, 3, (v) => fmt(v, 2), ' · 通过'),
          checkMin('埋入长度比 L/d', L / d, 12, 8, (v) => fmt(v, 1), ' · 通过'),
          checkMin('弯钩半径比 R/d', R / d, 2.0, 1.5, (v) => fmt(v, 2), ' · 通过'),
          checkMin('弯钩直段比 e/d', e / d, 3.0, 2.0, (v) => fmt(v, 2), ' · 通过')
        ]
      });
      m.mechanics = 'σ = F/As = ' + fmt(p.load, 1) + ' kN / ' + fmt(As, 1) + ' mm² = ' + fmt(sigma, 0) + ' MPa · [σp] ' + g.proof + ' MPa\n' +
        'T = ' + fmt(T, 1) + ' N·m · K = ' + fmt(K, 2) + ' · 埋入 ' + fmt(L, 0) + ' mm · 弯钩 R ' + fmt(R, 1) + ' / e ' + fmt(e, 1) + ' mm';
      m.notes = [
        '未注尺寸公差按 GB/T 3103.1 m 级执行，螺纹公差带 6g。',
        '性能等级 ' + p.grade + '，保证载荷与硬度按 GB/T 3098.1 验收。',
        '表面处理：' + finish.label + '，埋入段可涂防锈油脂，螺纹段不得损伤。',
        '弯钩采用热弯成形，弯曲处不得有裂纹；R = ' + fmt(R, 1) + ' mm，直段 e = ' + fmt(e, 1) + ' mm。',
        '安装时采用双螺母锁紧，拧紧扭矩 T = ' + fmt(T, 1) + ' N·m（μ = ' + fmt(mu, 2) + '）。'
      ];
    }

    /* part code + status */
    const sizeTag = (t === 'nut' || t === 'washer') ? ('M' + d) : ('M' + d + 'X' + L);
    m.code = 'FST-' + TYPES[t].code + '-' + sizeTag;
    m.sizeTag = sizeTag;
    m.typeShort = TYPES[t].short;
    let worst = 'ok';
    m.checks.forEach((c) => {
      if (c.level === 'bad') worst = 'bad';
      else if (c.level === 'warn' && worst === 'ok') worst = 'warn';
    });
    m.status = worst === 'bad'
      ? { level: 'bad', text: '存在超限项 · 请调整参数或降低预紧力' }
      : (worst === 'warn' ? { level: 'warn', text: '部分指标偏离推荐区间 · 请复核后投产' } : { level: 'ok', text: '校核通过 · 几何与承载能力满足要求' });
    return m;
  }

  function buildDesign(p, m) {
    m = m || computeFastener(p);
    return {
      params: Object.assign({}, p),
      metrics: m,
      designation: m.designation,
      code: m.code,
      std: m.std,
      typeName: TYPES[p.type].name,
      typeCode: TYPES[p.type].code,
      materialLabel: m.materialLabel,
      finishLabel: m.finishLabel,
      gradeLabel: m.gradeLabel,
      tableRows: m.tableRows,
      notes: m.notes,
      date: global.FastenerDrawing && global.FastenerDrawing.defaultDate ? global.FastenerDrawing.defaultDate() : '',
      fileSuffix: String(p.grade).replace(/[^A-Za-z0-9]/g, '') + '_' + String(p.finish)
    };
  }

  global.FastenerCore = {
    TYPES, TYPE_KEYS, TYPE_DEFAULTS, SIZES, BOLT_GRADES, NUT_GRADES, WASHER_GRADES, FINISHES,
    freshParams, carryParams, normalizeFastener, nominalChanged, styleChanged, rangeFor,
    computeFastener, buildDesign, gradeOptions, finishOptions, gradesFor, lockHFor, nutDefaultM,
    fmt, clamp, roundTo
  };
})(typeof window !== 'undefined' ? window : this);
