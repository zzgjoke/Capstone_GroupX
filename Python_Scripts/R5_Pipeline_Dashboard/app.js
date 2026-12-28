/* ============================================================
   NEXUS GEARWORKS — Digital Twin Workshop
   Procedural Three.js factory, live HUD and material flow
   ============================================================ */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rad = (deg) => deg * Math.PI / 180;
  const escHtml = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  /* ── Station metadata ───────────────────────── */
  // 节拍（takt）、负载、在制与设备参数与下方 PROCESS_ROUTE 保持同一口径：
  // 优化后的瓶颈为 OP-60 总成装配（100 s），全线 8 工位平衡率 88.0%。
  const stations = [
    {
      id: 'raw', step: 0, name: '原料入库', code: 'WH-01', status: '库存充足', statusType: 'ok',
      x: -14.6, z: -0.6, y: 2.2, radius: 18.5, azimuth: 0.66,
      cycle: '80s', load: '38%', health: 98,
      desc: '42CrMo 棒料、锻坯与齿轮毛坯按齐套批次自动入库，AGV 依据 MES 拉动指令以 80 s 节拍配送至下料工位；入口设 IQC 来料检验门。',
      metrics: [
        ['齐套节拍', '80 s'], ['当前库存', '1,286 件'], ['库位占用', '68.4%'], ['配送到线', '9 s/批']
      ]
    },
    {
      id: 'cut', step: 1, name: '下料锻坯', code: 'OP-20', status: '运行中', statusType: 'ok',
      x: -9.2, z: -2.1, y: 1.6, radius: 13.8, azimuth: 0.38,
      cycle: '88s', load: '68%', health: 91,
      desc: '带锯精密下料后进入中频感应加热与模锻成形，并完成正火与硬度初检；下料—加热—模锻连成连续流，节拍 88 s，冷却水、压缩空气与天然气由端到端管廊直供。',
      metrics: [
        ['下料节拍', '88 s'], ['今日完成', '1,240 件'], ['锻造温度', '1,150 °C'], ['设备负载', '68%']
      ]
    },
    {
      id: 'gear', step: 2, name: '齿轮加工', code: 'OP-30', status: '运行中', statusType: 'ok',
      x: -5.0, z: -2.2, y: 1.7, radius: 14.2, azimuth: 0.34,
      cycle: '96s', load: '86%', health: 96,
      desc: 'CNC-01 / 02 / 03 三台数控滚齿与插齿机并联完成齿形加工与在线倒棱去毛刺，节拍 96 s；切削液、冷却水与回水闭环供给，机器人自动上下料并绑定单件追溯码。',
      metrics: [
        ['主轴转速', '8,400 rpm'], ['齿形精度', 'GB/T 10095.1 · 6 级'], ['刀具寿命', '78%'], ['单件节拍', '96 s']
      ]
    },
    {
      id: 'heat', step: 3, name: '热处理', code: 'OP-40', status: '保温中', statusType: 'warn',
      x: -1.1, z: -2.35, y: 2.0, radius: 13.6, azimuth: 0.32,
      cycle: '84s', load: '72%', health: 88,
      desc: '可控气氛渗碳淬火与回火，42 min / 炉 × 30 件装炉，折合单件节拍 84 s；天然气、空气、冷却水与回水由管廊接入，炉温与碳势曲线实时闭环控制。',
      metrics: [
        ['炉膛温度', '860 °C'], ['碳势', '1.05 %'], ['装炉 / 保温', '30 件 · 42 min'], ['单件分摊', '84 s']
      ]
    },
    {
      id: 'grind', step: 4, name: '精密磨削', code: 'OP-50', status: '运行中', statusType: 'ok',
      x: 2.8, z: -2.2, y: 1.7, radius: 13.8, azimuth: 0.38,
      cycle: '90s', load: '80%', health: 92,
      desc: '蜗杆砂轮磨齿修正热处理变形，单件节拍 90 s，磨削余量 0.12 mm；磨削液、冷却水与回水循环供给，齿面粗糙度与齿距累积误差达到成品精度要求。',
      metrics: [
        ['砂轮线速', '63 m/s'], ['齿面粗糙度', 'Ra 0.4'], ['磨削余量', '0.12 mm'], ['单件节拍', '90 s']
      ]
    },
    {
      id: 'assembly', step: 5, name: '总成装配', code: 'OP-60', status: '装配中', statusType: 'ok',
      x: 6.5, z: -1.9, y: 2.0, radius: 14.6, azimuth: 0.34,
      cycle: '100s', load: '92%', health: 94,
      desc: '齿轮、轴系、轴承与箱体在双轴拧紧单元完成总装，节拍 100 s，为全线当前瓶颈；螺栓组套预装已前移至 OP-50 线边，压缩空气、冷却水与回水就近接入。',
      metrics: [
        ['拧紧扭矩', '120 N·m'], ['同轴度', '0.008 mm'], ['在装数量', '24 台'], ['单件节拍', '100 s']
      ]
    },
    {
      id: 'inspect', step: 6, name: '在线检测', code: 'QC-01', status: '检测中', statusType: 'ok',
      x: 10.2, z: 1.4, y: 2.0, radius: 13.4, azimuth: 0.28,
      cycle: '88s', load: '64%', health: 99,
      desc: '齿轮测量中心、三坐标与噪音台架随输送线在线全检，节拍 88 s；压缩空气驱动气动测头，检测结果实时上传 MES 并生成数字质量档案。',
      metrics: [
        ['一次合格率', '99.2 %'], ['噪音值', '62 dB'], ['齿侧背隙', '0.06 mm'], ['单件节拍', '88 s']
      ]
    },
    {
      id: 'finished', step: 7, name: '成品入库', code: 'FG-01', status: '待发运', statusType: 'wait',
      x: 14.6, z: -0.6, y: 2.2, radius: 18.2, azimuth: 0.42,
      cycle: '78s', load: '46%', health: 97,
      desc: '成品减速箱自动包装、码垛并与订单绑定，入库节拍 78 s；WMS 生成库位与发运计划，AGV 直达月台等待装车交付。',
      metrics: [
        ['入库节拍', '78 s'], ['库存数量', '328 台'], ['今日入库', '186 台'], ['待发运', '142 台']
      ]
    }
  ];

  /* ── Process route (single source of truth) ────
     One entry per station: effective per-piece takt (s), inter-station transfer
     time (s), WIP buffer, quality gate, transport mode and the route leg it
     completes.  analyseRoute() derives balance rate, bottleneck and projection
     from this table, so the 3D overlay and every HUD value stay in sync. */
  const PROCESS_ROUTE = [
    {
      station: 0, takt: 80, leg: '齐套备料 → 批次拉动上线', mode: 'AGV 牵引', transferS: 0, wip: 48,
      gate: 'IQC 来料检验', gatePct: 99.8,
      action: '按齐套批次拉动配送，削减原料线边等待'
    },
    {
      station: 1, takt: 88, leg: '锯切下料 → 感应加热 → 模锻正火', mode: 'AGV 配送', transferS: 9, wip: 34,
      gate: '材料光谱复检', gatePct: 99.6,
      action: '下料—加热—模锻连成连续流，消除工序间等待'
    },
    {
      station: 2, takt: 96, leg: '滚齿 / 插齿 → 在线倒棱去毛刺', mode: '辊道输送', transferS: 6, wip: 52,
      gate: '首件齿形检验', gatePct: 99.5,
      action: '三台 CNC 并联分工，刀具寿命联动换刀'
    },
    {
      station: 3, takt: 84, leg: '渗碳淬火 → 回火', mode: '料筐 AGV', transferS: 8, wip: 46,
      gate: 'HT-QC 金相抽检', gatePct: 98.9,
      action: '42 min / 炉 × 30 件装炉，炉温与碳势闭环'
    },
    {
      station: 4, takt: 90, leg: '蜗杆砂轮磨齿 → 齿面修形', mode: '托盘辊道', transferS: 5, wip: 28,
      gate: 'GR-QC 磨齿抽检', gatePct: 99.4,
      action: '磨削余量 0.12 mm，砂轮自动修整补偿'
    },
    {
      station: 5, takt: 100, leg: '轴系预装 → 合箱 → 双轴拧紧', mode: '倍速链', transferS: 7, wip: 44,
      gate: 'ASM-QC 扭矩校验', gatePct: 99.6,
      action: '螺栓组套预装前移至 OP-50 线边并启用双轴拧紧，释放约 12 s 节拍'
    },
    {
      station: 6, takt: 88, leg: '齿轮测量 → 三坐标 → 噪音台架', mode: '随线输送', transferS: 4, wip: 24,
      gate: 'EOL 在线终检', gatePct: 99.2,
      action: '随线气动测头全检，检测数据实时上传 MES'
    },
    {
      station: 7, takt: 78, leg: '自动包装 → 码垛 → 成品入库', mode: '码垛 AGV', transferS: 6, wip: 50,
      gate: 'OQC 出货检验', gatePct: 99.7,
      action: 'AGV 直达月台，WMS 按订单波次发运'
    }
  ];

  /* Floor-level end-to-end material route (raw door → service aisle →
     overhead ramp → inspection arch → finished goods door).  Y values keep
     the ribbon clear of the conveyor rails and riding items. */
  const ROUTE_PATH = [
    [-11.62, 0.150, -0.22],
    [-11.34, 0.085, -0.02],
    [-11.05, 0.070, 0.22],
    [-10.75, 0.070, 0.36],
    [-9.20, 0.070, 0.36],
    [-5.00, 0.070, 0.36],
    [-1.10, 0.070, 0.36],
    [2.80, 0.070, 0.36],
    [6.50, 0.070, 0.36],
    [6.92, 0.070, 0.38],
    [7.14, 0.180, 0.48],
    [7.48, 0.720, 0.76],
    [7.86, 1.200, 1.08],
    [8.20, 1.320, 1.40],
    [10.20, 1.320, 1.40],
    [10.68, 1.320, 1.40],
    [10.86, 1.060, 0.90],
    [11.06, 0.640, 0.56],
    [11.24, 0.220, 0.20],
    [11.34, 0.110, -0.12],
    [11.38, 0.110, -0.25]
  ];

  /* ── End-to-end utility piping ─────────────────
     Five colour-coded media share an elevated pipe rack in the rear aisle: a
     utility supply skid on the left feeds the trunk, each station taps the
     trunk with its own drop branch, and an end manifold on the right closes
     the loop.  Geometry is deterministic so HUD counts match the 3D scene. */
  const PIPE_RACK = {
    trunkY: 5.52, branchY: 5.82, r: 0.06, br: 0.05,
    armY: 5.44, armZ: -5.54, armHalf: 0.96,
    postZ: -4.62, postH: 5.40,
    posts: [-15.1, -10.55, -6.0, -1.45, 3.1, 7.65, 12.2, 15.1],
    supplyX: -16.55, endX: 16.56, panelX: 16.61, panelW: 0.14
  };
  const PIPE_MEDIA = [
    { key: 'gas', name: '天然气', spec: '0.35 MPa · 35.6 MJ/m³', color: 0xffb347, hex: '#ffb347', z: -6.30, dir: 1, unit: 'gas', unitTop: 1.52, arrow: '→' },
    { key: 'water', name: '循环冷却水', spec: '32 °C · 0.45 MPa 供水', color: 0x3b82ff, hex: '#3b82ff', z: -5.96, dir: 1, unit: 'tower', unitTop: 1.31, arrow: '→' },
    { key: 'return', name: '回水回收', spec: '38 °C · 余热回收利用', color: 0x2fd3b8, hex: '#2fd3b8', z: -5.62, dir: -1, unit: 'tower', unitTop: 1.31, arrow: '←' },
    { key: 'air', name: '压缩空气', spec: '0.70 MPa · 露点 −40 °C', color: 0x7df7ff, hex: '#7df7ff', z: -5.28, dir: 1, unit: 'air', unitTop: 1.76, arrow: '→' },
    { key: 'fluid', name: '切削 / 磨削液', spec: '乳化液 6% · 0.30 MPa', color: 0x4be08b, hex: '#4be08b', z: -4.94, dir: 1, unit: 'fluid', unitTop: 1.54, arrow: '→' }
  ];
  const PIPE_MEDIA_BY_KEY = {};
  PIPE_MEDIA.forEach((m) => { PIPE_MEDIA_BY_KEY[m.key] = m; });

  // Drop branches per station: [mediaKey, worldX, landingTopY, worldZ].
  // X values are spread so parallel branches never overlap each other.
  const PIPE_DROPS = [
    [['air', -14.60, 4.92, -1.80]],
    [
      ['water', -10.62, 1.96, -2.10], ['fluid', -10.20, 1.96, -2.10],
      ['gas', -8.62, 1.31, -2.10], ['air', -8.14, 1.31, -2.10]
    ],
    [
      ['water', -6.72, 1.84, -2.42], ['fluid', -6.30, 1.84, -2.42],
      ['air', -3.70, 1.84, -2.42], ['return', -3.28, 1.84, -2.42]
    ],
    [
      ['gas', -1.82, 3.32, -2.70], ['air', -1.32, 3.32, -3.10],
      ['water', -0.42, 3.32, -2.30], ['return', -0.72, 3.32, -1.65]
    ],
    [
      ['air', 2.25, 1.82, -2.45], ['water', 2.65, 1.82, -2.45],
      ['fluid', 3.05, 1.82, -2.45], ['return', 3.42, 1.82, -2.45]
    ],
    [
      ['water', 3.92, 2.62, -3.28], ['return', 4.24, 2.62, -3.28], ['air', 4.56, 2.62, -3.28]
    ],
    [['air', 10.20, 3.12, 1.40]],
    [['air', 14.60, 4.92, -1.80]]
  ];

  /* ── Route analysis (derived, never hard-coded) ── */
  function analyseRoute() {
    const n = PROCESS_ROUTE.length;
    const takts = PROCESS_ROUTE.map((r) => r.takt);
    const total = takts.reduce((a, b) => a + b, 0);
    const maxTakt = Math.max.apply(null, takts);
    const minTakt = Math.min.apply(null, takts);
    const bottleneck = takts.indexOf(maxTakt);
    const avg = total / n;
    const balance = total / (maxTakt * n) * 100;
    const transfer = PROCESS_ROUTE.reduce((a, r) => a + r.transferS, 0);
    const wip = PROCESS_ROUTE.reduce((a, r) => a + r.wip, 0);
    const lead = total + transfer;
    const demandTakt = 86400 / 660;
    const smoothness = Math.sqrt(PROCESS_ROUTE.reduce((a, r) => a + Math.pow(maxTakt - r.takt, 2), 0));
    const taps = {};
    PIPE_DROPS.forEach((drops, i) => drops.forEach((d) => {
      if (!taps[d[0]]) taps[d[0]] = [];
      taps[d[0]].push(i);
    }));
    return {
      takts, total, maxTakt, minTakt, bottleneck, avg, balance, transfer, wip, lead,
      demandTakt, smoothness, taps,
      drops: PIPE_DROPS.reduce((a, d) => a + d.length, 0),
      mediaCount: PIPE_MEDIA.length,
      balanceLoss: 100 - balance,
      dailyCapacity: Math.floor(86400 / maxTakt),
      capacityMargin: (demandTakt / maxTakt - 1) * 100
    };
  }
  let ROUTE_ANALYSIS = analyseRoute();
  // Handles for the 3D overlays (assigned once the scene builders run).
  let ROUTE_OVERLAY = null;
  let PIPE_SYSTEM = null;
  let routeVisible = true;
  let pipesVisible = true;

  /* ── Scene state ────────────────────────────── */
  const canvas = $('#scene');
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x040c11);
  scene.fog = new THREE.FogExp2(0x040c11, 0.0115);

  const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 180);
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    stencil: false,
    powerPreference: 'high-performance'
  });
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.touchAction = 'none';
  // Keep the last frame's draw statistics readable from quality()/HUD.
  renderer.info.autoReset = false;

  /* ── WebGL context-loss recovery ───────────────
     A GPU reset, hybrid-GPU switch or browser GPU-process restart can drop
     the WebGL context. Chromium then paints the canvas blank (white) while
     the HTML HUD keeps running. Listen for the loss, let the browser restore
     the context when it can, and otherwise reload the page once (skip boot)
     so the 3D view heals itself instead of staying white. */
  const webglRecovery = {
    lost: false, overlay: null, msg: null, reloadTimer: 0, restoreTimer: 0,
    watchdog: 0, reloaded: false
  };

  function webglRecoveryMessage(text) {
    const box = webglRecovery.overlay;
    if (!box) return;
    const el = box.querySelector('#webglRecoveryMsg');
    if (el && text) el.textContent = text;
  }

  function ensureWebglOverlay() {
    if (webglRecovery.overlay) return webglRecovery.overlay;
    const box = document.createElement('div');
    box.id = 'webglRecovery';
    box.setAttribute('role', 'status');
    box.style.cssText = 'position:fixed;inset:0;z-index:9999;display:none;align-items:center;justify-content:center;flex-direction:column;gap:14px;background:radial-gradient(ellipse at 50% 40%,rgba(10,36,48,.94),rgba(2,9,13,.98));color:#d9f7ff;font-family:inherit;text-align:center;padding:24px;';
    box.innerHTML =
      '<div style="font-size:15px;letter-spacing:.16em;color:#45f0ff;font-weight:700;">3D RENDER CONTEXT RESET</div>' +
      '<div style="font-size:20px;font-weight:700;">三维渲染上下文已重置，正在自动恢复…</div>' +
      '<div id="webglRecoveryMsg" style="font-size:13px;color:#8fb8c4;max-width:540px;line-height:1.7;">检测到显卡驱动或浏览器回收了 WebGL 上下文；实时 KPI 与数据不受影响。若数秒内未自动恢复，请点击下方按钮。</div>' +
      '<button type="button" id="webglRecoveryBtn" style="margin-top:6px;padding:10px 22px;border-radius:10px;border:1px solid rgba(69,240,255,.55);background:rgba(14,52,66,.9);color:#d9f7ff;font-size:14px;cursor:pointer;">立即重新加载三维场景</button>';
    document.body.appendChild(box);
    const btn = box.querySelector('#webglRecoveryBtn');
    if (btn) btn.addEventListener('click', () => webglReload('manual'));
    webglRecovery.overlay = box;
    return box;
  }

  function webglReloadBudgetOk() {
    try {
      const now = Date.now();
      const arr = JSON.parse(sessionStorage.getItem('nexus_webgl_reloads') || '[]')
        .filter((t) => now - t < 60000);
      if (arr.length >= 2) return false;
      arr.push(now);
      sessionStorage.setItem('nexus_webgl_reloads', JSON.stringify(arr));
      return true;
    } catch (err) {
      return true;
    }
  }

  function webglReload(reason) {
    if (webglRecovery.reloaded) return;
    try {
      const url = new URL(location.href);
      url.searchParams.set('skipboot', '1');
      if (reason) url.searchParams.set('recovered', '1');
      webglRecovery.reloaded = true;
      location.replace(url.toString());
    } catch (err) {
      webglRecovery.reloaded = true;
      location.reload();
    }
  }

  function markWebglLost() {
    if (webglRecovery.lost) return;
    webglRecovery.lost = true;
    const box = ensureWebglOverlay();
    box.style.display = 'flex';
    webglRecoveryMessage('检测到显卡驱动或浏览器回收了 WebGL 上下文；实时 KPI 与数据不受影响。若数秒内未自动恢复，请点击下方按钮。');
    clearTimeout(webglRecovery.reloadTimer);
    webglRecovery.reloadTimer = setTimeout(() => {
      let stillLost = true;
      try { stillLost = !!renderer.getContext().isContextLost(); } catch (err) { stillLost = true; }
      if (!stillLost || !webglRecovery.lost) return;
      if (webglReloadBudgetOk()) {
        webglReload('timeout');
      } else {
        webglRecoveryMessage('自动恢复未成功（显卡上下文短时间内多次丢失）。实时数据仍在更新，请点击按钮重新加载，或检查显卡驱动 / 关闭占用 GPU 的其他标签页。');
      }
    }, 3200);
  }

  function markWebglRestored() {
    webglRecovery.lost = false;
    clearTimeout(webglRecovery.reloadTimer);
    try {
      if (!renderer.getContext().isContextLost()) {
        if (typeof renderer.resetState === 'function') renderer.resetState();
        QUALITY.ratio = QUALITY.preferred;
        applyRenderSize(true);
        if (webglRecovery.overlay) webglRecovery.overlay.style.display = 'none';
      }
    } catch (err) { /* noop */ }
    clearTimeout(webglRecovery.restoreTimer);
    webglRecovery.restoreTimer = setTimeout(() => {
      let ok = false;
      try { ok = !renderer.getContext().isContextLost(); } catch (err) { ok = false; }
      if (ok) return;
      webglRecovery.lost = false;
      markWebglLost();
    }, 1000);
  }

  canvas.addEventListener('webglcontextlost', (event) => {
    if (event && event.preventDefault) event.preventDefault();
    markWebglLost();
  }, false);
  canvas.addEventListener('webglcontextrestored', () => {
    markWebglRestored();
  }, false);
  // Watchdog: some GPU-process resets drop the context without delivering the event reliably.
  webglRecovery.watchdog = setInterval(() => {
    if (webglRecovery.reloaded) { clearInterval(webglRecovery.watchdog); return; }
    let lost = false;
    try { lost = !!renderer.getContext().isContextLost(); } catch (err) { lost = false; }
    if (lost) markWebglLost();
    else if (webglRecovery.lost) markWebglRestored();
  }, 1500);

  /* ── Adaptive render resolution ──────────────
     Render above CSS resolution (1.5x supersampling on standard displays,
     up to 2x on high-DPI screens) for crisp WebGL edges, then step down
     automatically whenever frame pacing slips so motion stays fluid. */
  const QUALITY = {
    min: 1,
    max: 2,
    supersample: 1.5,
    preferred: 1,
    ratio: 1,
    width: 0,
    height: 0,
    frames: 0,
    elapsed: 0,
    longFrames: 0,
    lastFrameTs: 0,
    stableWindows: 0,
    lastAdjust: 0,
    fpsFrames: 0,
    fpsElapsed: 0,
    fpsPrev: 0,
    fpsTextAt: 0,
    fpsValue: 60,
    dprQuery: null,
    resizeQueued: 0
  };

  function preferredPixelRatio() {
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    return Math.min(QUALITY.max, Math.max(dpr, dpr <= 1.25 ? QUALITY.supersample : dpr));
  }

  function applyRenderSize(force) {
    const w = Math.max(1, Math.round(window.innerWidth || 1));
    const h = Math.max(1, Math.round(window.innerHeight || 1));
    if (!force && QUALITY.width === w && QUALITY.height === h) return;
    QUALITY.width = w;
    QUALITY.height = h;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (Math.abs(renderer.getPixelRatio() - QUALITY.ratio) > 0.002) renderer.setPixelRatio(QUALITY.ratio);
    renderer.setSize(w, h, false);
  }

  function setRenderRatio(next) {
    next = Math.round(clamp(next, QUALITY.min, QUALITY.max) * 100) / 100;
    if (Math.abs(next - QUALITY.ratio) < 0.02) return;
    QUALITY.ratio = next;
    applyRenderSize(true);
  }

  QUALITY.preferred = preferredPixelRatio();
  QUALITY.ratio = QUALITY.preferred;
  applyRenderSize(true);
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1);

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const clock = new THREE.Clock();
  const clickTargets = [];
  const labelGroup = new THREE.Group();
  const stationGroups = [];
  const animations = [];
  const gearSpinners = [];
  let selectedIndex = 5;
  let hoveredIndex = -1;
  let labelsVisible = true;
  let orbitEnabled = true;
  let tourActive = false;
  let tourIndex = 0;
  let tourTimer = 0;
  let orbitResumeAt = 0;
  let toastTimer = 0;
  let soundOn = true;

  scene.add(labelGroup);

  const view = {
    azimuth: 0.62, polar: 1.07, radius: 33.5,
    target: new THREE.Vector3(0, 2.0, 0)
  };
  const goal = {
    azimuth: 0.62, polar: 1.07, radius: 33.5,
    target: new THREE.Vector3(0, 2.0, 0)
  };

  /* ── Materials / helpers ────────────────────── */
  const M = {
    dark: new THREE.MeshStandardMaterial({ color: 0x0c1d25, metalness: 0.65, roughness: 0.48 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x7895a0, metalness: 0.9, roughness: 0.28 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xb8cbd1, metalness: 0.92, roughness: 0.24 }),
    brushed: new THREE.MeshStandardMaterial({ color: 0x516a73, metalness: 0.82, roughness: 0.38 }),
    blue: new THREE.MeshStandardMaterial({ color: 0x123d4c, metalness: 0.72, roughness: 0.3 }),
    blueLight: new THREE.MeshStandardMaterial({ color: 0x1b6172, metalness: 0.65, roughness: 0.34 }),
    orange: new THREE.MeshStandardMaterial({ color: 0xe97424, metalness: 0.55, roughness: 0.36 }),
    orangeDark: new THREE.MeshStandardMaterial({ color: 0x8f3d12, metalness: 0.6, roughness: 0.4 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x121d21, metalness: 0.1, roughness: 0.88 }),
    paint: new THREE.MeshStandardMaterial({ color: 0x233a43, metalness: 0.5, roughness: 0.5 }),
    cyan: new THREE.MeshBasicMaterial({ color: 0x45f0ff, transparent: true, opacity: 0.82 }),
    cyanDim: new THREE.MeshBasicMaterial({ color: 0x2a8e9e, transparent: true, opacity: 0.48 }),
    green: new THREE.MeshBasicMaterial({ color: 0x43e08b }),
    amber: new THREE.MeshBasicMaterial({ color: 0xffb545 }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x5bdcf4, metalness: 0.1, roughness: 0.08, transparent: true, opacity: 0.16,
      side: THREE.DoubleSide, depthWrite: false
    }),
    glassAmber: new THREE.MeshStandardMaterial({
      color: 0xffb35a, metalness: 0.1, roughness: 0.12, transparent: true, opacity: 0.14,
      side: THREE.DoubleSide, depthWrite: false
    }),
    glowOrange: new THREE.MeshBasicMaterial({ color: 0xff7a24, transparent: true, opacity: 0.82 }),
    white: new THREE.MeshStandardMaterial({ color: 0xdbe9ec, metalness: 0.35, roughness: 0.4 })
  };

  const glowTexture = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.18, 'rgba(255,255,255,.8)');
    g.addColorStop(0.45, 'rgba(255,255,255,.18)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.minFilter = THREE.LinearFilter;
    return tex;
  })();

  function box(w, h, d, material, x = 0, y = 0, z = 0, parent = scene) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  function cyl(rt, rb, h, material, x = 0, y = 0, z = 0, segments = 20, parent = scene) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segments), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  function addEdges(mesh, color = 0x5bd7eb, opacity = 0.3, threshold = 35) {
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(mesh.geometry, threshold),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity })
    );
    edges.raycast = () => {};
    mesh.add(edges);
    return edges;
  }

  function glowSprite(color, size, opacity = 0.55) {
    const mat = new THREE.SpriteMaterial({
      map: glowTexture, color, transparent: true, opacity,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(size, size, 1);
    return sprite;
  }

  function statusLight(color, x, y, z, parent) {
    const housing = cyl(0.055, 0.055, 0.16, M.dark, x, y, z, 10, parent);
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.06, 10, 8),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 })
    );
    bulb.position.set(x, y + 0.12, z);
    parent.add(bulb);
    const glow = glowSprite(color, 0.38, 0.45);
    glow.position.copy(bulb.position);
    parent.add(glow);
    return { bulb, glow };
  }

  function makeLabel(name, code, accent = 0x45f0ff, state = '实时同步') {
    const c = document.createElement('canvas');
    c.width = 800;
    c.height = 220;
    const ctx = c.getContext('2d');
    const a = '#' + new THREE.Color(accent).getHexString();

    ctx.fillStyle = 'rgba(2, 11, 16, .82)';
    ctx.strokeStyle = 'rgba(120, 230, 250, .3)';
    ctx.lineWidth = 3;
    const r = 14;
    ctx.beginPath();
    ctx.moveTo(r + 14, 8);
    ctx.lineTo(786, 8);
    ctx.quadraticCurveTo(792, 8, 792, 30);
    ctx.lineTo(792, 190);
    ctx.quadraticCurveTo(792, 212, 770, 212);
    ctx.lineTo(30, 212);
    ctx.quadraticCurveTo(8, 212, 8, 190);
    ctx.lineTo(8, 30);
    ctx.quadraticCurveTo(8, 8, 30, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = a;
    ctx.fillRect(8, 8, 8, 204);

    ctx.fillStyle = a;
    ctx.font = '500 27px "Cascadia Mono", Consolas, monospace';
    ctx.fillText(code, 42, 54);

    ctx.fillStyle = 'rgba(238, 253, 255, .96)';
    ctx.font = '600 65px "Microsoft YaHei", "Segoe UI", sans-serif';
    ctx.fillText(name, 42, 133);

    ctx.beginPath();
    ctx.arc(49, 176, 7, 0, Math.PI * 2);
    ctx.fillStyle = state === '待执行' ? 'rgba(110,145,155,.7)' : (state === '保温中' ? '#ffb545' : '#43e08b');
    ctx.fill();
    ctx.fillStyle = 'rgba(145, 190, 201, .88)';
    ctx.font = '400 25px "Microsoft YaHei", sans-serif';
    ctx.fillText(state, 68, 185);

    const texture = new THREE.CanvasTexture(c);
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = maxAniso;
    const material = new THREE.SpriteMaterial({
      map: texture, transparent: true, depthTest: false, depthWrite: false
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(3.8, 1.045, 1);
    sprite.renderOrder = 30;
    return sprite;
  }

  function addLabel(x, y, z, name, code, accent, state, width = 3.8, stationIndex = -1) {
    const label = makeLabel(name, code, accent, state);
    label.scale.set(width, width * 0.275, 1);
    label.position.set(x, y, z);
    label.userData.stationIndex = stationIndex;
    label.userData.baseScale = new THREE.Vector3(width, width * 0.275, 1);
    labelGroup.add(label);
    return label;
  }

  function floorRing(x, z, radius, color = 0x45f0ff, opacity = 0.5) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(radius - 0.03, radius, 80),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.022, z);
    scene.add(ring);
    return ring;
  }

  /* ── Lighting ───────────────────────────────── */
  scene.add(new THREE.AmbientLight(0x8db9c9, 0.43));
  const hemi = new THREE.HemisphereLight(0x8adfff, 0x081116, 0.46);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xe8fbff, 1.25);
  key.position.set(11, 21, 14);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 65;
  key.shadow.camera.left = -24;
  key.shadow.camera.right = 24;
  key.shadow.camera.top = 19;
  key.shadow.camera.bottom = -19;
  key.shadow.bias = -0.0008;
  scene.add(key);

  const rim = new THREE.DirectionalLight(0x2d9fca, 0.65);
  rim.position.set(-16, 11, -16);
  scene.add(rim);

  const assemblyLight = new THREE.PointLight(0x45f0ff, 1.3, 15, 2);
  assemblyLight.position.set(6.5, 4.5, -0.5);
  scene.add(assemblyLight);

  const heatLight = new THREE.PointLight(0xff7a2a, 2.2, 11, 2);
  heatLight.position.set(-1.1, 2.0, 0.4);
  scene.add(heatLight);

  /* ── Ground / environment ───────────────────── */
  function buildEnvironment() {
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x07161e, metalness: 0.52, roughness: 0.58
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(52, 32), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(52, 52, 0x1d6377, 0x0c2a35);
    grid.material.transparent = true;
    grid.material.opacity = 0.25;
    grid.position.y = 0.012;
    scene.add(grid);

    const fineGrid = new THREE.GridHelper(52, 104, 0x114150, 0x0a2029);
    fineGrid.material.transparent = true;
    fineGrid.material.opacity = 0.14;
    fineGrid.position.y = 0.014;
    scene.add(fineGrid);

    // Main factory apron
    const apron = new THREE.Mesh(
      new THREE.PlaneGeometry(38, 15.5),
      new THREE.MeshStandardMaterial({ color: 0x0a2029, metalness: 0.55, roughness: 0.5 })
    );
    apron.rotation.x = -Math.PI / 2;
    apron.position.set(0, 0.018, -0.4);
    apron.receiveShadow = true;
    scene.add(apron);

    const outline = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-19, 0.035, -8.1), new THREE.Vector3(19, 0.035, -8.1),
        new THREE.Vector3(19, 0.035, 7.3), new THREE.Vector3(-19, 0.035, 7.3)
      ]),
      new THREE.LineBasicMaterial({ color: 0x45f0ff, transparent: true, opacity: 0.2 })
    );
    scene.add(outline);

    // Hazard strip along the front service lane
    const hazardCanvas = document.createElement('canvas');
    hazardCanvas.width = 256; hazardCanvas.height = 32;
    const hctx = hazardCanvas.getContext('2d');
    hctx.fillStyle = '#101b1e'; hctx.fillRect(0, 0, 256, 32);
    hctx.strokeStyle = 'rgba(255, 181, 69, .5)'; hctx.lineWidth = 16;
    for (let x = -64; x < 320; x += 48) {
      hctx.beginPath(); hctx.moveTo(x, 40); hctx.lineTo(x + 48, -8); hctx.stroke();
    }
    const hazardTex = new THREE.CanvasTexture(hazardCanvas);
    hazardTex.wrapS = THREE.RepeatWrapping;
    hazardTex.repeat.set(15, 1);
    hazardTex.anisotropy = maxAniso;
    const hazard = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 0.24),
      new THREE.MeshBasicMaterial({ map: hazardTex, transparent: true, opacity: 0.45 })
    );
    hazard.rotation.x = -Math.PI / 2;
    hazard.position.set(0, 0.028, 4.0);
    scene.add(hazard);

    // Walkway lane markings
    for (let i = 0; i < 22; i++) {
      const dash = new THREE.Mesh(
        new THREE.PlaneGeometry(0.85, 0.045),
        new THREE.MeshBasicMaterial({ color: 0x2b7285, transparent: true, opacity: 0.4 })
      );
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(-16 + i * 1.5, 0.03, 3.3);
      scene.add(dash);
    }

    // Process arrows embedded in floor
    for (let i = 0; i < 9; i++) {
      const arrow = new THREE.Group();
      const m = new THREE.MeshBasicMaterial({ color: 0x1f7286, transparent: true, opacity: 0.3 });
      const a = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.06), m);
      const b = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.06), m);
      b.rotation.z = -Math.PI / 4; b.position.set(0.1, 0.14, 0);
      const c = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.06), m);
      c.rotation.z = Math.PI / 4; c.position.set(0.1, -0.14, 0);
      arrow.add(a, b, c);
      arrow.rotation.x = -Math.PI / 2;
      arrow.position.set(-10.5 + i * 2.55, 0.032, 2.55);
      scene.add(arrow);
    }

    // Back hall structural frame
    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(50, 17),
      new THREE.MeshStandardMaterial({ color: 0x071219, metalness: 0.25, roughness: 0.9 })
    );
    wall.position.set(0, 8, -9.4);
    scene.add(wall);

    for (let i = -22; i <= 22; i += 4) {
      box(0.22, 9, 0.22, M.dark, i, 4.5, -8.6);
      if (i % 8 === 0) {
        const strip = box(0.035, 5.4, 0.035, new THREE.MeshBasicMaterial({ color: 0x1b6678, transparent: true, opacity: 0.5 }), i, 4.3, -8.43);
        strip.castShadow = false;
      }
    }
    box(48, 0.35, 0.4, M.dark, 0, 8.4, -8.55);
    box(48, 0.12, 0.15, M.cyanDim, 0, 8.2, -8.32);

    // Overhead lights
    for (let i = -15; i <= 15; i += 10) {
      const bar = box(5.0, 0.08, 0.18, new THREE.MeshBasicMaterial({ color: 0xa6f5ff, transparent: true, opacity: 0.65 }), i, 8.15, -5.7);
      bar.castShadow = false;
      const g = glowSprite(0x62dfff, 3.4, 0.12);
      g.position.set(i, 8.05, -5.65);
      scene.add(g);
    }

    // Utility pipes along the rear wall
    for (let i = 0; i < 3; i++) {
      const pipe = cyl(0.055, 0.055, 34, M.brushed, 0, 6.2 + i * 0.22, -8.7, 8);
      pipe.rotation.z = Math.PI / 2;
      pipe.castShadow = false;
    }

    // Safety pillars with beacons
    [-11.7, 11.7].forEach((x) => {
      const pole = cyl(0.04, 0.04, 1.8, M.brushed, x, 0.9, 3.8, 8);
      pole.castShadow = false;
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff9a2e }));
      beacon.position.set(x, 1.86, 3.8);
      scene.add(beacon);
      const glow = glowSprite(0xff8b3d, 0.55, 0.38);
      glow.position.copy(beacon.position);
      scene.add(glow);
    });
  }

  buildEnvironment();

  /* ── Gear geometry ──────────────────────────── */
  function gearGeometry(radius, teeth, thickness, holeRadius) {
    const shape = new THREE.Shape();
    const pitch = Math.PI * 2 / teeth;
    const depth = radius * 0.14;
    const rootR = radius - depth * 0.55;
    const tipR = radius + depth * 0.45;
    const pts = [];
    for (let i = 0; i < teeth; i++) {
      const a = i * pitch;
      pts.push([a + pitch * 0.00, rootR]);
      pts.push([a + pitch * 0.10, rootR]);
      pts.push([a + pitch * 0.19, tipR]);
      pts.push([a + pitch * 0.40, tipR]);
      pts.push([a + pitch * 0.49, rootR]);
      pts.push([a + pitch * 0.61, rootR]);
    }
    pts.forEach(([a, r], i) => {
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
    });
    shape.closePath();

    const hole = new THREE.Path();
    hole.absarc(0, 0, holeRadius, 0, Math.PI * 2, true);
    shape.holes.push(hole);

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: thickness,
      bevelEnabled: true,
      bevelSegments: 1,
      bevelSize: Math.min(0.018, thickness * 0.18),
      bevelThickness: Math.min(0.018, thickness * 0.18),
      curveSegments: 4,
      steps: 1
    });
    geo.center();
    return geo;
  }

  function createGearMesh(radius, teeth, thickness, color, hole = 0.26, opts = {}) {
    const group = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({
      color: color || 0xaebfc5,
      metalness: opts.metalness === undefined ? 0.92 : opts.metalness,
      roughness: opts.roughness === undefined ? 0.26 : opts.roughness,
      emissive: opts.emissive || 0x000000,
      emissiveIntensity: opts.emissiveIntensity || 0
    });
    const mesh = new THREE.Mesh(gearGeometry(radius, teeth, thickness, radius * hole), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    addEdges(mesh, opts.edgeColor || 0xc5e6ec, opts.edgeOpacity || 0.16, 50);

    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * hole * 1.9, radius * hole * 1.9, thickness * 1.35, 20),
      new THREE.MeshStandardMaterial({ color: 0x53666e, metalness: 0.9, roughness: 0.3 })
    );
    hub.rotation.x = Math.PI / 2;
    group.add(hub);
    const hubRing = new THREE.Mesh(
      new THREE.TorusGeometry(radius * hole * 1.9, thickness * 0.1, 6, 24),
      new THREE.MeshBasicMaterial({ color: 0x45f0ff, transparent: true, opacity: 0.18 })
    );
    group.add(hubRing);
    return group;
  }

  function createCrate(w, h, d, color = 0x1a4d5c, band = 0x45f0ff) {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color, metalness: 0.45, roughness: 0.55 });
    const body = box(w, h, d, bodyMat, 0, h / 2, 0, g);
    addEdges(body, 0x4d9db2, 0.25);
    box(w * 0.96, 0.035, d * 0.96, new THREE.MeshBasicMaterial({ color: band, transparent: true, opacity: 0.45 }), 0, h * 0.53, 0, g);
    box(w * 0.16, h * 0.82, d + 0.008, new THREE.MeshStandardMaterial({ color: 0x0b1a20, metalness: 0.3, roughness: 0.7 }), 0, h / 2, 0, g);
    return g;
  }

  function createBillet(radius = 0.18, length = 0.9) {
    const g = new THREE.Group();
    const m = cyl(radius, radius, length, M.steel, 0, 0, 0, 16, g);
    m.rotation.z = Math.PI / 2;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.01, radius * 0.08, 6, 18), M.cyanDim);
    ring.rotation.y = Math.PI / 2;
    g.add(ring);
    return g;
  }

  /* ── Raw / finished material buildings ─────── */
  function createWarehouse(opts) {
    const g = new THREE.Group();
    g.position.set(opts.x, 0, opts.z);
    const W = 6.4, H = 4.9, D = 5.8;
    const accent = opts.accent;

    // pad
    const pad = box(W + 0.65, 0.13, D + 0.65, M.dark, 0, 0.065, 0, g);
    addEdges(pad, accent, 0.35);
    floorRing(opts.x, opts.z, W * 0.62, accent, 0.12);

    // Glass volume
    const volume = new THREE.Mesh(
      new THREE.BoxGeometry(W, H, D),
      new THREE.MeshStandardMaterial({
        color: accent, metalness: 0.15, roughness: 0.15,
        transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false
      })
    );
    volume.position.y = H / 2;
    g.add(volume);
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(W, H, D)),
      new THREE.LineBasicMaterial({ color: accent, transparent: true, opacity: 0.58 })
    );
    edges.position.y = H / 2;
    g.add(edges);

    // Structural columns
    const colMat = new THREE.MeshStandardMaterial({ color: 0x17333e, metalness: 0.7, roughness: 0.4 });
    [[-W/2, -D/2], [W/2, -D/2], [-W/2, D/2], [W/2, D/2]].forEach(([x, z]) => {
      box(0.16, H, 0.16, colMat, x, H / 2, z, g);
      const strip = box(0.025, H * 0.82, 0.025, new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.55 }), x + (x > 0 ? -0.09 : 0.09), H / 2, z + (z > 0 ? -0.09 : 0.09), g);
      strip.castShadow = false;
    });
    // Roof frame
    box(W + 0.1, 0.13, 0.13, colMat, 0, H, -D/2, g);
    box(W + 0.1, 0.13, 0.13, colMat, 0, H, D/2, g);
    box(0.13, 0.13, D, colMat, -W/2, H, 0, g);
    box(0.13, 0.13, D, colMat, W/2, H, 0, g);
    box(W * 0.55, 0.08, D * 0.48, M.glass, 0, H - 0.02, 0, g);

    // Loading door toward the process line
    const doorX = opts.side === 'left' ? W / 2 + 0.02 : -W / 2 - 0.02;
    const door = box(0.08, 2.65, 2.85, M.dark, doorX, 1.33, 0.35, g);
    addEdges(door, accent, 0.5);
    for (let i = 0; i < 7; i++) {
      box(0.1, 0.06, 2.4, M.brushed, doorX + (opts.side === 'left' ? 0.01 : -0.01), 0.25 + i * 0.34, 0.35, g);
    }
    const lintel = box(0.1, 0.18, 2.95, new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.5 }), doorX, 2.72, 0.35, g);
    lintel.castShadow = false;

    // Inventory racks visible through the glass
    const rackMat = new THREE.MeshStandardMaterial({ color: 0x244955, metalness: 0.75, roughness: 0.38 });
    for (let side = -1; side <= 1; side += 2) {
      const rx = side * 1.65;
      for (let level = 0; level < 3; level++) {
        box(1.75, 0.045, 0.52, rackMat, rx, 0.45 + level * 0.82, -1.55, g);
        box(1.75, 0.045, 0.52, rackMat, rx, 0.45 + level * 0.82, 0.55, g);
      }
      box(0.07, 2.55, 2.75, rackMat, rx - 0.82, 1.28, -0.5, g);
      box(0.07, 2.55, 2.75, rackMat, rx + 0.82, 1.28, -0.5, g);
    }

    if (opts.side === 'left') {
      const billetColors = [0xb9c9cd, 0xa1b5bb, 0x8fa7ae];
      for (let x = -1.05; x <= 1.05; x += 1.05) {
        for (let z = -1.5; z <= 0.9; z += 1.2) {
          const stack = new THREE.Group();
          stack.position.set(x, 0.65, z);
          for (let i = 0; i < 4; i++) {
            const b = createBillet(0.16, 0.8);
            b.rotation.z = Math.PI / 2;
            b.position.y = i * 0.34;
            stack.add(b);
          }
          g.add(stack);
        }
      }
      // pallet boxes near the door
      for (let i = 0; i < 3; i++) {
        const crate = createCrate(0.85, 0.6, 0.7, 0x214c59, accent);
        crate.position.set(1.7, 0.12, 1.9 - i * 0.9);
        g.add(crate);
      }
    } else {
      for (let x = -1.65; x <= 1.65; x += 1.1) {
        for (let z = -1.55; z <= 0.6; z += 1.05) {
          const crate = createCrate(0.8, 0.62, 0.68, 0x1b4552, accent);
          crate.position.set(x, 0.14, z);
          g.add(crate);
          if ((x + z) % 2 > 0.8) {
            const crate2 = createCrate(0.72, 0.55, 0.62, 0x214f5b, accent);
            crate2.position.set(x, 0.78, z);
            g.add(crate2);
          }
        }
      }
    }

    // Roof equipment + beacon
    box(1.15, 0.25, 0.75, M.paint, -1.7, H + 0.18, -1.0, g);
    cyl(0.28, 0.28, 0.28, M.dark, 1.9, H + 0.16, -1.1, 14, g);
    const beacon = statusLight(opts.side === 'left' ? 0x43e08b : 0xffb545, 1.9, H + 0.36, -1.1, g);

    // Interior fill light
    const p = new THREE.PointLight(accent, 0.62, 7.5, 2);
    p.position.set(0, 2.9, 0.2);
    g.add(p);

    scene.add(g);
    return { group: g, beacon };
  }

  /* ── Conveyor ───────────────────────────────── */
  function createConveyor() {
    const g = new THREE.Group();
    g.position.set(0, 0, 1.4);
    const length = 23;
    const beltCanvas = document.createElement('canvas');
    beltCanvas.width = 64; beltCanvas.height = 32;
    const bctx = beltCanvas.getContext('2d');
    bctx.fillStyle = '#10242b'; bctx.fillRect(0, 0, 64, 32);
    bctx.strokeStyle = '#1f3f49'; bctx.lineWidth = 2;
    bctx.beginPath(); bctx.moveTo(0, 1); bctx.lineTo(64, 1); bctx.moveTo(0, 31); bctx.lineTo(64, 31); bctx.stroke();
    bctx.strokeStyle = 'rgba(60, 124, 139, .34)'; bctx.lineWidth = 1;
    for (let x = 0; x < 64; x += 8) { bctx.beginPath(); bctx.moveTo(x, 0); bctx.lineTo(x, 32); bctx.stroke(); }
    const beltTex = new THREE.CanvasTexture(beltCanvas);
    beltTex.wrapS = THREE.RepeatWrapping;
    beltTex.wrapT = THREE.RepeatWrapping;
    beltTex.repeat.set(20, 1);
    beltTex.anisotropy = 4;

    const belt = new THREE.Mesh(
      new THREE.BoxGeometry(length, 0.09, 1.05),
      new THREE.MeshStandardMaterial({ map: beltTex, color: 0x7a9aa3, metalness: 0.2, roughness: 0.85 })
    );
    belt.position.y = 0.53;
    belt.receiveShadow = true;
    g.add(belt);

    // frame rails
    box(length + 0.4, 0.13, 0.08, M.metal, 0, 0.58, -0.59, g);
    box(length + 0.4, 0.13, 0.08, M.metal, 0, 0.58, 0.59, g);
    box(length + 0.2, 0.12, 0.12, M.cyanDim, 0, 0.59, -0.62, g).castShadow = false;

    // rollers
    for (let x = -length / 2 + 0.4; x <= length / 2 - 0.3; x += 0.82) {
      const roller = cyl(0.08, 0.08, 1.04, M.brushed, x, 0.48, 0, 10, g);
      roller.rotation.x = Math.PI / 2;
      roller.castShadow = false;
    }

    // legs
    for (let x = -length / 2; x <= length / 2; x += 2.4) {
      box(0.07, 0.45, 0.07, M.brushed, x, 0.27, -0.51, g);
      box(0.07, 0.45, 0.07, M.brushed, x, 0.27, 0.51, g);
      box(0.7, 0.035, 0.035, M.brushed, x, 0.11, -0.51, g);
      box(0.7, 0.035, 0.035, M.brushed, x, 0.11, 0.51, g);
    }

    // direction chevrons on side rail
    for (let x = -9; x < 10; x += 3) {
      const c = new THREE.Group();
      const m = new THREE.MeshBasicMaterial({ color: 0x45f0ff, transparent: true, opacity: 0.38 });
      const a = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.045, 0.035), m);
      a.rotation.z = 0.7;
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.045, 0.035), m);
      b.rotation.z = -0.7;
      b.position.x = 0.17;
      c.add(a, b);
      c.position.set(x, 0.67, 0.62);
      g.add(c);
    }

    // moving pallets
    const carriers = [];
    const carrierCount = 6;
    for (let i = 0; i < carrierCount; i++) {
      const carrier = new THREE.Group();
      const pallet = box(0.8, 0.07, 0.62, new THREE.MeshStandardMaterial({ color: 0x2b4650, metalness: 0.5, roughness: 0.6 }), 0, 0.03, 0, carrier);
      addEdges(pallet, 0x6ba8b5, 0.22);
      let item;
      if (i % 3 === 0) {
        item = createGearMesh(0.25, 20, 0.12, 0xc0d1d4, 0.27);
        item.position.y = 0.16;
        item.rotation.x = -Math.PI / 2;
      } else if (i % 3 === 1) {
        item = createBillet(0.17, 0.65);
        item.position.y = 0.2;
        item.rotation.z = Math.PI / 2;
      } else {
        item = createCrate(0.55, 0.42, 0.48, 0x1b4b58, 0x45f0ff);
        item.position.y = 0.07;
      }
      carrier.add(item);
      carrier.position.set(-length / 2 + i * 3.8, 0.6, 0);
      g.add(carrier);
      carriers.push({ obj: carrier, offset: i * 3.85, speed: 0.62 });
    }

    scene.add(g);
    return {
      group: g,
      update(dt, t) {
        beltTex.offset.x -= dt * 0.22;
        carriers.forEach((c) => {
          const span = length + 1.2;
          let x = -length / 2 - 0.6 + ((c.offset + t * c.speed) % span);
          c.obj.position.x = x;
        });
      }
    };
  }

  /* ── CNC machine ────────────────────────────── */
  function createCncMachine(opts = {}) {
    const g = new THREE.Group();
    const bodyColor = opts.bodyColor || 0x174454;
    const bodyMat = new THREE.MeshStandardMaterial({ color: bodyColor, metalness: 0.66, roughness: 0.37 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x0b232d, metalness: 0.68, roughness: 0.44 });

    const base = box(1.7, 0.25, 1.45, trimMat, 0, 0.125, 0, g);
    addEdges(base, 0x3f8494, 0.22);
    box(1.52, 1.72, 1.22, bodyMat, 0, 1.05, -0.02, g);
    box(0.95, 0.88, 0.035, M.glass, -0.12, 1.3, 0.605, g);
    addEdges(box(0.95, 0.88, 0.05, new THREE.MeshBasicMaterial({ color: 0x1b3d48 }), -0.12, 1.3, 0.57, g), 0x4fa7b8, 0.35);

    // window content: spinning gear blank + spindle
    const gear = createGearMesh(0.31, 22, 0.1, 0xbacdd1, 0.22);
    gear.position.set(-0.12, 1.3, 0.56);
    g.add(gear);
    gearSpinners.push({ obj: gear, speed: 1.2 });

    const spindle = cyl(0.08, 0.08, 0.38, M.metal, -0.12, 1.78, 0.56, 12, g);
    spindle.rotation.x = Math.PI / 2;
    const tool = cyl(0.035, 0.055, 0.2, M.brushed, -0.12, 1.62, 0.72, 10, g);
    tool.rotation.x = Math.PI / 2;

    // top tower
    box(0.62, 0.35, 0.5, bodyMat, 0.37, 2.0, -0.35, g);
    box(0.18, 0.09, 0.18, M.cyan, 0.37, 2.22, -0.35, g).castShadow = false;

    // control panel
    const panel = box(0.32, 0.56, 0.06, M.paint, -0.76, 1.3, 0.66, g);
    panel.rotation.z = -0.08;
    const screenMat = new THREE.MeshBasicMaterial({ color: 0x1d7d8f, transparent: true, opacity: 0.72 });
    box(0.22, 0.3, 0.012, screenMat, -0.76, 1.38, 0.694, g);
    for (let i = 0; i < 3; i++) {
      box(0.16, 0.016, 0.012, M.cyanDim, -0.76, 1.18 - i * 0.06, 0.695, g);
    }

    // venting and feet
    for (let i = 0; i < 4; i++) {
      box(0.34, 0.025, 0.02, M.dark, 0.40, 1.78 - i * 0.08, 0.61, g);
    }
    box(0.32, 0.12, 0.14, M.dark, -0.52, 0.13, 0.62, g);
    box(0.32, 0.12, 0.14, M.dark, 0.52, 0.13, 0.62, g);

    const light = statusLight(opts.statusColor || 0x43e08b, 0.37, 2.27, -0.35, g);
    g.userData.statusLight = light;
    return g;
  }

  /* ── Saw / billet prep station ──────────────── */
  function createPrepStation() {
    const g = new THREE.Group();
    const platform = box(4.1, 0.12, 2.7, M.dark, 0, 0.06, 0, g);
    addEdges(platform, 0x45f0ff, 0.22);

    // band saw
    const saw = new THREE.Group();
    saw.position.set(-1.15, 0, 0.1);
    box(1.42, 0.35, 1.12, M.paint, 0, 0.25, 0, saw);
    box(0.48, 0.32, 0.42, M.paint, -0.4, 0.05, 0, saw);
    box(0.2, 1.55, 0.38, M.blue, 0.57, 1.06, -0.1, saw);
    box(1.15, 0.22, 0.4, M.blue, -0.05, 1.83, -0.08, saw);
    const blade = cyl(0.48, 0.48, 0.07, M.steel, -0.15, 1.18, 0.19, 28, saw);
    blade.rotation.x = Math.PI / 2;
    const guard = new THREE.Mesh(
      new THREE.TorusGeometry(0.5, 0.075, 8, 30, Math.PI * 1.25),
      new THREE.MeshStandardMaterial({ color: 0x1d4a57, metalness: 0.6, roughness: 0.4 })
    );
    guard.position.set(-0.15, 1.18, 0.12);
    guard.rotation.z = 0.4;
    saw.add(guard);
    const sawGlow = glowSprite(0x45f0ff, 0.65, 0.1);
    sawGlow.position.set(-0.15, 1.15, 0.32);
    saw.add(sawGlow);
    gearSpinners.push({ obj: blade, speed: 7, axis: 'y' });
    g.add(saw);

    // induction heater
    const heater = new THREE.Group();
    heater.position.set(0.85, 0, 0.05);
    box(1.05, 1.15, 0.92, M.blue, 0, 0.7, 0, heater);
    box(0.72, 0.56, 0.035, M.glass, 0, 0.75, 0.47, heater);
    for (let i = 0; i < 5; i++) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 6, 20), new THREE.MeshBasicMaterial({ color: 0xff8b3d, transparent: true, opacity: 0.75 }));
      coil.position.set(0, 0.58 + i * 0.09, 0.48);
      heater.add(coil);
    }
    addEdges(box(1.05, 1.15, 0.94, new THREE.MeshBasicMaterial({ color: 0x143641 }), 0, 0.7, 0, heater), 0x3f93a5, 0.25);
    g.add(heater);
    const hLight = new THREE.PointLight(0xff7a2a, 0.8, 4, 2);
    hLight.position.set(0.85, 1.0, 0.5);
    g.add(hLight);
    const coilGlow = glowSprite(0xff8b3d, 1.0, 0.3);
    coilGlow.position.set(0.85, 0.9, 0.55);
    g.add(coilGlow);

    // stack of raw billets and a small transfer table
    const stack = new THREE.Group();
    stack.position.set(1.95, 0, -0.65);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const b = createBillet(0.16, 0.75);
        b.rotation.z = Math.PI / 2;
        b.position.set(0, 0.18 + r * 0.32, -0.25 + c * 0.26);
        stack.add(b);
      }
    }
    g.add(stack);

    const light = statusLight(0xffb545, 1.0, 1.34, 0.05, g);
    animations.push((t) => {
      coilGlow.material.opacity = 0.22 + Math.sin(t * 4.1) * 0.1;
      hLight.intensity = 0.65 + Math.sin(t * 3.2) * 0.18;
      light.glow.material.opacity = 0.3 + (Math.sin(t * 2.1) > 0 ? 0.18 : 0);
    });
    return g;
  }

  /* ── Heat treatment furnace ─────────────────── */
  function createFurnace() {
    const g = new THREE.Group();
    const pad = cyl(1.6, 1.75, 0.18, M.dark, 0, 0.09, 0, 32, g);
    addEdges(pad, 0xff8b3d, 0.22);
    const body = cyl(1.02, 1.08, 3.1, new THREE.MeshStandardMaterial({ color: 0x273a40, metalness: 0.72, roughness: 0.4 }), 0, 1.75, 0, 32, g);
    addEdges(body, 0x64838c, 0.2);
    for (let i = 0; i < 4; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.03, 6, 40), M.brushed);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.55 + i * 0.72;
      g.add(ring);
    }
    // door frame + glowing window
    const frame = box(1.55, 1.55, 0.16, M.dark, 0, 1.48, 1.02, g);
    addEdges(frame, 0xff8b3d, 0.38);
    const windowMat = new THREE.MeshStandardMaterial({
      color: 0xff5b1a, emissive: 0xff4a0a, emissiveIntensity: 2.0, metalness: 0.2, roughness: 0.3
    });
    const win = box(1.13, 1.13, 0.05, windowMat, 0, 1.48, 1.11, g);
    win.castShadow = false;
    const windowGlow = glowSprite(0xff6a22, 2.0, 0.55);
    windowGlow.position.set(0, 1.48, 1.25);
    g.add(windowGlow);

    // Door hinges and handle
    box(0.08, 0.48, 0.08, M.metal, -0.58, 1.48, 1.14, g);
    box(0.1, 0.06, 0.1, M.metal, 0.33, 1.48, 1.18, g);

    // chimney and ducting
    cyl(0.2, 0.22, 0.9, M.dark, 0, 3.73, -0.1, 14, g);
    cyl(0.32, 0.32, 0.08, M.brushed, 0, 4.2, -0.1, 16, g);
    const duct = cyl(0.1, 0.1, 1.2, M.brushed, 0.8, 2.9, -0.35, 10, g);
    duct.rotation.z = Math.PI / 2;
    // heat vents
    for (let i = 0; i < 5; i++) {
      box(0.55, 0.03, 0.04, new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, opacity: 0.55 }), -1.0, 2.0 + i * 0.12, 0, g);
    }
    // floor safety ring
    const safety = new THREE.Mesh(
      new THREE.RingGeometry(1.65, 1.78, 48),
      new THREE.MeshBasicMaterial({ color: 0xff8b3d, transparent: true, opacity: 0.38, side: THREE.DoubleSide })
    );
    safety.rotation.x = -Math.PI / 2;
    safety.position.y = 0.025;
    g.add(safety);

    animations.push((t) => {
      const pulse = 1.72 + Math.sin(t * 2.8) * 0.32;
      windowMat.emissiveIntensity = pulse;
      windowGlow.material.opacity = 0.38 + Math.sin(t * 2.8) * 0.12;
      heatLight.intensity = 1.7 + Math.sin(t * 2.8) * 0.38;
      safety.material.opacity = 0.26 + Math.sin(t * 1.8) * 0.1;
    });
    return g;
  }

  /* ── Grinding station ───────────────────────── */
  function createGrinder() {
    const g = new THREE.Group();
    const platform = box(3.1, 0.12, 2.35, M.dark, 0, 0.06, 0, g);
    addEdges(platform, 0x45f0ff, 0.18);
    box(2.0, 0.2, 1.6, M.paint, 0, 0.2, -0.05, g);
    box(1.72, 1.55, 1.35, M.blue, 0, 1.03, -0.08, g);
    box(1.34, 0.86, 0.035, M.glass, 0, 1.17, 0.62, g);
    addEdges(box(1.34, 0.86, 0.05, new THREE.MeshBasicMaterial({ color: 0x163b47 }), 0, 1.17, 0.59, g), 0x4da3b4, 0.28);

    // large gear on rotary table inside
    const gear = createGearMesh(0.38, 28, 0.11, 0xc8d8dc, 0.25);
    gear.position.set(-0.12, 1.15, 0.54);
    g.add(gear);
    gearSpinners.push({ obj: gear, speed: 0.6 });

    // grinding spindle
    const spindle = cyl(0.12, 0.12, 0.55, M.brushed, -0.72, 1.24, 0.75, 14, g);
    spindle.rotation.x = Math.PI / 2;
    const wheel = cyl(0.34, 0.34, 0.1, new THREE.MeshStandardMaterial({ color: 0x6c7c7e, metalness: 0.6, roughness: 0.62 }), -0.72, 1.24, 0.99, 24, g);
    wheel.rotation.x = Math.PI / 2;
    gearSpinners.push({ obj: wheel, speed: 10, axis: 'y' });
    const wheelGuard = new THREE.Mesh(
      new THREE.TorusGeometry(0.37, 0.06, 8, 26, Math.PI * 1.1),
      M.blueLight
    );
    wheelGuard.position.set(-0.72, 1.24, 1.04);
    wheelGuard.rotation.z = Math.PI;
    g.add(wheelGuard);

    // sparks
    const sparkCount = 28;
    const sparkPositions = new Float32Array(sparkCount * 3);
    const sparkState = [];
    for (let i = 0; i < sparkCount; i++) {
      sparkState.push({
        x: -0.72 + (Math.random() - 0.5) * 0.22,
        y: 1.16,
        z: 1.12 + Math.random() * 0.15,
        vx: (Math.random() - 0.5) * 1.2,
        vy: 0.4 + Math.random() * 1.3,
        vz: Math.random() * 1.2,
        life: Math.random()
      });
    }
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
    const sparkMat = new THREE.PointsMaterial({
      color: 0xffab4c, size: 0.06, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false, map: glowTexture
    });
    const sparks = new THREE.Points(sparkGeo, sparkMat);
    g.add(sparks);

    // control cabinet
    box(0.55, 1.1, 0.4, M.paint, 1.15, 0.55, 0.55, g);
    box(0.32, 0.32, 0.02, new THREE.MeshBasicMaterial({ color: 0x2c9aab, transparent: true, opacity: 0.65 }), 1.15, 0.77, 0.76, g);
    statusLight(0x43e08b, 1.15, 1.12, 0.55, g);

    animations.push((t, dt) => {
      // rotate table gear slowly and animate sparks
      for (let i = 0; i < sparkCount; i++) {
        const s = sparkState[i];
        s.life += dt * 1.6;
        if (s.life > 1) {
          s.life = 0;
          s.x = -0.72 + (Math.random() - 0.5) * 0.14;
          s.y = 1.16;
          s.z = 1.12;
          s.vx = (Math.random() - 0.5) * 1.4;
          s.vy = 0.4 + Math.random() * 1.2;
          s.vz = Math.random() * 1.1;
        }
        s.vy -= dt * 2.4;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        sparkPositions[i * 3] = s.x;
        sparkPositions[i * 3 + 1] = s.y;
        sparkPositions[i * 3 + 2] = s.z;
      }
      sparkGeo.attributes.position.needsUpdate = true;
      sparkMat.opacity = 0.55 + Math.sin(t * 8) * 0.22;
    });
    return g;
  }

  /* ── Industrial robot arm ───────────────────── */
  function createRobotArm(scale = 1) {
    const g = new THREE.Group();
    g.scale.setScalar(scale);
    const orange = M.orange;
    const jointMat = new THREE.MeshStandardMaterial({ color: 0x1a252a, metalness: 0.7, roughness: 0.45 });

    const foot = cyl(0.45, 0.52, 0.18, M.dark, 0, 0.09, 0, 20, g);
    addEdges(foot, 0x45f0ff, 0.2);
    const base = cyl(0.34, 0.4, 0.3, orange, 0, 0.31, 0, 20, g);
    const baseRing = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.02, 6, 24), M.cyan);
    baseRing.rotation.x = Math.PI / 2;
    baseRing.position.y = 0.47;
    g.add(baseRing);

    const turret = new THREE.Group();
    turret.position.y = 0.48;
    g.add(turret);
    cyl(0.3, 0.3, 0.24, jointMat, 0, 0.05, 0, 18, turret);
    box(0.3, 0.38, 0.42, orange, 0, 0.22, 0, turret);
    const shoulder = new THREE.Group();
    shoulder.position.y = 0.38;
    turret.add(shoulder);
    cyl(0.21, 0.21, 0.44, jointMat, 0, 0, 0, 16, shoulder);
    shoulder.children[0].rotation.z = Math.PI / 2;
    const upper = box(0.27, 1.08, 0.34, orange, 0, 0.55, 0, shoulder);
    addEdges(upper, 0xffb072, 0.16);
    const elbow = new THREE.Group();
    elbow.position.y = 1.1;
    shoulder.add(elbow);
    cyl(0.18, 0.18, 0.4, jointMat, 0, 0, 0, 16, elbow).rotation.z = Math.PI / 2;
    const fore = box(0.22, 0.88, 0.27, orange, 0, 0.43, 0, elbow);
    addEdges(fore, 0xffb072, 0.14);
    const wrist = new THREE.Group();
    wrist.position.y = 0.87;
    elbow.add(wrist);
    cyl(0.15, 0.15, 0.28, jointMat, 0, 0, 0, 14, wrist).rotation.z = Math.PI / 2;
    box(0.19, 0.22, 0.2, jointMat, 0, 0.17, 0, wrist);
    const gripper = new THREE.Group();
    gripper.position.y = 0.3;
    wrist.add(gripper);
    box(0.34, 0.08, 0.12, M.metal, 0, 0.04, 0, gripper);
    box(0.07, 0.18, 0.07, M.metal, -0.14, -0.08, 0, gripper);
    box(0.07, 0.18, 0.07, M.metal, 0.14, -0.08, 0, gripper);
    const tipGlow = glowSprite(0x45f0ff, 0.3, 0.2);
    tipGlow.position.set(0, 0.15, 0);
    wrist.add(tipGlow);

    animations.push((t) => {
      turret.rotation.y = Math.sin(t * 0.48) * 1.2 + 0.2;
      shoulder.rotation.z = -0.7 + Math.sin(t * 0.62 + 0.8) * 0.38;
      elbow.rotation.z = 1.2 + Math.sin(t * 0.72 + 2.1) * 0.45;
      wrist.rotation.z = -0.8 + Math.sin(t * 0.9 + 1.2) * 0.3;
    });
    return g;
  }

  /* ── Gearbox assembly ───────────────────────── */
  function createGearbox(scale = 1) {
    const g = new THREE.Group();
    g.scale.setScalar(scale);
    const shell = new THREE.MeshStandardMaterial({ color: 0x164a5a, metalness: 0.78, roughness: 0.32 });
    const shellDark = new THREE.MeshStandardMaterial({ color: 0x0b2a34, metalness: 0.7, roughness: 0.42 });

    const base = box(3.2, 0.16, 1.78, shellDark, 0, 0.08, 0, g);
    addEdges(base, 0x4cb3c6, 0.32);
    box(3.0, 0.2, 1.52, shellDark, 0, 0.25, 0, g);
    // back plate + frame rails
    box(3.0, 1.72, 0.13, shell, 0, 1.12, -0.64, g);
    box(3.0, 0.16, 1.48, shell, 0, 2.0, 0, g);
    box(0.18, 1.6, 1.48, shell, -1.41, 1.12, 0, g);
    box(0.18, 1.6, 1.48, shell, 1.41, 1.12, 0, g);
    box(3.02, 0.18, 1.5, shell, 0, 0.36, 0, g);
    // inspection cover
    const cover = box(2.92, 1.55, 0.035, M.glass, 0, 1.16, 0.77, g);
    addEdges(cover, 0x5cdff1, 0.42);
    // top inspection lid
    const lid = box(2.5, 0.035, 1.05, M.glass, 0, 2.04, 0, g);
    addEdges(lid, 0x5cdff1, 0.26);

    // gear train
    const g1 = createGearMesh(0.62, 28, 0.18, 0xbacbd0, 0.27);
    g1.position.set(-0.62, 1.13, 0.08);
    g.add(g1);
    const g2 = createGearMesh(0.38, 20, 0.16, 0xa8bec4, 0.24);
    g2.position.set(0.34, 1.35, 0.08);
    g.add(g2);
    const g3 = createGearMesh(0.29, 16, 0.15, 0x96acb2, 0.23);
    g3.position.set(0.96, 0.9, 0.08);
    g.add(g3);
    gearSpinners.push({ obj: g1, speed: -0.6 });
    gearSpinners.push({ obj: g2, speed: 0.98 });
    gearSpinners.push({ obj: g3, speed: -1.5 });

    // shafts and bearing bosses
    [[-0.62, 1.13], [0.34, 1.35], [0.96, 0.9]].forEach(([x, y]) => {
      const shaft = cyl(0.075, 0.075, 1.42, M.steel, x, y, 0, 14, g);
      shaft.rotation.x = Math.PI / 2;
      const bearing = cyl(0.15, 0.15, 0.11, M.brushed, x, y, 0.66, 18, g);
      bearing.rotation.x = Math.PI / 2;
      const bearing2 = bearing.clone();
      bearing2.position.z = -0.56;
      g.add(bearing2);
    });

    // bolts and label plate
    for (let x = -1.28; x <= 1.28; x += 0.64) {
      const bolt = cyl(0.045, 0.045, 0.04, M.steel, x, 0.42, 0.795, 8, g);
      bolt.rotation.x = Math.PI / 2;
      const bolt2 = cyl(0.045, 0.045, 0.04, M.steel, x, 1.94, 0.795, 8, g);
      bolt2.rotation.x = Math.PI / 2;
    }
    box(1.15, 0.24, 0.045, new THREE.MeshStandardMaterial({ color: 0x0a1d24, metalness: 0.4, roughness: 0.5 }), -0.75, 0.47, 0.8, g);
    const plate = box(0.78, 0.09, 0.02, M.cyan, -0.75, 0.47, 0.828, g);
    plate.castShadow = false;
    for (let i = 0; i < 4; i++) {
      box(0.14, 0.012, 0.012, M.steel, -1.05 + i * 0.19, 0.47, 0.834, g);
    }

    // oil sight glass and side ports
    const sight = cyl(0.1, 0.1, 0.04, new THREE.MeshBasicMaterial({ color: 0x43e08b }), 1.0, 0.68, 0.8, 14, g);
    sight.rotation.x = Math.PI / 2;
    cyl(0.16, 0.16, 0.2, M.brushed, -1.51, 1.1, 0.2, 14, g).rotation.z = Math.PI / 2;

    g.userData.gears = [g1, g2, g3];
    return g;
  }

  /* ── Assembly station ───────────────────────── */
  function createAssemblyStation() {
    const g = new THREE.Group();
    const platform = box(5.6, 0.13, 3.2, M.dark, 0, 0.065, 0, g);
    addEdges(platform, 0x45f0ff, 0.28);

    // Assembly bench
    box(3.0, 0.78, 1.5, M.paint, -0.25, 0.49, 0, g);
    box(3.3, 0.13, 1.74, M.brushed, -0.25, 0.94, 0, g);
    addEdges(box(3.3, 0.13, 1.74, new THREE.MeshBasicMaterial({ color: 0x2d4b55 }), -0.25, 0.94, 0, g), 0x7bc5d2, 0.18);
    // bench details
    for (let i = 0; i < 3; i++) {
      box(0.7, 0.3, 0.04, M.dark, -1.1 + i * 0.8, 0.54, 0.77, g);
    }

    const boxUnit = createGearbox(0.92);
    boxUnit.position.set(-0.25, 1.05, 0);
    g.add(boxUnit);

    // Holographic rings around the gearbox
    const holoMat = new THREE.MeshBasicMaterial({ color: 0x45f0ff, transparent: true, opacity: 0.26, side: THREE.DoubleSide });
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.012, 6, 80), holoMat);
    ring1.rotation.x = Math.PI / 2;
    ring1.position.set(-0.25, 2.7, 0);
    g.add(ring1);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.006, 6, 80), holoMat);
    ring2.rotation.x = Math.PI / 2;
    ring2.position.set(-0.25, 2.42, 0);
    g.add(ring2);
    // scanning plane
    const scanMat = new THREE.MeshBasicMaterial({ color: 0x45f0ff, transparent: true, opacity: 0.11, side: THREE.DoubleSide });
    const scan = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 1.7), scanMat);
    scan.rotation.x = -Math.PI / 2;
    scan.position.set(-0.25, 1.2, 0);
    g.add(scan);

    // Robot
    const robot = createRobotArm(0.85);
    robot.position.set(2.15, 0.04, 0.45);
    g.add(robot);

    // parts bins + tool trolley
    for (let i = 0; i < 3; i++) {
      const bin = createCrate(0.68, 0.36, 0.48, 0x173f4b, i === 1 ? 0xffb545 : 0x45f0ff);
      bin.position.set(-1.75 + i * 0.78, 0.12, 1.18);
      g.add(bin);
    }
    box(0.7, 0.75, 0.4, M.orangeDark, 2.2, 0.37, -1.2, g);
    for (let i = 0; i < 3; i++) {
      box(0.5, 0.025, 0.02, M.steel, 2.2, 0.25 + i * 0.14, -0.99, g);
    }
    const light = statusLight(0x43e08b, 2.15, 0.8, 0.45, g);

    // overhead status bar
    box(3.0, 0.05, 0.06, new THREE.MeshBasicMaterial({ color: 0x45f0ff, transparent: true, opacity: 0.5 }), -0.25, 3.25, 0.7, g).castShadow = false;

    animations.push((t) => {
      ring1.rotation.z = t * 0.25;
      ring2.rotation.z = -t * 0.16;
      scan.position.y = 1.2 + Math.sin(t * 1.2) * 0.55;
      scanMat.opacity = 0.06 + Math.abs(Math.sin(t * 1.2)) * 0.1;
      light.glow.material.opacity = 0.25 + Math.sin(t * 2.2) * 0.12;
    });
    return g;
  }

  /* ── Online inspection arch ─────────────────── */
  function createInspectionStation() {
    const g = new THREE.Group();
    // arch over the conveyor
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x1c4a58, metalness: 0.76, roughness: 0.3 });
    box(0.18, 3.0, 0.22, frameMat, 0, 1.5, -0.88, g);
    box(0.18, 3.0, 0.22, frameMat, 0, 1.5, 0.88, g);
    box(0.18, 0.22, 2.05, frameMat, 0, 3.0, 0, g);
    const archEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(0.28, 3.15, 2.1)),
      new THREE.LineBasicMaterial({ color: 0x45f0ff, transparent: true, opacity: 0.22 })
    );
    archEdges.position.y = 1.55;
    g.add(archEdges);

    // scanner housings
    [-0.88, 0.88].forEach((z) => {
      const housing = box(0.32, 1.0, 0.35, M.dark, 0, 2.1, z, g);
      addEdges(housing, 0x45f0ff, 0.35);
      box(0.22, 0.12, 0.03, M.cyan, 0, 2.1, z + (z > 0 ? 0.18 : -0.18), g).castShadow = false;
    });
    // top beam light
    box(0.12, 0.08, 1.55, M.cyan, 0, 2.83, 0, g).castShadow = false;
    // scanning plane
    const scanMat = new THREE.MeshBasicMaterial({
      color: 0x45f0ff, transparent: true, opacity: 0.12, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(1.85, 2.25), scanMat);
    plane.rotation.y = Math.PI / 2;
    plane.position.set(0, 1.68, 0);
    g.add(plane);
    // horizontal scan line
    const line = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.035), new THREE.MeshBasicMaterial({
      color: 0x8cffff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, blending: THREE.AdditiveBlending
    }));
    line.rotation.y = Math.PI / 2;
    g.add(line);
    // console beside the line
    box(0.8, 1.1, 0.5, M.blue, 0, 0.55, 1.75, g);
    const screen = box(0.6, 0.36, 0.015, new THREE.MeshBasicMaterial({ color: 0x2cb4c8, transparent: true, opacity: 0.8 }), 0, 0.76, 2.01, g);
    screen.castShadow = false;
    for (let i = 0; i < 4; i++) {
      box(0.45, 0.02, 0.01, M.cyanDim, 0, 0.55 - i * 0.06, 2.02, g);
    }
    const light = statusLight(0x43e08b, 0, 3.08, 0.72, g);

    animations.push((t) => {
      const py = 0.65 + (Math.sin(t * 1.8) * 0.5 + 0.5) * 2.1;
      line.position.y = py;
      scanMat.opacity = 0.05 + Math.sin(t * 3.2) * 0.03;
      light.glow.material.opacity = 0.22 + Math.sin(t * 2.8) * 0.13;
    });
    return g;
  }

  /* ── AGV + floating digital gear ────────────── */
  function createAgv() {
    const g = new THREE.Group();
    const body = box(1.4, 0.38, 0.9, M.orange, 0, 0.42, 0, g);
    addEdges(body, 0xffc08a, 0.2);
    box(1.15, 0.12, 0.72, M.dark, 0, 0.1, 0, g);
    for (let i = 0; i < 4; i++) {
      const wheel = cyl(0.16, 0.16, 0.13, M.rubber, (i < 2 ? -0.44 : 0.44), 0.18, (i % 2 ? 0.4 : -0.4), 12, g);
      wheel.rotation.z = Math.PI / 2;
    }
    for (let i = 0; i < 2; i++) {
      const crate = createCrate(0.5, 0.42, 0.55, 0x234f5a, 0x45f0ff);
      crate.position.set(-0.28 + i * 0.58, 0.58, 0);
      g.add(crate);
    }
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffb545 }));
    beacon.position.set(0, 0.8, 0.38);
    g.add(beacon);
    const glow = glowSprite(0xffb545, 0.45, 0.4);
    glow.position.copy(beacon.position);
    g.add(glow);
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.6), new THREE.MeshBasicMaterial({ color: 0x45f0ff, transparent: true, opacity: 0.06, side: THREE.DoubleSide }));
    beam.rotation.x = -Math.PI / 2;
    beam.position.y = 0.025;
    g.add(beam);
    animations.push((t) => {
      glow.material.opacity = 0.2 + Math.sin(t * 4) * 0.18;
    });
    return g;
  }

  function createDigitalGear() {
    const g = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({
      color: 0x2cd9ec, emissive: 0x1cb6cf, emissiveIntensity: 1.25,
      metalness: 0.4, roughness: 0.2, transparent: true, opacity: 0.22, side: THREE.DoubleSide
    });
    const gear = new THREE.Mesh(gearGeometry(1.15, 36, 0.08, 0.3), material);
    g.add(gear);
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(gear.geometry, 45),
      new THREE.LineBasicMaterial({ color: 0x7ef8ff, transparent: true, opacity: 0.72 })
    );
    g.add(edges);
    const inner = createGearMesh(0.44, 18, 0.06, 0x45f0ff, 0.32, {
      metalness: 0.2, roughness: 0.2, emissive: 0x1a98ad, emissiveIntensity: 0.8,
      edgeColor: 0x7ef8ff, edgeOpacity: 0.4
    });
    g.add(inner);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(1.65, 0.012, 6, 90), new THREE.MeshBasicMaterial({ color: 0x45f0ff, transparent: true, opacity: 0.3 }));
    g.add(halo);
    const halo2 = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.006, 6, 90), new THREE.MeshBasicMaterial({ color: 0x45f0ff, transparent: true, opacity: 0.18 }));
    halo2.rotation.z = 0.5;
    g.add(halo2);
    const glow = glowSprite(0x45f0ff, 4.2, 0.16);
    g.add(glow);
    animations.push((t) => {
      gear.rotation.z = t * 0.1;
      edges.rotation.z = t * 0.1;
      inner.rotation.z = -t * 0.22;
      halo.rotation.z = -t * 0.08;
      halo.rotation.x = Math.sin(t * 0.4) * 0.35;
      halo2.rotation.z = t * 0.16;
      material.opacity = 0.17 + Math.sin(t * 1.7) * 0.04;
    });
    return g;
  }

  /* ── End-to-end material route overlay ──────── */
  function buildProcessRouteOverlay() {
    const group = new THREE.Group();
    const points = ROUTE_PATH.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const up = new THREE.Vector3(0, 1, 0);

    // Tangent at each path point (average of neighbouring segments) and the
    // horizontal side vector used for the ribbon width.
    const tangents = points.map((p, i) => {
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(points.length - 1, i + 1)];
      return new THREE.Vector3().subVectors(b, a).normalize();
    });
    const sides = tangents.map((t, i) => {
      if (i === 0 || i === tangents.length - 1) {
        return new THREE.Vector3().crossVectors(t, up).normalize();
      }
      const prev = tangents[i - 1];
      const next = tangents[i + 1];
      const avg = new THREE.Vector3().addVectors(prev, next);
      if (avg.lengthSq() < 1e-6) return new THREE.Vector3().crossVectors(t, up).normalize();
      avg.normalize();
      const side = new THREE.Vector3().crossVectors(avg, up);
      if (side.lengthSq() < 1e-6) return new THREE.Vector3().crossVectors(t, up).normalize();
      side.normalize();
      const miter = clamp(1 / Math.max(0.42, avg.dot(prev)), 1, 1.9);
      return side.multiplyScalar(miter);
    });

    function ribbonGeometry(halfWidth, lift, uScale) {
      const pos = [];
      const uv = [];
      const idx = [];
      let dist = 0;
      points.forEach((p, i) => {
        if (i > 0) dist += p.distanceTo(points[i - 1]);
        const s = sides[i];
        pos.push(p.x - s.x * halfWidth, p.y + lift, p.z - s.z * halfWidth);
        pos.push(p.x + s.x * halfWidth, p.y + lift, p.z + s.z * halfWidth);
        uv.push(dist * uScale, 0, dist * uScale, 1);
        if (i < points.length - 1) {
          const a = i * 2;
          idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      return geo;
    }

    // Chevron atlas: opaque alpha comes from additive blending (black = none).
    const c = document.createElement('canvas');
    c.width = 96;
    c.height = 48;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, 96, 48);
    const drawChevron = (x0, mid, width, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = 'miter';
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(x0, 5);
      ctx.lineTo(mid, 24);
      ctx.lineTo(x0, 43);
      ctx.stroke();
    };
    drawChevron(12, 36, 7, '#eaffff');
    drawChevron(48, 72, 6, '#7deeff');
    const arrowTex = new THREE.CanvasTexture(c);
    arrowTex.wrapS = THREE.RepeatWrapping;
    arrowTex.wrapT = THREE.ClampToEdgeWrapping;
    arrowTex.anisotropy = Math.min(4, maxAniso);
    arrowTex.minFilter = THREE.LinearMipmapLinearFilter;

    const baseMat = new THREE.MeshBasicMaterial({
      color: 0x2fd8ef, transparent: true, opacity: 0.14, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    const base = new THREE.Mesh(ribbonGeometry(0.125, 0.002, 1.6), baseMat);
    base.renderOrder = 2;
    base.frustumCulled = false;
    group.add(base);

    const arrowMat = new THREE.MeshBasicMaterial({
      map: arrowTex, color: 0x9ff4ff, transparent: true, opacity: 0.82, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    const chevrons = new THREE.Mesh(ribbonGeometry(0.085, 0.012, 1.55), arrowMat);
    chevrons.renderOrder = 3;
    chevrons.frustumCulled = false;
    group.add(chevrons);

    // Glow beacons where the route meets each station (overview / flow).
    const beacons = [
      [-11.5, 0.30, -0.14],
      [stations[1].x, 0.24, 0.36], [stations[2].x, 0.24, 0.36], [stations[3].x, 0.24, 0.36],
      [stations[4].x, 0.24, 0.36], [stations[5].x, 0.24, 0.36],
      [10.2, 1.52, 1.4],
      [11.3, 0.30, -0.12]
    ];
    const bPos = new Float32Array(beacons.length * 3);
    beacons.forEach((p, i) => { bPos[i * 3] = p[0]; bPos[i * 3 + 1] = p[1]; bPos[i * 3 + 2] = p[2]; });
    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
    const beaconMat = new THREE.PointsMaterial({
      color: 0xa8f7ff, size: 0.5, map: glowTexture, transparent: true, opacity: 0.8,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true
    });
    const beaconPts = new THREE.Points(bGeo, beaconMat);
    beaconPts.frustumCulled = false;
    group.add(beaconPts);

    const overlay = {
      group, base, chevrons, arrows: arrowMat, beacons: beaconMat, boost: 0,
      update(dt, t, boostTarget) {
        if (!group.visible) return;
        overlay.boost = lerp(overlay.boost, boostTarget, Math.min(1, dt * 3.4));
        arrowTex.offset.x -= dt * (0.36 + overlay.boost * 0.5);
        arrowMat.opacity = 0.74 + overlay.boost * 0.22 + Math.sin(t * 2.1) * 0.05;
        baseMat.opacity = 0.12 + overlay.boost * 0.15;
        beaconMat.opacity = 0.5 + overlay.boost * 0.3 + Math.sin(t * 2.4) * 0.1;
        beaconMat.size = 0.44 + overlay.boost * 0.14 + Math.sin(t * 2.4) * 0.04;
      }
    };
    return overlay;
  }

  /* ── End-to-end utility piping system ───────── */
  function buildPipeSystem() {
    const group = new THREE.Group();
    const R = PIPE_RACK;
    const dummy = new THREE.Object3D();
    const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 9, 1);
    const sphGeo = new THREE.SphereGeometry(1, 9, 7);
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);

    const media = {};
    PIPE_MEDIA.forEach((m) => {
      media[m.key] = {
        def: m,
        mat: new THREE.MeshStandardMaterial({
          color: m.color, emissive: m.color, emissiveIntensity: 0.16,
          metalness: 0.3, roughness: 0.38, transparent: true, opacity: 0.97, toneMapped: false
        }),
        segs: [], elbows: [], boxes: [], flows: []
      };
    });

    function addSeg(key, x1, y1, z1, x2, y2, z2, radius) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const dz = z2 - z1;
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (len < 1e-5) return;
      let rx = 0;
      let rz = 0;
      if (Math.abs(dx) > 0.5 * len) rz = Math.PI / 2;
      else if (Math.abs(dz) > 0.5 * len) rx = Math.PI / 2;
      media[key].segs.push({
        x: (x1 + x2) / 2, y: (y1 + y2) / 2, z: (z1 + z2) / 2, rx, rz, r: radius, len
      });
    }
    function addElbow(key, x, y, z, radius) {
      media[key].elbows.push({ x, y, z, r: radius || 0.074 });
    }
    function addAccent(key, x, y, z, sx, sy, sz) {
      media[key].boxes.push({ x, y, z, sx, sy, sz });
    }

    // Structural boxes grouped by material so the whole rack is one draw call.
    const rack = { brushed: [], paint: [], dark: [] };
    function addBox(kind, x, y, z, sx, sy, sz, rx) {
      rack[kind].push({ x, y, z, sx, sy, sz, rx: rx || 0 });
    }
    function addCyl(x, y, z, r, len, axis) {
      let rx = 0;
      let rz = 0;
      if (axis === 'x') rz = Math.PI / 2;
      else if (axis === 'z') rx = Math.PI / 2;
      rack.brushed.push({ cyl: true, x, y, z, r, len, rx, rz });
    }

    // Trunks, supply risers and end flanges.
    PIPE_MEDIA.forEach((m) => {
      addSeg(m.key, R.supplyX, R.trunkY, m.z, R.endX, R.trunkY, m.z, R.r);
      addElbow(m.key, R.supplyX, R.trunkY, m.z, 0.088);
      addSeg(m.key, R.supplyX, R.trunkY, m.z, R.supplyX, m.unitTop, m.z, R.r);
      addSeg(m.key, R.endX - 0.03, R.trunkY, m.z, R.endX + 0.05, R.trunkY, m.z, 0.098);
      media[m.key].flows.push({
        key: m.key, a: [R.supplyX + 0.25, R.trunkY, m.z], b: [R.endX - 0.3, R.trunkY, m.z],
        dir: m.dir, count: 34, speed: 1.45, color: m.color
      });
    });

    // Station drop branches: tee riser -> horizontal branch -> elbow -> drop.
    PIPE_DROPS.forEach((drops) => {
      drops.forEach(([key, x, top, z]) => {
        const m = PIPE_MEDIA_BY_KEY[key];
        addSeg(key, x, R.trunkY, m.z, x, R.branchY, m.z, R.br);
        addElbow(key, x, R.branchY, m.z, 0.072);
        addSeg(key, x, R.branchY, m.z, x, R.branchY, z, R.br);
        addElbow(key, x, R.branchY, z, 0.072);
        addSeg(key, x, R.branchY, z, x, top + 0.04, z, R.br);
        addSeg(key, x, top + 0.02, z, x, top + 0.21, z, 0.11);
        addSeg(key, x, top + 0.21, z, x, top + 0.28, z, 0.074);
        media[key].flows.push({
          key, a: [x, R.branchY - 0.05, z], b: [x, top + 0.25, z],
          dir: m.dir, count: 3, speed: 1.1, color: m.color
        });
      });
    });

    // ── Utility supply skid (left end) ──
    // gas pressure regulating skid
    addBox('dark', -16.55, 0.06, -6.30, 1.04, 0.12, 0.64);
    addBox('paint', -16.55, 0.47, -6.30, 0.92, 0.72, 0.54);
    addBox('brushed', -16.55, 0.86, -6.30, 0.98, 0.07, 0.6);
    addCyl(-16.82, 1.18, -6.30, 0.125, 0.72, 'y');
    addCyl(-16.28, 1.18, -6.30, 0.125, 0.72, 'y');
    addSeg('gas', -16.82, 1.12, -6.30, -16.82, 1.2, -6.30, 0.14);
    addSeg('gas', -16.28, 1.12, -6.30, -16.28, 1.2, -6.30, 0.14);
    addAccent('gas', -16.55, 1.445, -6.30, 0.86, 0.12, 0.2);

    // cooling tower serving supply water (z = -5.96) and return water (z = -5.62)
    addBox('dark', -16.55, 0.07, -5.78, 1.06, 0.14, 0.86);
    addBox('paint', -16.55, 0.72, -5.78, 0.95, 1.18, 0.76);
    addBox('brushed', -16.55, 1.30, -5.78, 0.99, 0.05, 0.80);
    for (let i = 0; i < 4; i++) addBox('brushed', -16.55, 0.42 + i * 0.19, -5.39, 0.74, 0.045, 0.03);
    addCyl(-16.08, 1.41, -5.78, 0.30, 0.2, 'y');
    addCyl(-16.08, 1.52, -5.78, 0.1, 0.04, 'y');
    addAccent('water', -16.55, 1.15, -5.372, 0.66, 0.06, 0.03);
    addAccent('return', -16.07, 0.92, -5.78, 0.03, 0.07, 0.58);

    // compressed-air receiver + compressor
    addBox('dark', -16.55, 0.06, -5.28, 0.9, 0.12, 0.72);
    addCyl(-16.55, 0.96, -5.28, 0.29, 1.5, 'y');
    addCyl(-16.55, 1.71, -5.28, 0.31, 0.08, 'y');
    addSeg('air', -16.55, 1.34, -5.28, -16.55, 1.42, -5.28, 0.295);
    addBox('dark', -17.36, 0.05, -5.28, 0.56, 0.1, 0.6);
    addBox('paint', -17.36, 0.45, -5.28, 0.46, 0.78, 0.5);
    addAccent('air', -17.12, 0.58, -5.28, 0.03, 0.22, 0.3);

    // cutting / grinding fluid mixing tank
    addBox('dark', -16.55, 0.06, -4.92, 0.9, 0.12, 0.72);
    addCyl(-16.55, 0.80, -4.92, 0.32, 1.34, 'y');
    addCyl(-16.55, 1.50, -4.92, 0.34, 0.08, 'y');
    addSeg('fluid', -16.55, 1.12, -4.92, -16.55, 1.20, -4.92, 0.33);

    // +z faces of the skids get status bars (menu-strip look)
    for (let i = 0; i < 3; i++) addBox('dark', -16.82 + i * 0.27, 0.33, -6.012, 0.16, 0.08, 0.02);

    // OP-60 utility manifold pedestal (carries the water / return / air drops)
    addBox('brushed', 4.24, 0.16, -3.28, 0.34, 0.06, 0.34);
    addBox('brushed', 4.24, 1.325, -3.28, 0.14, 2.27, 0.14);
    addBox('paint', 4.24, 2.54, -3.28, 0.94, 0.16, 0.26);
    addBox('brushed', 4.24, 2.61, -3.28, 0.98, 0.03, 0.30);

    // ── Pipe rack structure ──
    R.posts.forEach((x) => {
      addBox('brushed', x, 0.02, R.postZ, 0.28, 0.04, 0.28);
      addBox('brushed', x, R.postH / 2, R.postZ, 0.1, R.postH, 0.1);
      addBox('brushed', x, R.armY, R.armZ, 0.09, 0.09, R.armHalf * 2);
      addBox('brushed', x, 4.96, -5.06, 0.06, 0.06, 1.27, 0.808);
    });
    addBox('brushed', 0, 0.34, R.postZ, 30.3, 0.07, 0.07);
    addBox('brushed', 0, R.armY, R.postZ, 30.3, 0.06, 0.06);

    // ── Distribution / recovery manifold (right end) ──
    addBox('dark', R.panelX + 0.05, 0.07, -5.62, 0.95, 0.14, 2.2);
    addBox('paint', R.panelX, 2.95, -5.62, R.panelW, 5.75, 1.85);
    addBox('brushed', R.panelX + 0.085, 5.0, -5.62, 0.04, 0.08, 1.72);
    addBox('brushed', R.panelX + 0.085, 0.36, -5.62, 0.04, 0.08, 1.72);
    PIPE_MEDIA.forEach((m) => {
      addAccent(m.key, R.panelX + 0.078, 2.98, m.z, 0.024, 5.08, 0.05);
      addAccent(m.key, R.panelX + 0.094, R.trunkY, m.z, 0.036, 0.3, 0.22);
      addAccent(m.key, R.panelX + 0.09, 1.35, m.z, 0.03, 0.62, 0.09);
      addCyl(R.panelX + 0.13, 4.74, m.z, 0.095, 0.05, 'x');
      addCyl(R.panelX + 0.175, 4.74, m.z, 0.028, 0.1, 'x');
      addCyl(R.panelX + 0.11, 3.95, m.z, 0.062, 0.04, 'x');
      addCyl(R.panelX + 0.11, 2.55, m.z, 0.062, 0.04, 'x');
    });

    // ── Build instanced pipe geometry per media ──
    PIPE_MEDIA.forEach((m) => {
      const store = media[m.key];
      if (store.segs.length) {
        const inst = new THREE.InstancedMesh(cylGeo, store.mat, store.segs.length);
        store.segs.forEach((s, i) => {
          dummy.position.set(s.x, s.y, s.z);
          dummy.rotation.set(s.rx, 0, s.rz);
          dummy.scale.set(s.r, s.len, s.r);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
        });
        inst.instanceMatrix.needsUpdate = true;
        inst.frustumCulled = false;
        group.add(inst);
      }
      if (store.elbows.length) {
        const inst = new THREE.InstancedMesh(sphGeo, store.mat, store.elbows.length);
        store.elbows.forEach((s, i) => {
          dummy.position.set(s.x, s.y, s.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(s.r, s.r, s.r);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
        });
        inst.instanceMatrix.needsUpdate = true;
        inst.frustumCulled = false;
        group.add(inst);
      }
      if (store.boxes.length) {
        const inst = new THREE.InstancedMesh(boxGeo, store.mat, store.boxes.length);
        store.boxes.forEach((b, i) => {
          dummy.position.set(b.x, b.y, b.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(b.sx, b.sy, b.sz);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
        });
        inst.instanceMatrix.needsUpdate = true;
        inst.frustumCulled = false;
        group.add(inst);
      }
    });

    const rackMat = {
      brushed: M.brushed, paint: M.paint, dark: M.dark
    };
    Object.keys(rack).forEach((kind) => {
      const planks = rack[kind].filter((b) => !b.cyl);
      const tubes = rack[kind].filter((b) => b.cyl);
      if (planks.length) {
        const inst = new THREE.InstancedMesh(boxGeo, rackMat[kind], planks.length);
        planks.forEach((b, i) => {
          dummy.position.set(b.x, b.y, b.z);
          dummy.rotation.set(b.rx, 0, 0);
          dummy.scale.set(b.sx, b.sy, b.sz);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
        });
        inst.instanceMatrix.needsUpdate = true;
        inst.frustumCulled = false;
        group.add(inst);
      }
      if (tubes.length) {
        const inst = new THREE.InstancedMesh(cylGeo, rackMat[kind], tubes.length);
        tubes.forEach((b, i) => {
          dummy.position.set(b.x, b.y, b.z);
          dummy.rotation.set(b.rx, 0, b.rz);
          dummy.scale.set(b.r, b.len, b.r);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
        });
        inst.instanceMatrix.needsUpdate = true;
        inst.frustumCulled = false;
        group.add(inst);
      }
    });

    // ── Signage sprites (belong to the pipe layer toggle) ──
    const supplyTag = makeLabel('公用工程源', 'UTILITY SUPPLY · CDA / CW / GAS', 0x45f0ff, '在线供给');
    supplyTag.scale.set(3.3, 3.3 * 0.275, 1);
    supplyTag.position.set(-16.55, 2.62, -5.55);
    group.add(supplyTag);
    const endTag = makeLabel('分配与回收集管', 'RETURN / DISTRIBUTION HEADER', 0x2fd3b8, '循环运行');
    endTag.scale.set(3.5, 3.5 * 0.275, 1);
    endTag.position.set(16.61, 6.6, -5.62);
    group.add(endTag);

    // ── Flowing particles along trunks and drop branches ──
    const flows = [];
    PIPE_MEDIA.forEach((m) => media[m.key].flows.forEach((f) => flows.push(f)));
    let total = 0;
    flows.forEach((f) => { f.start = total; total += f.count; });
    const positions = new Float32Array(total * 3);
    const colors = new Float32Array(total * 3);
    const phases = new Float32Array(total);
    const tmpColor = new THREE.Color();
    let cursor = 0;
    flows.forEach((f) => {
      tmpColor.setHex(f.color);
      for (let i = 0; i < f.count; i++) {
        phases[cursor] = (i + 0.5) / f.count;
        colors[cursor * 3] = tmpColor.r;
        colors[cursor * 3 + 1] = tmpColor.g;
        colors[cursor * 3 + 2] = tmpColor.b;
        positions[cursor * 3] = f.a[0];
        positions[cursor * 3 + 1] = f.a[1];
        positions[cursor * 3 + 2] = f.a[2];
        cursor++;
      }
    });
    const flowGeo = new THREE.BufferGeometry();
    flowGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    flowGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const flowMat = new THREE.PointsMaterial({
      size: 0.19, map: glowTexture, vertexColors: true, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true
    });
    const flowPoints = new THREE.Points(flowGeo, flowMat);
    flowPoints.frustumCulled = false;
    group.add(flowPoints);

    let elapsed = 0;
    let highlight = null;
    const system = {
      group,
      media,
      flows,
      flowMaterial: flowMat,
      dropCount: PIPE_DROPS.reduce((a, d) => a + d.length, 0),
      update(dt) {
        if (!group.visible) return;
        elapsed += dt;
        const arr = flowGeo.attributes.position.array;
        for (let fi = 0; fi < flows.length; fi++) {
          const f = flows[fi];
          const boost = highlight === f.key ? 2.1 : 1;
          const dir = f.dir >= 0 ? 1 : -1;
          for (let i = 0; i < f.count; i++) {
            const idx = f.start + i;
            let s = (phases[idx] + dir * elapsed * f.speed * boost) % 1;
            if (s < 0) s += 1;
            arr[idx * 3] = f.a[0] + (f.b[0] - f.a[0]) * s;
            arr[idx * 3 + 1] = f.a[1] + (f.b[1] - f.a[1]) * s;
            arr[idx * 3 + 2] = f.a[2] + (f.b[2] - f.a[2]) * s;
          }
        }
        flowGeo.attributes.position.needsUpdate = true;
        flowMat.opacity = 0.8 + Math.sin(elapsed * 3.1) * 0.1;
      },
      setHighlight(key) {
        highlight = key || null;
        PIPE_MEDIA.forEach((m) => {
          const store = media[m.key];
          const chosen = highlight === m.key;
          store.mat.opacity = !highlight ? 0.97 : (chosen ? 1 : 0.14);
          store.mat.emissiveIntensity = chosen ? 0.62 : 0.16;
        });
        flowMat.opacity = highlight ? 0.95 : 0.9;
        flowMat.size = highlight ? 0.24 : 0.19;
      }
    };
    return system;
  }

  /* ── Machining island ───────────────────────── */
  function createMachiningStation() {
    const g = new THREE.Group();
    const platform = box(4.7, 0.13, 2.9, M.dark, 0, 0.065, 0, g);
    addEdges(platform, 0x45f0ff, 0.24);

    const cnc1 = createCncMachine({ bodyColor: 0x174454, statusColor: 0x43e08b });
    cnc1.position.set(-1.2, 0.03, -0.22);
    cnc1.scale.setScalar(0.94);
    g.add(cnc1);
    const cnc2 = createCncMachine({ bodyColor: 0x154050, statusColor: 0x43e08b });
    cnc2.position.set(1.2, 0.03, -0.22);
    cnc2.scale.setScalar(0.94);
    cnc2.rotation.y = Math.PI;
    g.add(cnc2);

    const robot = createRobotArm(0.66);
    robot.position.set(0, 0.04, 1.02);
    g.add(robot);

    // small transfer table
    box(1.1, 0.12, 0.5, M.brushed, 0, 0.28, 1.1, g);
    box(0.6, 0.04, 0.4, new THREE.MeshBasicMaterial({ color: 0x45f0ff, transparent: true, opacity: 0.18 }), 0, 0.35, 1.1, g);

    // tool cabinet
    const cabinet = box(0.7, 1.0, 0.48, M.paint, -2.0, 0.5, 1.2, g);
    for (let i = 0; i < 3; i++) {
      box(0.6, 0.02, 0.01, M.steel, -2.0, 0.28 + i * 0.22, 1.45, g);
    }
    addEdges(cabinet, 0x3d7e8c, 0.2);

    statusLight(0x43e08b, 1.65, 2.2, 0.26, g);
    return g;
  }

  /* ── Layout / registration ──────────────────── */
  const invisMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
  const selectionRings = [];

  function registerStation(index, group, hitSize, hitY) {
    const s = stations[index];
    group.position.set(s.x, 0, s.z);
    group.userData.stationIndex = index;
    scene.add(group);
    stationGroups[index] = group;

    const hit = new THREE.Mesh(new THREE.BoxGeometry(hitSize[0], hitSize[1], hitSize[2]), invisMat);
    hit.position.y = hitY;
    hit.userData.stationIndex = index;
    group.add(hit);
    clickTargets.push(hit);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.2, 2.27, 80),
      new THREE.MeshBasicMaterial({ color: 0x45f0ff, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(s.x, 0.042, s.z);
    ring.visible = false;
    scene.add(ring);
    selectionRings[index] = ring;
  }

  // Buildings
  const rawBuilding = createWarehouse({ x: stations[0].x, z: stations[0].z, accent: 0x3fb8d0, side: 'left' });
  registerStation(0, rawBuilding.group, [6.6, 5.2, 6.0], 2.6);
  const finishedBuilding = createWarehouse({ x: stations[7].x, z: stations[7].z, accent: 0xffb545, side: 'right' });
  registerStation(7, finishedBuilding.group, [6.6, 5.2, 6.0], 2.6);

  // Stations
  registerStation(1, createPrepStation(), [4.2, 3.0, 2.9], 1.5);
  registerStation(2, createMachiningStation(), [4.8, 3.1, 3.0], 1.55);
  registerStation(3, createFurnace(), [3.4, 4.4, 3.0], 2.2);
  registerStation(4, createGrinder(), [3.2, 2.7, 2.5], 1.35);
  registerStation(5, createAssemblyStation(), [5.8, 3.6, 3.4], 1.8);
  registerStation(6, createInspectionStation(), [2.6, 3.3, 2.4], 1.65);

  const conveyor = createConveyor();

  // AGV on the front lane
  const agv = createAgv();
  agv.position.set(-4.5, 0, 3.55);
  scene.add(agv);

  // Holographic master gear above the assembly island
  const digitalGear = createDigitalGear();
  digitalGear.position.set(6.5, 5.0, -1.9);
  digitalGear.scale.setScalar(0.86);
  scene.add(digitalGear);

  // End-to-end material route + utility piping overlays
  ROUTE_OVERLAY = buildProcessRouteOverlay();
  scene.add(ROUTE_OVERLAY.group);
  PIPE_SYSTEM = buildPipeSystem();
  scene.add(PIPE_SYSTEM.group);

  // Labels
  addLabel(-12.6, 5.6, stations[0].z, '原料车间', 'WH-01 · 1,286 件', 0x45f0ff, '库存充足', 4.8, 0);
  addLabel(stations[1].x, 3.55, stations[1].z, '下料锻坯', 'OP-20 · 88s', 0x45f0ff, '运行中', 3.8, 1);
  addLabel(stations[2].x, 4.35, stations[2].z, '齿轮加工', 'OP-30 · 96s · GB/T 10095.1', 0x45f0ff, '运行中', 3.8, 2);
  addLabel(stations[3].x, 5.15, stations[3].z, '热处理', 'OP-40 · 860°C · 84s', 0xffb545, '保温中', 3.8, 3);
  addLabel(stations[4].x, 3.65, stations[4].z, '精密磨削', 'OP-50 · Ra 0.4 · 90s', 0x45f0ff, '运行中', 3.8, 4);
  addLabel(stations[5].x, 4.45, stations[5].z, '总成装配', 'OP-60 · 100s · 瓶颈', 0xffb545, '装配中', 3.8, 5);
  addLabel(stations[6].x, 5.55, stations[6].z, '在线检测', 'QC-01 · 88s · 99.2%', 0x43e08b, '检测中', 3.8, 6);
  addLabel(12.6, 5.6, stations[7].z, '成品车间', 'FG-01 · 78s · 328 台', 0xffb545, '待发运', 4.8, 7);
  let gearboxLabel = addLabel(6.5, 6.95, -1.9, '数字孪生总成', 'GBX-2407 · DIGITAL TWIN', 0x45f0ff, '实时同步', 4.35, -1);

  function updateGearboxLabel(code) {
    const next = makeLabel('数字孪生总成', code, 0x45f0ff, '实时同步');
    next.position.copy(gearboxLabel.position);
    next.scale.copy(gearboxLabel.userData.baseScale);
    next.userData.stationIndex = -1;
    next.userData.baseScale = gearboxLabel.userData.baseScale.clone();
    next.material.opacity = gearboxLabel.material.opacity;
    labelGroup.remove(gearboxLabel);
    if (gearboxLabel.material.map) gearboxLabel.material.map.dispose();
    gearboxLabel.material.dispose();
    labelGroup.add(next);
    gearboxLabel = next;
  }

  // Highlight the initial selected station
  selectionRings[selectedIndex].visible = true;

  /* ── Scene animation ────────────────────────── */
  function updateScene(dt, t) {
    conveyor.update(dt, t);
    gearSpinners.forEach((s) => { s.obj.rotation[s.axis || 'z'] = t * s.speed; });
    animations.forEach((fn) => fn(t, dt));

    // End-to-end overlays: route ribbon flows faster while the flow view plays
    if (ROUTE_OVERLAY) ROUTE_OVERLAY.update(dt, t, (activeView === 'flow' || tourActive) ? 1 : 0);
    if (PIPE_SYSTEM) PIPE_SYSTEM.update(dt);

    // AGV loop
    agv.position.x = Math.sin(t * 0.12 + 0.8) * 12.0;
    agv.rotation.y = Math.cos(t * 0.12 + 0.8) > 0 ? 0 : Math.PI;
    agv.position.y = Math.sin(t * 1.5) * 0.006;

    // Selected ring pulse
    const ring = selectionRings[selectedIndex];
    if (ring) {
      ring.rotation.z = t * 0.25;
      ring.material.opacity = 0.36 + Math.sin(t * 2.4) * 0.16;
      ring.scale.setScalar(1 + Math.sin(t * 2.4) * 0.018);
    }

    // Hologram bob
    digitalGear.position.y = 5.0 + Math.sin(t * 0.8) * 0.08;

    // Dynamic label scaling: keep labels legible at any camera distance and
    // fade non-selected stations during a close-up.
    const closeUp = camera.position.distanceTo(view.target) < 22;
    labelGroup.children.forEach((label, i) => {
      const base = label.userData.baseScale || label.scale.clone();
      if (!label.userData.baseScale) label.userData.baseScale = base.clone();
      const idx = label.userData.stationIndex;
      const isHover = hoveredIndex >= 0 && hoveredIndex < 8 && idx === hoveredIndex;
      const isSelected = idx === selectedIndex;
      const distance = camera.position.distanceTo(label.position);
      let factor = clamp(distance / 33, 0.48, 1.02);
      if (isSelected) factor *= 1.04;
      if (isHover) factor *= 1.05;
      label.scale.x = lerp(label.scale.x, base.x * factor, dt * 6);
      label.scale.y = lerp(label.scale.y, base.y * factor, dt * 6);

      let targetOpacity = 1;
      if (idx >= 0) {
        if (closeUp) targetOpacity = isSelected || isHover ? 1 : 0.09;
        else targetOpacity = isSelected ? 1 : 0.72;
      } else {
        targetOpacity = closeUp ? 0.45 : 0.9;
      }
      label.material.opacity = lerp(label.material.opacity, targetOpacity, dt * 5);
    });
  }

  /* ── HUD / station details ──────────────────── */
  const dom = {
    clock: $('#clock'),
    date: $('#date'),
    flowTrackFill: $('#flowTrackFill'),
    flowSteps: $$('.flow-step'),
    tooltip: $('#tooltip'),
    tooltipCode: $('#tooltipCode'),
    tooltipName: $('#tooltipName'),
    tooltipState: $('#tooltipState'),
    toast: $('#toast'),
    toastText: $('#toastText'),
    oeeRing: $('#oeeRing'),
    oeeValue: $('#oeeValue'),
    kpiOutput: $('#kpiOutput'),
    kpiYield: $('#kpiYield'),
    kpiEnergy: $('#kpiEnergy'),
    kpiWip: $('#kpiWip'),
    sceneKicker: $('#sceneKicker'),
    sceneHeading: $('#sceneHeading'),
    sceneSubline: $('#sceneSubline'),
    insightPanel: $('#insightPanel'),
    viewEyebrow: $('#viewEyebrow'),
    viewTitle: $('#viewTitle'),
    viewTabs: $('#viewTabs'),
    viewPanes: $('#viewPanes'),
    viewClose: $('#viewClose'),
    routeBtn: $('#routeBtn'),
    pipesBtn: $('#pipesBtn'),
    boot: $('#boot'),
    bootStatus: $('#bootStatus'),
    tourBtn: $('#tourBtn'),
    tourCta: $('#tourCta'),
    orbitBtn: $('#orbitBtn'),
    labelsBtn: $('#labelsBtn'),
    soundBtn: $('#soundBtn'),
    fpsStat: $('#fpsStat')
  };

  let toastTimeout = 0;
  let audioCtx = null;

  function playClick(freq = 660) {
    if (!soundOn) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.72, audioCtx.currentTime + 0.07);
      gain.gain.setValueAtTime(0.0001, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.025, audioCtx.currentTime + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.09);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.1);
    } catch (e) { /* audio is optional */ }
  }

  function showToast(message, duration = 2200) {
    dom.toastText.textContent = message;
    dom.toast.classList.add('show');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => dom.toast.classList.remove('show'), duration);
  }

  function updateStationUI(index) {
    const s = stations[index];
    if (window.NexusModules) NexusModules.call('station', moduleHost, s, index);

    dom.flowSteps.forEach((step, i) => {
      step.classList.toggle('active', i === index);
      step.classList.toggle('done', i < index);
    });
    dom.flowTrackFill.style.width = (index / (stations.length - 1) * 100) + '%';

    selectionRings.forEach((ring, i) => { ring.visible = i === index; });
    if (selectionRings[index]) {
      selectionRings[index].scale.setScalar(1);
    }
    updateActiveStationMarkers(index);
  }

  function selectStation(index, opts = {}) {
    index = clamp(index, 0, stations.length - 1);
    selectedIndex = index;
    updateStationUI(index);
    if (opts.focus !== false) focusStation(index);
    if (opts.beep) playClick(520 + index * 32);
  }

  /* ── Camera control ─────────────────────────── */
  let cameraHold = 0;
  let dragging = false;
  let dragMode = 'rotate';
  let lastPointerX = 0;
  let lastPointerY = 0;
  let dragDistance = 0;

  function responsiveRadius(base) {
    const w = window.innerWidth;
    if (w < 720) return base * 1.48;
    if (w < 1000) return base * 1.24;
    if (w < 1200) return base * 1.08;
    return base;
  }

  function focusStation(index) {
    const s = stations[index];
    goal.target.set(s.x, s.y, s.z);
    goal.radius = responsiveRadius(s.radius);
    goal.azimuth = s.azimuth;
    goal.polar = 1.12;
    cameraHold = 7.5;
  }

  function overviewCamera(instant = false) {
    const narrow = window.innerWidth < 1500;
    goal.target.set(narrow ? 1.2 : 2.0, narrow ? 1.3 : 2.0, 0);
    goal.radius = narrow ? responsiveRadius(35.5) : responsiveRadius(36.5);
    goal.azimuth = narrow ? 0.9 : 0.62;
    goal.polar = narrow ? 1.03 : 1.07;
    cameraHold = 3.0;
    if (instant) {
      view.target.copy(goal.target);
      view.radius = goal.radius;
      view.azimuth = goal.azimuth;
      view.polar = goal.polar;
    }
  }

  function updateCamera(dt, t) {
    cameraHold = Math.max(0, cameraHold - dt);
    if (orbitEnabled && !tourActive && cameraHold <= 0) {
      goal.azimuth += dt * 0.0085;
    }
    const k = 1 - Math.exp(-dt * 4.6);
    view.azimuth = lerp(view.azimuth, goal.azimuth, k);
    view.polar = lerp(view.polar, goal.polar, k);
    view.radius = lerp(view.radius, goal.radius, k);
    view.target.lerp(goal.target, k);

    const sinP = Math.sin(view.polar);
    camera.position.set(
      view.target.x + view.radius * sinP * Math.sin(view.azimuth),
      view.target.y + view.radius * Math.cos(view.polar),
      view.target.z + view.radius * sinP * Math.cos(view.azimuth)
    );
    camera.lookAt(view.target);
    camera.updateMatrixWorld();
  }

  /* ── Tour ───────────────────────────────────── */
  function setTourUI(active) {
    tourActive = active;
    dom.tourBtn.classList.toggle('active', active);
    dom.tourCta.classList.toggle('active', active);
    dom.tourBtn.querySelector('span').textContent = active ? '巡演中' : '巡演';
    dom.tourCta.querySelector('span').textContent = active ? '停止巡演' : '自动巡演';
  }

  function startTour() {
    setTourUI(true);
    tourIndex = 0;
    tourTimer = 0;
    selectStation(0, { focus: true });
    setNavActive('flow');
    applyView('flow');
    document.body.classList.add('view-open');
    showToast('全流程自动巡演已开启 · 每 5 秒切换工位', 2600);
  }

  function stopTour(show = true) {
    if (!tourActive) return;
    setTourUI(false);
    if (show) showToast('流程巡演已暂停');
  }

  function toggleTour() {
    if (tourActive) stopTour(); else startTour();
  }

  /* ── Navigation & insight views ─────────────── */
  function setNavActive(name) {
    $$('.rail-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  }

  let activeView = '';

  function stationLoadPct(s) {
    const n = parseInt(String(s.load), 10);
    return Number.isFinite(n) ? clamp(n, 0, 100) : 50;
  }

  function updateActiveStationMarkers(index) {
    if (!dom.viewPanes) return;
    $$('[data-station-index]', dom.viewPanes).forEach((el) => {
      el.classList.toggle('active', Number(el.dataset.stationIndex) === index);
    });
  }

  /* Shared host API exposed to the five pluggable modules. */
  const moduleHost = {
    data: {
      stations,
      PROCESS_ROUTE,
      ROUTE_ANALYSIS,
      PIPE_MEDIA,
      PIPE_MEDIA_BY_KEY
    },
    escHtml,
    formatNumber,
    stationLoadPct,
    getOutputValue: () => outputValue,
    getWipValue: () => wipValue,
    getEnergyValue: () => energyValue,
    getYieldValue: () => yieldValue,
    showToast,
    startTour,
    stopTour,
    selectStation,
    overviewCamera,
    openDesigner,
    openFastener: () => { if (window.FastenerDesigner) window.FastenerDesigner.open(); },
    highlightPipe: (key) => { if (PIPE_SYSTEM && pipesVisible) PIPE_SYSTEM.setHighlight(key); },
    clearPipeHighlight: () => { if (PIPE_SYSTEM) PIPE_SYSTEM.setHighlight(null); }
  };

  function moduleOf(name) {
    return window.NexusModules ? NexusModules.get(name) : null;
  }

  function moduleList() {
    return window.NexusModules ? NexusModules.list() : [];
  }

  function renderViewPanels() {
    if (window.NexusModules) NexusModules.call('render', moduleHost);
    dom.flowSteps.forEach((step, i) => {
      const r = PROCESS_ROUTE[i];
      if (!r) return;
      step.title = stations[i].code + ' ' + r.leg + ' · 节拍 ' + r.takt + ' s · ' + r.mode
        + (r.transferS > 0 ? ' 转运 ' + r.transferS + ' s' : ' 拉动上线') + ' · ' + r.gate + ' ' + r.gatePct.toFixed(1) + '%';
    });
    updateActiveStationMarkers(selectedIndex);
  }

  function applyView(name) {
    const list = moduleList();
    const mod = moduleOf(name) || list[0];
    if (!mod) return;
    name = mod.id;
    activeView = name;
    const meta = mod.meta || {};
    if (dom.viewEyebrow) dom.viewEyebrow.textContent = meta.eyebrow || '';
    if (dom.viewTitle) dom.viewTitle.textContent = meta.title || mod.tab || name;
    if (dom.sceneKicker) dom.sceneKicker.textContent = meta.kicker || '';
    if (dom.sceneHeading) dom.sceneHeading.textContent = meta.heading || meta.title || mod.tab || '';
    if (dom.sceneSubline) dom.sceneSubline.innerHTML = meta.subline || '';
    if (dom.insightPanel) dom.insightPanel.dataset.view = name;
    if (dom.viewTabs) {
      $$('[data-view-tab]', dom.viewTabs).forEach((b) => {
        const on = b.dataset.viewTab === name;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
    }
    if (dom.viewPanes) {
      $$('.view-pane', dom.viewPanes).forEach((p) => {
        const on = p.dataset.pane === name;
        p.classList.toggle('active', on);
        p.hidden = !on;
      });
    }
    setNavActive(name);
  }

  function switchView(name, source) {
    const mod = moduleOf(name) || moduleList()[0];
    if (!mod) return;
    name = mod.id;
    applyView(name);
    setNavActive(name);
    document.body.classList.add('view-open');
    if (source === 'rail') {
      if (window.NexusModules) NexusModules.invoke(name, 'activate', moduleHost, 'rail');
    } else if (source === 'tab') {
      const meta = mod.meta || {};
      showToast('已切换视图 · ' + (meta.title || mod.tab || name), 1600);
    }
  }

  const railEl = $('.rail');
  if (railEl) {
    railEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.rail-btn');
      if (!btn) return;
      const viewName = btn.dataset.view;
      if (viewName === 'design') {
        openDesigner();
        return;
      }
      if (viewName === 'fastener') {
        if (window.FastenerDesigner) window.FastenerDesigner.open();
        return;
      }
      if (moduleOf(viewName)) switchView(viewName, 'rail');
      else {
        setNavActive(viewName);
        showToast('操作提示：拖拽旋转 / 滚轮缩放 / 点击设备查看数据', 3200);
      }
    });
  }

  if (dom.viewTabs) {
    dom.viewTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-view-tab]');
      if (!btn) return;
      switchView(btn.dataset.viewTab, 'tab');
    });
  }
  if (dom.viewClose) {
    dom.viewClose.addEventListener('click', () => {
      document.body.classList.remove('view-open');
    });
  }
  if (dom.viewPanes) {
    dom.viewPanes.addEventListener('click', (e) => {
      const target = e.target.closest('[data-station-index]');
      if (!target || !dom.viewPanes.contains(target)) return;
      const idx = Number(target.dataset.stationIndex);
      if (!Number.isInteger(idx) || !stations[idx]) return;
      stopTour(false);
      selectStation(idx, { focus: true, beep: true });
      showToast('已定位 ' + stations[idx].code + ' ' + stations[idx].name, 1800);
    });
  }

  /* ── UI events ──────────────────────────────── */
  dom.flowSteps.forEach((step) => {
    step.addEventListener('click', () => {
      stopTour(false);
      setNavActive('flow');
      applyView('flow');
      selectStation(Number(step.dataset.index), { beep: true });
    });
  });

  dom.orbitBtn.addEventListener('click', () => {
    orbitEnabled = !orbitEnabled;
    dom.orbitBtn.classList.toggle('active', orbitEnabled);
    showToast(orbitEnabled ? '自动环绕已开启' : '自动环绕已暂停');
  });

  dom.labelsBtn.addEventListener('click', () => {
    labelsVisible = !labelsVisible;
    labelGroup.visible = labelsVisible;
    dom.labelsBtn.classList.toggle('active', labelsVisible);
    showToast(labelsVisible ? '工位标注已显示' : '工位标注已隐藏');
  });

  function toggleRouteOverlay(force) {
    routeVisible = typeof force === 'boolean' ? force : !routeVisible;
    if (ROUTE_OVERLAY) ROUTE_OVERLAY.group.visible = routeVisible;
    if (dom.routeBtn) dom.routeBtn.classList.toggle('active', routeVisible);
    showToast(routeVisible ? '工艺路线导光带已显示' : '工艺路线导光带已隐藏');
    return routeVisible;
  }

  function togglePipeLayer(force) {
    pipesVisible = typeof force === 'boolean' ? force : !pipesVisible;
    if (PIPE_SYSTEM) {
      PIPE_SYSTEM.group.visible = pipesVisible;
      if (!pipesVisible) PIPE_SYSTEM.setHighlight(null);
    }
    if (dom.pipesBtn) dom.pipesBtn.classList.toggle('active', pipesVisible);
    showToast(pipesVisible ? '端到端管线已显示' : '端到端管线已隐藏');
    return pipesVisible;
  }

  if (dom.routeBtn) dom.routeBtn.addEventListener('click', () => toggleRouteOverlay());
  if (dom.pipesBtn) dom.pipesBtn.addEventListener('click', () => togglePipeLayer());

  $('#resetBtn').addEventListener('click', () => {
    stopTour(false);
    overviewCamera();
    setNavActive('overview');
    applyView('overview');
    document.body.classList.add('view-open');
    showToast('已复位至全厂视野');
  });

  $('#immersiveBtn').addEventListener('click', () => {
    const active = document.body.classList.toggle('immersive');
    $('#immersiveBtn').classList.toggle('active', active);
    $('#immersiveBtn').querySelector('span').textContent = active ? '退出' : '宽屏';
    if (active) {
      stopTour(false);
      goal.target.set(0, 1.8, 0);
      goal.radius = responsiveRadius(33.5);
      goal.azimuth = 0.62;
      goal.polar = 1.06;
      cameraHold = 5;
      showToast('宽屏视图已开启 · 拖动旋转查看完整车间');
    } else {
      overviewCamera();
      showToast('已恢复仪表盘视图');
    }
  });

  dom.tourBtn.addEventListener('click', toggleTour);
  dom.tourCta.addEventListener('click', toggleTour);

  dom.soundBtn.addEventListener('click', () => {
    soundOn = !soundOn;
    dom.soundBtn.style.opacity = soundOn ? '1' : '.38';
    showToast(soundOn ? '交互提示音已开启' : '交互提示音已静音');
    if (soundOn) playClick(720);
  });

  $('#fullscreenBtn').addEventListener('click', () => {
    const root = document.documentElement;
    if (!document.fullscreenElement) {
      if (root.requestFullscreen) root.requestFullscreen().catch(() => showToast('当前环境不支持全屏'));
    } else if (document.exitFullscreen) {
      document.exitFullscreen();
    }
  });

  $('#allEquipment').addEventListener('click', () => {
    stopTour(false);
    setNavActive('equipment');
    applyView('equipment');
    selectStation(2, { beep: true });
    showToast('设备总览已聚焦 · 滚齿机 CNC-03 / 磨齿机 GR-02');
  });

  $('.alert-card button').addEventListener('click', () => {
    stopTour(false);
    setNavActive('energy');
    applyView('energy');
    selectStation(3, { beep: true });
    showToast('热处理炉温偏差已自动补偿 · 当前偏差 +0.3°C');
  });

  $('.plant-switch .chev').addEventListener('click', () => {
    showToast('当前已接入 1 个孪生体 · A-01 精密齿轮制造基地');
  });

  /* ── Pointer controls ───────────────────────── */
  function updateHover(e) {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(clickTargets, false);
    const hit = hits.find((h) => h.object.userData.stationIndex !== undefined);
    if (hit) {
      const idx = hit.object.userData.stationIndex;
      if (idx !== hoveredIndex) hoveredIndex = idx;
      const s = stations[idx];
      dom.tooltipCode.textContent = s.code;
      dom.tooltipName.textContent = s.name;
      dom.tooltipState.innerHTML = '<i></i>' + s.status + ' · 点击查看';
      const left = clamp(e.clientX, 90, window.innerWidth - 90);
      const top = clamp(e.clientY, 125, window.innerHeight - 20);
      dom.tooltip.style.left = left + 'px';
      dom.tooltip.style.top = top + 'px';
      dom.tooltip.classList.add('show');
      canvas.style.cursor = 'pointer';
    } else {
      hoveredIndex = -1;
      dom.tooltip.classList.remove('show');
      canvas.style.cursor = dragging ? 'grabbing' : 'grab';
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.button !== 2) return;
    dragging = true;
    dragMode = e.button === 2 ? 'pan' : 'rotate';
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    dragDistance = 0;
    cameraHold = 10;
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = dragMode === 'pan' ? 'move' : 'grabbing';
    dom.tooltip.classList.remove('show');
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) { updateHover(e); return; }
    const dx = e.clientX - lastPointerX;
    const dy = e.clientY - lastPointerY;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    dragDistance += Math.abs(dx) + Math.abs(dy);

    if (dragMode === 'rotate') {
      goal.azimuth -= dx * 0.006;
      goal.polar = clamp(goal.polar - dy * 0.0048, 0.42, 1.39);
      view.azimuth = goal.azimuth;
      view.polar = goal.polar;
    } else {
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0).normalize();
      const up = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1).normalize();
      goal.target.addScaledVector(right, -dx * goal.radius * 0.00115);
      goal.target.addScaledVector(up, dy * goal.radius * 0.00115);
      goal.target.x = clamp(goal.target.x, -24, 24);
      goal.target.y = clamp(goal.target.y, 0.2, 7.5);
      goal.target.z = clamp(goal.target.z, -12, 14);
      view.target.copy(goal.target);
    }
  });

  function endDrag(e) {
    if (!dragging) return;
    dragging = false;
    canvas.style.cursor = hoveredIndex >= 0 ? 'pointer' : 'grab';
    if (dragDistance < 7 && dragMode === 'rotate') {
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickTargets, false);
      const hit = hits.find((h) => h.object.userData.stationIndex !== undefined);
      if (hit) {
        stopTour(false);
        selectStation(hit.object.userData.stationIndex, { beep: true });
        setNavActive('flow');
        applyView('flow');
      }
    }
  }

  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', () => { dragging = false; });
  canvas.addEventListener('pointerleave', () => {
    if (!dragging) {
      hoveredIndex = -1;
      dom.tooltip.classList.remove('show');
    }
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    cameraHold = 10;
    goal.radius = clamp(goal.radius * Math.exp(e.deltaY * 0.00085), 7.5, 55);
  }, { passive: false });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (document.body.classList.contains('view-open') && window.innerWidth <= 860) {
        document.body.classList.remove('view-open');
        return;
      }
      if (window.FastenerDesigner && window.FastenerDesigner.handleEscape && window.FastenerDesigner.handleEscape()) return;
      if (dz.open && dz.focus) { setDzFocus(false); return; }
      if (dz.open && dz.mode === 'drawing') { setDzMode('model'); return; }
      if (dz.open) { closeDesigner(); return; }
      if (document.body.classList.contains('immersive')) $('#immersiveBtn').click();
    }
  });
  /* ── Parametric gearbox designer ─────────────── */
  const DZ_UNIT = 0.016;
  const DZ_EFF = 0.97;
  const DZ_DEFAULTS = { module: 2, z1: 24, z2: 48, width: 20, alpha: 20, power: 7.5, speed: 1450, material: '20CrMnTi', precision: 7 };
  const DZ_SHEET_IDS = ['assembly', 'gear1', 'gear2', 'schedule'];
  const DZ_MATERIALS = {
    '20CrMnTi': { strength: 520, label: '20CrMnTi', hardness: '58–62 HRC', heat: '渗碳淬火', sigmaH: 1500, std: 'GB/T 3077', grade: '合金结构钢' },
    '42CrMo': { strength: 470, label: '42CrMo', hardness: '280–310 HBW', heat: '调质', sigmaH: 1100, std: 'GB/T 3077', grade: '合金结构钢' },
    '40Cr': { strength: 400, label: '40Cr', hardness: '241–286 HBW', heat: '调质', sigmaH: 950, std: 'GB/T 3077', grade: '合金结构钢' }
  };
  // GB/T 1357-2008 渐开线圆柱齿轮模数 第一系列
  const DZ_MODULES = [1, 1.25, 1.5, 2, 2.5, 3, 4];
  const DZ_PRESETS = {
    economy: { module: 2, z1: 24, z2: 48, width: 18, alpha: 20, power: 5.5 },
    torque: { module: 3, z1: 22, z2: 44, width: 32, alpha: 20, power: 11 },
    ratio: { module: 2, z1: 18, z2: 90, width: 20, alpha: 20, power: 4 },
    compact: { module: 1.5, z1: 20, z2: 40, width: 14, alpha: 20, power: 3 }
  };
  function dzNearestModule(v) {
    let best = DZ_MODULES[0];
    for (let i = 0; i < DZ_MODULES.length; i++) {
      if (Math.abs(DZ_MODULES[i] - v) < Math.abs(best - v)) best = DZ_MODULES[i];
    }
    return best;
  }
  const DZ_STD_D = [6, 8, 10, 12, 14, 16, 18, 20, 22, 25, 28, 30, 32, 35, 38, 40, 42, 45, 48, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100];
  const DZ_KEYS = [
    [8, 2, 2, 1.2], [10, 3, 3, 1.8], [12, 4, 4, 2.5], [17, 5, 5, 3.0], [22, 6, 6, 3.5],
    [30, 8, 7, 4.0], [38, 10, 8, 5.0], [44, 12, 8, 5.0], [50, 14, 9, 5.5],
    [58, 16, 10, 6.0], [65, 18, 11, 7.0], [75, 20, 12, 7.5], [85, 22, 14, 9.0],
    [95, 25, 14, 9.0], [110, 28, 16, 10.0]
  ];
  const DZ_BEARINGS = {
    10: [30, 9], 12: [32, 9], 15: [35, 10], 17: [40, 11], 20: [47, 14], 25: [52, 15], 30: [62, 16],
    35: [72, 17], 40: [80, 18], 45: [85, 19], 50: [90, 20], 55: [100, 21], 60: [110, 22], 65: [120, 23],
    70: [125, 24], 75: [130, 25], 80: [140, 26], 85: [150, 28], 90: [160, 30], 95: [170, 32], 100: [180, 34]
  };
  const DZ_LIMITS = {
    module: [1, 4], z1: [12, 40], z2: [24, 90], width: [10, 40], alpha: [20, 20],
    power: [0.5, 30], speed: [200, 3000]
  };

  function normalizeDzParams(raw) {
    const src = raw || {};
    const pick = (k, d) => (src[k] !== undefined && src[k] !== '' && Number.isFinite(Number(src[k])) ? Number(src[k]) : d);
    const p = {
      // GB/T 1357-2008 第一系列标准模数；非标准输入就近归一
      module: dzNearestModule(clamp(pick('module', DZ_DEFAULTS.module), DZ_LIMITS.module[0], DZ_LIMITS.module[1])),
      z1: Math.round(clamp(pick('z1', DZ_DEFAULTS.z1), DZ_LIMITS.z1[0], DZ_LIMITS.z1[1])),
      z2: Math.round(clamp(pick('z2', DZ_DEFAULTS.z2), DZ_LIMITS.z2[0], DZ_LIMITS.z2[1])),
      width: Math.round(clamp(pick('width', DZ_DEFAULTS.width), DZ_LIMITS.width[0], DZ_LIMITS.width[1])),
      // GB/T 1356-2001 标准基本齿廓：α = 20°（国标固定值）
      alpha: 20,
      power: Math.round(clamp(pick('power', DZ_DEFAULTS.power), DZ_LIMITS.power[0], DZ_LIMITS.power[1]) * 10) / 10,
      speed: Math.round(clamp(pick('speed', DZ_DEFAULTS.speed), DZ_LIMITS.speed[0], DZ_LIMITS.speed[1])),
      material: DZ_MATERIALS[src.material] ? src.material : DZ_DEFAULTS.material,
      precision: [6, 7, 8].indexOf(Number(src.precision)) >= 0 ? Number(src.precision) : DZ_DEFAULTS.precision
    };
    return p;
  }

  const dzStdUp = (v) => DZ_STD_D.find((x) => x >= v - 1e-9) || DZ_STD_D[DZ_STD_D.length - 1];
  const dzStdDown = (v) => {
    let r = DZ_STD_D[0];
    for (let i = 0; i < DZ_STD_D.length; i++) if (DZ_STD_D[i] <= v + 1e-9) r = DZ_STD_D[i];
    return r;
  };
  const dzKeySpec = (bore) => {
    const row = DZ_KEYS.find((r) => bore <= r[0]) || DZ_KEYS[DZ_KEYS.length - 1];
    return { b: row[1], h: row[2], t1: row[3] };
  };
  const dzBearing = (bore) => {
    let n = bore <= 12 ? 1 : bore <= 15 ? 2 : bore <= 17 ? 3 : bore <= 20 ? 4 : Math.round(bore / 5);
    const spec = DZ_BEARINGS[bore] || [Math.ceil(bore * 2.4 / 5) * 5, Math.max(9, Math.round(bore * 0.7))];
    return { code: '62' + ('0' + n).slice(-2), od: spec[0], w: spec[1] };
  };
  const dzHubDia = (bore, df) => {
    let d = Math.floor(Math.min(1.6 * bore, 0.85 * df) / 2) * 2;
    if (d < bore + 2) d = bore + 2;
    return d;
  };

  function computeDzMetrics(p) {
    const alphaDeg = p.alpha;
    const alphaRad = alphaDeg * Math.PI / 180;
    const m0 = p.module;
    const d1 = m0 * p.z1, d2 = m0 * p.z2;
    const a = (d1 + d2) / 2;
    const da1 = d1 + 2 * m0, da2 = d2 + 2 * m0;
    const df1 = d1 - 2.5 * m0, df2 = d2 - 2.5 * m0;
    const db1 = d1 * Math.cos(alphaRad), db2 = d2 * Math.cos(alphaRad);
    const rb1 = db1 / 2, rb2 = db2 / 2, ra1 = da1 / 2, ra2 = da2 / 2;
    const contact = (
      Math.sqrt(ra1 * ra1 - rb1 * rb1) + Math.sqrt(ra2 * ra2 - rb2 * rb2) - a * Math.sin(alphaRad)
    ) / (Math.PI * m0 * Math.cos(alphaRad));
    const ratio = p.z2 / p.z1;
    const info = DZ_MATERIALS[p.material] || DZ_MATERIALS['20CrMnTi'];
    const precisionFactor = p.precision === 6 ? 1 : (p.precision === 7 ? 0.95 : 0.88);

    /* power & kinematics */
    const P = p.power, n1 = p.speed, n2 = n1 / ratio;
    const T1 = 9550 * P / n1;
    const T2 = T1 * ratio * DZ_EFF;
    const Ft = 2000 * T1 / d1;
    const Fr = Ft * Math.tan(alphaRad);
    const velocity = Math.PI * d1 * n1 / 60000;
    const faceRatio = p.width / d1;
    // GB/T 10095.1 侧隙参考值（按精度等级与中心距 a 估算，单位 mm）
    const backlash = ({ 6: 0.04, 7: 0.07, 8: 0.11 }[p.precision] || 0.07) * (0.85 + 0.15 * a / 100);

    /* GB/T 10095.1-2008 圆柱齿轮精度制偏差允许值（μm → mm，按 5 级基准 × √2^(Q-5)） */
    const gradeStep = Math.pow(Math.SQRT2, p.precision - 5);
    const qcFor = (dRef) => {
      const sq = Math.sqrt(dRef);
      const Fp = (0.3 * m0 + 1.25 * sq + 7) * gradeStep / 1000;
      const fpt = (0.3 * (m0 + 0.4 * sq) + 4) * gradeStep / 1000;
      const Fa = (3.2 * Math.sqrt(m0) + 0.22 * sq + 0.7) * gradeStep / 1000;
      const Fr = 0.8 * Fp;
      return { Fp, fpt, Fa, Fr };
    };

    /* gears, bores, keys, bearings, measurement data */
    const inv = Math.tan(alphaRad) - alphaRad;
    const hubLen = p.width + 4;
    const keyL = Math.max(6, p.width - 4);
    const shaftEst = (rpm) => 110 * Math.cbrt(P / Math.max(rpm, 1));
    const mkGear = (z, d, da, df, db, rpm, T, cap) => {
      const est = shaftEst(rpm);
      const estNom = dzStdUp(est);
      const bore = Math.min(estNom, dzStdDown(cap));
      const kd = dzKeySpec(bore);
      const brg = dzBearing(bore);
      const k = Math.max(2, Math.round(z * alphaDeg / 180 + 0.5));
      const W = m0 * Math.cos(alphaRad) * (Math.PI * (k - 0.5) + z * inv);
      const chordS = m0 * z * Math.sin(Math.PI / (2 * z));
      const chordH = m0 + (m0 * z / 2) * (1 - Math.cos(Math.PI / (2 * z)));
      const hubD = dzHubDia(bore, df);
      // 质量估算（kg）：轮缘/腹板等效实体 + 轮毂凸台，密度 7.85 g/cm³
      const vol = Math.PI / 4 * (da * da * 0.42 + hubD * hubD * 0.58 - bore * bore) * p.width
        + Math.PI / 4 * (hubD * hubD - bore * bore) * Math.max(0, hubLen - p.width) * 0.9;
      const weight = vol * 7.85e-6;
      return {
        z, d, da, df, db, rpm, T, shaftEst: est, shaftD: estNom, bore,
        hubD, hubLen, key: { b: kd.b, h: kd.h, t1: kd.t1, L: keyL },
        bearing: brg.code, bearingOD: brg.od, bearingW: brg.w,
        k, W, chordS, chordH, qc: qcFor(d), weight
      };
    };
    const gear1 = mkGear(p.z1, d1, da1, df1, db1, n1, T1, 0.55 * df1);
    const gear2 = mkGear(p.z2, d2, da2, df2, db2, n2, T2, 0.55 * df2);

    /* housing (split-type cast iron gearbox) */
    const wall = Math.round(6 + 1.2 * m0);
    const clearance = Math.max(4, Math.round(1.5 * m0 + 3));
    const footH = Math.max(10, Math.round(2.5 * m0 + 4));
    const footExt = Math.max(18, Math.round((4.5 * m0 + 8) / 2) * 2);
    const cavityW = a + (da1 + da2) / 2 + 2 * clearance;
    const cavityH = Math.max(da1, da2) + 2 * clearance;
    const bodyW = cavityW + 2 * wall;
    const bodyH = cavityH + 2 * wall;
    const baseW = bodyW + 2 * footExt;
    const totalH = bodyH + footH;
    const centerH = footH + bodyH / 2;
    const mountHoleD = Math.max(10, Math.round((2.5 * m0 + 6) / 2) * 2);
    const mountX = bodyW / 2 + footExt / 2;
    const boltD = Math.max(6, Math.round(m0 * 3));
    const housing = { wall, clearance, footH, footExt, cavityW, cavityH, bodyW, bodyH, baseW, totalH, centerH, mountHoleD, mountX, boltD };

    /* design checks */
    const hubWall1 = (gear1.hubD - gear1.bore) / 2;
    const hubWall2 = (gear2.hubD - gear2.bore) / 2;
    const hubOk = hubWall1 >= 0.28 * gear1.bore - 1e-9 && hubWall2 >= 0.28 * gear2.bore - 1e-9;
    const checks = [
      { key: 'undercut', label: '根切校核', value: 'z1 = ' + p.z1, desc: '≥ 17 不根切', pass: p.z1 >= 17, ok: '通过', fail: '根切风险' },
      { key: 'contact', label: '重合度校核', value: 'εα = ' + contact.toFixed(2), desc: '≥ 1.20 传动平稳', pass: contact >= 1.2, ok: '通过', fail: '偏低' },
      { key: 'ratio', label: '传动比校核', value: 'i = ' + ratio.toFixed(2), desc: '≤ 6.30 单级合理', pass: ratio <= 6.3, ok: '合理', fail: '偏大' },
      { key: 'face', label: '齿宽系数', value: 'b/d1 = ' + faceRatio.toFixed(2), desc: '0.16 – 1.10', pass: faceRatio >= 0.16 && faceRatio <= 1.1, ok: '适中', fail: '超限' },
      { key: 'hub', label: '轮毂壁厚', value: 'δ = ' + hubWall1.toFixed(1) + ' / ' + hubWall2.toFixed(1), desc: '≥ 0.28 d0', pass: hubOk, ok: '足够', fail: '偏薄' }
    ];
    const materialInfo = {
      label: info.label, hardness: info.hardness, heat: info.heat, sigmaH: info.sigmaH, strength: info.strength,
      std: info.std || 'GB/T 3077', grade: info.grade || '合金结构钢'
    };
    const qc = qcFor((d1 + d2) / 2);
    const weight = gear1.weight + gear2.weight;

    return {
      m: m0, alphaDeg, alphaRad, inv, d1, d2, a, da1, da2, df1, df2, db1, db2,
      contact, ratio, P, n1, n2, T1, T2, torque: T2, Ft, Fr, velocity, faceRatio, backlash, precisionFactor,
      material: info.label, materialInfo, housing, gear1, gear2, checks, qc, weight,
      standards: {
        toothProfile: 'GB/T 1356', modules: 'GB/T 1357', accuracy: 'GB/T 10095.1', rating: 'GB/T 3480',
        material: 'GB/T 3077', housing: 'GB/T 9439', bearing: 'GB/T 276', keys: 'GB/T 1095 / 1096'
      }
    };
  }

  function renderDzReadouts(p, m) {
    dzEl.vModule.innerHTML = p.module.toFixed(2) + ' <small>mm</small>';
    dzEl.vZ1.innerHTML = p.z1 + ' <small>T</small>';
    dzEl.vZ2.innerHTML = p.z2 + ' <small>T</small>';
    dzEl.vWidth.innerHTML = p.width + ' <small>mm</small>';
    dzEl.vAlpha.innerHTML = p.alpha.toFixed(1) + ' <small>°</small>';
    [dzEl.pModule, dzEl.pZ1, dzEl.pZ2, dzEl.pWidth, dzEl.pAlpha].forEach(setDzRangeFill);

    dzEl.dmRatio.textContent = m.ratio.toFixed(2);
    dzEl.dmCenter.textContent = m.a.toFixed(1);
    dzEl.dmD1.textContent = m.d1.toFixed(1);
    dzEl.dmD2.textContent = m.d2.toFixed(1);
    dzEl.dmDa.textContent = Math.round(m.da1) + ' / ' + Math.round(m.da2);
    dzEl.dmContact.textContent = m.contact.toFixed(2);
    dzEl.dmTorque.textContent = Math.round(m.T2);
    dzEl.dmVelocity.textContent = m.velocity.toFixed(2);
    dzEl.stageTeeth.textContent = p.z1 + 'T / ' + p.z2 + 'T';
    dzEl.stageRatio.textContent = 'i = ' + m.ratio.toFixed(2);
    dzEl.tagDriver.textContent = 'z1 ' + p.z1 + ' · d1 ' + m.d1.toFixed(1);
    dzEl.tagDriven.textContent = 'z2 ' + p.z2 + ' · d2 ' + m.d2.toFixed(1);
    dzEl.dmSummary.textContent = 'm' + p.module + ' · ' + p.z1 + '/' + p.z2 +
      ' · α' + p.alpha.toFixed(1) + '° · b' + p.width + ' · P' + p.power + 'kW';
    if (dzEl.dmPower) {
      dzEl.dmPower.textContent = 'P ' + p.power.toFixed(1) + ' kW · n1 ' + Math.round(m.n1) + ' → n2 ' + m.n2.toFixed(1) +
        ' r/min · Ft ' + Math.round(m.Ft) + ' N · Fr ' + Math.round(m.Fr) + ' N';
    }

    const checks = m.checks;
    dzEl.check.innerHTML = checks.map((c) => (
      '<div class="check-item"><span>' + c.label + '</span><b class="' + (c.pass ? 'ok' : 'warn') + '">' +
      (c.pass ? c.ok : c.fail) + '</b></div>'
    )).join('');
    const issues = checks.filter((c) => !c.pass).length;
    dzEl.status.innerHTML = '<i class="' + (issues ? 'warn' : '') + '"></i><span>' +
      (issues ? issues + ' 项参数需关注 · 建议调整设计输入' : '几何求解完成 · 齿轮副可制造') + '</span>';
    if (dzEl.footMono) {
      dzEl.footMono.textContent = 'GBX-2407 · P ' + p.power.toFixed(1) + ' kW · n1 ' + Math.round(p.speed) + ' rpm · i ' + m.ratio.toFixed(2) + ' · ' + p.material;
    }
  }

  const dz = {
    open: false,
    renderer: null,
    scene: null,
    camera: null,
    group: null,
    gear1: null,
    gear2: null,
    time: 0,
    phase2: 0,
    dragging: false,
    lastX: 0,
    lastY: 0,
    manualZoom: false,
    fitRadius: 6,
    shell: { w: 3, h: 2.4, d: 0.8 },
    centerX: 0,
    params: Object.assign({}, DZ_DEFAULTS),
    metrics: null,
    view: { azimuth: 0.62, polar: 1.12, radius: 6 },
    mode: 'model',
    sheet: 'assembly',
    focus: false,
    zoom: 1,
    panX: 0,
    panY: 0,
    panning: false,
    panStartX: 0,
    panStartY: 0,
    panOX: 0,
    panOY: 0,
    date: ''
  };

  const dzEl = {
    root: $('#designer'),
    panel: $('#designer .designer-panel'),
    canvas: $('#designerCanvas'),
    close: $('#designerClose'),
    pPower: $('#pPower'),
    pSpeed: $('#pSpeed'),
    pModule: $('#pModule'),
    pZ1: $('#pZ1'),
    pZ2: $('#pZ2'),
    pWidth: $('#pWidth'),
    pAlpha: $('#pAlpha'),
    nModule: $('#nModule'),
    nZ1: $('#nZ1'),
    nZ2: $('#nZ2'),
    nWidth: $('#nWidth'),
    nAlpha: $('#nAlpha'),
    pMaterial: $('#pMaterial'),
    pPrecision: $('#pPrecision'),
    vModule: $('#vModule'),
    vZ1: $('#vZ1'),
    vZ2: $('#vZ2'),
    vWidth: $('#vWidth'),
    vAlpha: $('#vAlpha'),
    stageTeeth: $('#stageTeeth'),
    stageRatio: $('#stageRatio'),
    tagDriver: $('#tagDriver'),
    tagDriven: $('#tagDriven'),
    dmRatio: $('#dmRatio'),
    dmCenter: $('#dmCenter'),
    dmD1: $('#dmD1'),
    dmD2: $('#dmD2'),
    dmDa: $('#dmDa'),
    dmContact: $('#dmContact'),
    dmTorque: $('#dmTorque'),
    dmVelocity: $('#dmVelocity'),
    dmSummary: $('#dmSummary'),
    dmPower: $('#dmPower'),
    check: $('#designerCheck'),
    status: $('#designerStatus'),
    footMono: $('#designerFootMono'),
    modelPane: $('#dzModelPane'),
    drawingPane: $('#dzDrawingPane'),
    sheetTitle: $('#dzSheetTitle'),
    sheetCode: $('#dzSheetCode'),
    sheetStage: $('#dzSheetStage'),
    sheetViewport: $('#dzSheetViewport'),
    sheetMove: $('#dzSheetMove'),
    sheetHolder: $('#dzSheetHolder'),
    zoomLabel: $('#dzZoomLabel'),
    controls: $('#dzControls'),
    modeBtns: $$('[data-dz-mode]'),
    sheetBtns: $$('[data-dz-sheet]'),
    btnZoomIn: $('#dzZoomIn'),
    btnZoomOut: $('#dzZoomOut'),
    btnZoomFit: $('#dzZoomFit'),
    btnFocus: $('#dzFocus'),
    btnNewWindow: $('#dzNewWindow'),
    btnExportSvg: $('#dzExportSvg'),
    btnExportPng: $('#dzExportPng'),
    btnExportDxf: $('#dzExportDxf'),
    btnExport3d: $('#dzExport3d'),
    btnRenderPng: $('#dzRenderPng'),
    btnPrint: $('#dzPrint'),
    btnOpenDrawing: $('#dzOpenDrawing'),
    btnBackModel: $('#dzBackModel'),
    printRoot: $('#printRoot')
  };

  function currentDesign() {
    return {
      params: Object.assign({}, dz.params),
      metrics: dz.metrics || computeDzMetrics(dz.params),
      meta: { gearbox: 'GBX-2407', generator: 'NEXUS GearWorks Parametric CAD', date: dz.date || '' }
    };
  }

  function disposeDzObject(obj) {
    obj.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((mat) => {
          if (mat.map) mat.map.dispose();
          mat.dispose();
        });
      }
    });
  }

  function dzGearGeometry(rp, ra, rf, teeth, alphaDeg, thickness, holeRadius) {
    const shape = new THREE.Shape();
    const pitch = Math.PI * 2 / teeth;
    const tipHalf = clamp(0.16 - (alphaDeg - 20) * 0.0025, 0.09, 0.21);
    const rootHalf = clamp(0.34 + (alphaDeg - 20) * 0.0015, 0.30, 0.40);
    const pitchHalf = 0.25;
    const pts = [];
    for (let i = 0; i < teeth; i++) {
      const a = i * pitch;
      pts.push([a - pitch * 0.5, rf]);
      pts.push([a - pitch * rootHalf, rf]);
      pts.push([a - pitch * pitchHalf, rp]);
      pts.push([a - pitch * tipHalf, ra]);
      pts.push([a + pitch * tipHalf, ra]);
      pts.push([a + pitch * pitchHalf, rp]);
      pts.push([a + pitch * rootHalf, rf]);
    }
    pts.forEach(([angle, radius], i) => {
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
    });
    shape.closePath();

    const hole = new THREE.Path();
    hole.absarc(0, 0, holeRadius, 0, Math.PI * 2, true);
    shape.holes.push(hole);

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: thickness,
      bevelEnabled: true,
      bevelSegments: 1,
      bevelSize: Math.min(0.012, thickness * 0.12),
      bevelThickness: Math.min(0.012, thickness * 0.12),
      curveSegments: 2,
      steps: 1
    });
    geo.center();
    return geo;
  }

  function createDzGear(module, teeth, width, alpha, material, layer) {
    const rp = module * teeth * 0.5 * DZ_UNIT;
    const ra = rp + module * DZ_UNIT;
    const rf = Math.max(rp * 0.32, rp - 1.25 * module * DZ_UNIT);
    const thickness = width * DZ_UNIT;
    const hole = Math.max(rp * 0.20, 0.018);
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(dzGearGeometry(rp, ra, rf, teeth, alpha, thickness, hole), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.cadLayer = layer === 'GEAR2' ? 'GEAR2' : 'GEAR1';
    mesh.userData.cadColor = layer === 'GEAR2' ? 0xa9c2c9 : 0xd5e8ed;
    group.add(mesh);
    addEdges(mesh, 0xc5e6ec, 0.17, 30);

    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(hole * 1.9, hole * 1.9, thickness * 1.32, 20),
      new THREE.MeshStandardMaterial({ color: 0x50656d, metalness: 0.9, roughness: 0.3 })
    );
    hub.rotation.x = Math.PI / 2;
    hub.userData.cadLayer = mesh.userData.cadLayer;
    hub.userData.cadColor = 0x7e979f;
    group.add(hub);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(hole * 1.9, Math.max(thickness * 0.04, 0.006), 6, 24),
      new THREE.MeshBasicMaterial({ color: 0x45f0ff, transparent: true, opacity: 0.2 })
    );
    ring.userData.cadSkip = true;
    group.add(ring);
    return { group, mesh, rp, ra, rf, hole };
  }

  function fitDzCamera() {
    if (!dz.camera || !dz.metrics) return;
    const vFov = dz.camera.fov * Math.PI / 180;
    const halfW = dz.shell.w / 2 + 0.35;
    const halfH = dz.shell.h / 2 + 0.3;
    const distV = halfH / Math.tan(vFov / 2);
    const distH = halfW / (Math.tan(vFov / 2) * dz.camera.aspect);
    dz.fitRadius = clamp(Math.max(distV, distH) * 1.16 + dz.shell.d * 0.8, 3.2, 26);
    if (!dz.manualZoom) dz.view.radius = dz.fitRadius;
  }

  function rebuildDzScene() {
    const p = dz.params;
    const m = computeDzMetrics(p);
    dz.metrics = m;
    renderDzReadouts(p, m);
    updateDzDrawing();
    if (!dz.group) return;

    while (dz.group.children.length) {
      const child = dz.group.children.pop();
      disposeDzObject(child);
    }
    dz.gear1 = null;
    dz.gear2 = null;

    const u = DZ_UNIT;
    const r1 = p.module * p.z1 * 0.5 * u;
    const r2 = p.module * p.z2 * 0.5 * u;
    const a = r1 + r2;
    const b = p.width * u;
    const shellW = a + r1 + r2 + 0.8;
    const shellH = Math.max(r1, r2) * 2 + 0.9;
    const shellD = b + 0.62;
    const housingX = (r2 - r1) / 2;
    dz.shell = { w: shellW, h: shellH, d: shellD };
    dz.centerX = housingX;

    const matGear1 = new THREE.MeshStandardMaterial({ color: 0xc7dadd, metalness: 0.94, roughness: 0.22 });
    const matGear2 = new THREE.MeshStandardMaterial({ color: 0x9fb9c0, metalness: 0.92, roughness: 0.27 });
    const matDark = new THREE.MeshStandardMaterial({ color: 0x0b252e, metalness: 0.7, roughness: 0.44 });
    const matFrame = new THREE.MeshStandardMaterial({ color: 0x1b5361, metalness: 0.75, roughness: 0.3 });
    const matSteel = new THREE.MeshStandardMaterial({ color: 0xb8cbd1, metalness: 0.92, roughness: 0.24 });
    const matBearing = new THREE.MeshStandardMaterial({ color: 0x5a737b, metalness: 0.88, roughness: 0.34 });
    const matOrange = new THREE.MeshStandardMaterial({ color: 0xd97a2d, metalness: 0.6, roughness: 0.36 });
    const matGlass = new THREE.MeshStandardMaterial({
      color: 0x5bdcf4, metalness: 0.08, roughness: 0.08, transparent: true, opacity: 0.07,
      side: THREE.DoubleSide, depthWrite: false
    });

    const baseY = -shellH / 2 - 0.13;
    const CAD_COL = { HOUSING: 0x2a7b8f, BASE: 0x27525f, FASTENER: 0xcfdde2, SHAFT: 0xd5e4e9, BEARING: 0x7f9aa3, COLLAR: 0xe08a3e };
    const cad = (mesh, layer, color) => {
      mesh.userData.cadLayer = layer;
      mesh.userData.cadColor = color;
      return mesh;
    };

    const base = box(shellW + 0.34, 0.12, shellD + 0.3, matDark, housingX, baseY, 0, dz.group);
    cad(base, 'BASE', CAD_COL.BASE);
    addEdges(base, 0x4cb3c6, 0.26);
    const pedestal = box(shellW * 0.58, 0.18, shellD * 0.6, matFrame, housingX, baseY - 0.14, 0, dz.group);
    cad(pedestal, 'BASE', CAD_COL.BASE);
    addEdges(pedestal, 0x3d91a3, 0.22);

    const back = box(shellW, shellH, 0.08, matDark, housingX, 0, -shellD / 2, dz.group);
    cad(back, 'HOUSING', CAD_COL.HOUSING);
    addEdges(back, 0x2c7a8c, 0.24);
    const glass = box(shellW - 0.14, shellH - 0.14, 0.012, matGlass, housingX, 0, shellD / 2, dz.group);
    glass.userData.cadSkip = true;
    addEdges(glass, 0x5cdff1, 0.24);

    [-1, 1].forEach((s) => {
      const rail = box(shellW + 0.08, 0.075, shellD + 0.05, matFrame, housingX, s * shellH / 2, 0, dz.group);
      cad(rail, 'HOUSING', CAD_COL.HOUSING);
      addEdges(rail, 0x4cb3c6, 0.24);
    });
    [-1, 1].forEach((s) => {
      const post = box(0.08, shellH, shellD + 0.05, matFrame, housingX + s * shellW / 2, 0, 0, dz.group);
      cad(post, 'HOUSING', CAD_COL.HOUSING);
      addEdges(post, 0x4cb3c6, 0.22);
    });

    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sy = -1; sy <= 1; sy += 2) {
        const bolt = cyl(0.022, 0.022, 0.045, matSteel,
          housingX + sx * (shellW / 2 - 0.16), sy * (shellH / 2 - 0.16), shellD / 2 + 0.025, 10, dz.group);
        bolt.rotation.x = Math.PI / 2;
        cad(bolt, 'FASTENER', CAD_COL.FASTENER);
      }
    }

    const plate = box(Math.min(1.15, shellW * 0.42), 0.16, 0.02, matFrame, housingX, -shellH / 2 + 0.16, shellD / 2 + 0.012, dz.group);
    cad(plate, 'HOUSING', CAD_COL.HOUSING);
    addEdges(plate, 0x45f0ff, 0.42);
    const plateGlow = box(Math.min(0.7, shellW * 0.25), 0.05, 0.025, new THREE.MeshBasicMaterial({ color: 0x45f0ff, transparent: true, opacity: 0.48 }), housingX, -shellH / 2 + 0.16, shellD / 2 + 0.026, dz.group);
    plateGlow.userData.cadSkip = true;

    const g1 = createDzGear(p.module, p.z1, p.width, p.alpha, matGear1, 'GEAR1');
    g1.group.position.set(-a / 2, 0, 0);
    dz.group.add(g1.group);

    const g2 = createDzGear(p.module, p.z2, p.width, p.alpha, matGear2, 'GEAR2');
    g2.group.position.set(a / 2, 0, 0);
    g2.group.rotation.z = Math.PI - Math.PI / p.z2;
    dz.group.add(g2.group);

    dz.gear1 = g1.group;
    dz.gear2 = g2.group;
    dz.phase2 = Math.PI - Math.PI / p.z2;

    [[-a / 2, g1], [a / 2, g2]].forEach(([x, gear]) => {
      const shaft = cyl(gear.hole * 0.55, gear.hole * 0.55, shellD + 0.42, matSteel, x, 0, 0, 20, dz.group);
      shaft.rotation.x = Math.PI / 2;
      cad(shaft, 'SHAFT', CAD_COL.SHAFT);
      [-1, 1].forEach((s) => {
        const bearing = cyl(gear.hole * 1.55, gear.hole * 1.55, 0.09, matBearing,
          x, 0, s * (shellD / 2 + 0.015), 24, dz.group);
        bearing.rotation.x = Math.PI / 2;
        cad(bearing, 'BEARING', CAD_COL.BEARING);
      });
    });

    const collar = cyl(Math.max(g1.hole * 1.3, 0.028), Math.max(g1.hole * 1.3, 0.028), 0.12, matOrange, -a / 2, 0, shellD / 2 + 0.11, 20, dz.group);
    collar.rotation.x = Math.PI / 2;
    cad(collar, 'COLLAR', CAD_COL.COLLAR);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(Math.max(shellW, shellD) * 0.58, 0.007, 6, 96),
      new THREE.MeshBasicMaterial({ color: 0x45f0ff, transparent: true, opacity: 0.2 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(housingX, baseY + 0.085, 0);
    ring.userData.cadSkip = true;
    ring.userData.studioHide = true;
    dz.group.add(ring);

    const grid = new THREE.GridHelper(Math.max(shellW, shellD) * 2.6, 24, 0x1d6274, 0x0d3440);
    grid.position.set(housingX, baseY - 0.02, 0);
    grid.material.transparent = true;
    grid.material.opacity = 0.18;
    grid.userData.cadSkip = true;
    grid.userData.studioHide = true;
    dz.group.add(grid);

    fitDzCamera();
    if (dz.renderer && dz.camera) {
      positionDzCamera();
      dz.renderer.render(dz.scene, dz.camera);
    }
  }

  function dzPixelRatio() {
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    return Math.min(2, Math.max(dpr, dpr <= 1.25 ? 1.5 : dpr));
  }

  function initDzScene() {
    const renderer = new THREE.WebGLRenderer({
      canvas: dzEl.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(dzPixelRatio());
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 160);
    scene.add(new THREE.HemisphereLight(0x9bd8e4, 0x031018, 0.72));
    scene.add(new THREE.AmbientLight(0x4c7f8d, 0.58));

    const key = new THREE.DirectionalLight(0xf2fdff, 1.75);
    key.position.set(7, 9, 7);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x45f0ff, 0.7);
    rim.position.set(-8, 3, -6);
    scene.add(rim);
    const warm = new THREE.PointLight(0xffb545, 1.3, 42);
    warm.position.set(3, -5, 4);
    scene.add(warm);

    dz.renderer = renderer;
    dz.scene = scene;
    dz.camera = camera;
    dz.group = new THREE.Group();
    scene.add(dz.group);
  }

  function resizeDz() {
    if (!dz.renderer || !dz.camera) return;
    const w = dzEl.canvas.clientWidth || 600;
    const h = dzEl.canvas.clientHeight || 480;
    const ratio = dzPixelRatio();
    if (Math.abs(dz.renderer.getPixelRatio() - ratio) > 0.002) dz.renderer.setPixelRatio(ratio);
    dz.renderer.setSize(w, h, false);
    dz.camera.aspect = w / h;
    dz.camera.updateProjectionMatrix();
    fitDzCamera();
  }

  function openDesigner(opts) {
    opts = opts || {};
    const wasOpen = dz.open;
    dz.open = true;
    dz.params = opts.params ? normalizeDzParams(opts.params) : (wasOpen && dz.params ? dz.params : readDzParams());
    syncDzInputs(dz.params);
    dz.manualZoom = false;
    dz.mode = 'model';
    dz.focus = false;
    dz.zoom = 1;
    dz.panX = 0;
    dz.panY = 0;
    if (opts.sheet && DZ_SHEET_IDS.indexOf(opts.sheet) >= 0) dz.sheet = opts.sheet;
    dzEl.root.classList.add('open');
    dzEl.root.setAttribute('aria-hidden', 'false');
    document.body.classList.add('designer-open');
    stopTour(false);
    if (!dz.scene) initDzScene();
    if (opts.mode === 'drawing' || opts.mode === 'drawing-focus') {
      dz.mode = 'drawing';
      dz.focus = opts.mode === 'drawing-focus';
    }
    rebuildDzScene();
    refreshDzModeUI();
    if (dz.mode === 'drawing') {
      updateDzDrawing();
      requestAnimationFrame(() => {
        layoutDzSheet();
        if (dz.focus && dzEl.btnFocus) dzEl.btnFocus.focus({ preventScroll: true });
      });
    } else {
      requestAnimationFrame(() => {
        resizeDz();
        if (dzEl.close) dzEl.close.focus({ preventScroll: true });
      });
    }
    setTimeout(() => {
      resizeDz();
      if (dz.mode === 'drawing') layoutDzSheet();
    }, 90);
  }

  function closeDesigner() {
    if (!dz.open) return;
    dz.open = false;
    dz.dragging = false;
    dz.panning = false;
    dz.focus = false;
    dzEl.root.classList.remove('open', 'dz-focus');
    dzEl.root.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('designer-open');
    dzEl.canvas.style.cursor = 'grab';
  }

  function positionDzCamera() {
    if (!dz.camera) return;
    const sinP = Math.sin(dz.view.polar);
    const centerX = dz.centerX || 0;
    dz.camera.position.set(
      centerX + dz.view.radius * sinP * Math.sin(dz.view.azimuth),
      dz.view.radius * Math.cos(dz.view.polar),
      dz.view.radius * sinP * Math.cos(dz.view.azimuth)
    );
    dz.camera.lookAt(centerX, 0, 0);
  }

  function updateDz(dt) {
    if (!dz.open || !dz.renderer || dz.mode !== 'model') return;
    dz.time += dt;
    if (dz.gear1 && dz.gear2) {
      const speed = 0.72;
      dz.gear1.rotation.z = dz.time * speed;
      dz.gear2.rotation.z = dz.phase2 - dz.time * speed * (dz.params.z1 / dz.params.z2);
    }
    if (!dz.manualZoom) {
      dz.view.radius = lerp(dz.view.radius, dz.fitRadius, 1 - Math.exp(-dt * 4));
    }
    positionDzCamera();
    dz.renderer.render(dz.scene, dz.camera);
  }

  function readNumberInput(el, fallback) {
    if (!el) return fallback;
    if (el.value === '' || !Number.isFinite(Number(el.value))) return fallback;
    return Number(el.value);
  }

  function readDzParams(override) {
    const fallbackPower = dz.params ? dz.params.power : DZ_DEFAULTS.power;
    const fallbackSpeed = dz.params ? dz.params.speed : DZ_DEFAULTS.speed;
    const raw = {
      module: Number(dzEl.nModule.value),
      z1: Number(dzEl.pZ1.value),
      z2: Number(dzEl.pZ2.value),
      width: Number(dzEl.pWidth.value),
      alpha: 20,
      power: readNumberInput(dzEl.pPower, fallbackPower),
      speed: readNumberInput(dzEl.pSpeed, fallbackSpeed),
      material: dzEl.pMaterial.value,
      precision: Number(dzEl.pPrecision.value)
    };
    if (override && override.key) raw[override.key] = override.value;
    return normalizeDzParams(raw);
  }

  function setDzRangeFill(input) {
    if (!input) return;
    const min = Number(input.min);
    const max = Number(input.max);
    const value = Number(input.value);
    const pct = max > min ? (value - min) / (max - min) * 100 : 0;
    input.style.setProperty('--fill', pct.toFixed(1) + '%');
  }

  function syncDzInputs(p, opts) {
    opts = opts || {};
    const skip = opts.skip || null;
    const modIdx = Math.max(0, DZ_MODULES.indexOf(p.module));
    const sliders = [
      [dzEl.pModule, modIdx], [dzEl.pZ1, p.z1], [dzEl.pZ2, p.z2],
      [dzEl.pWidth, p.width], [dzEl.pAlpha, 20],
      [dzEl.pPower, p.power], [dzEl.pSpeed, p.speed]
    ];
    sliders.forEach(([el, value]) => {
      if (!el || el === skip) return;
      el.value = value;
      setDzRangeFill(el);
    });
    [
      [dzEl.nModule, p.module], [dzEl.nZ1, p.z1], [dzEl.nZ2, p.z2],
      [dzEl.nWidth, p.width], [dzEl.nAlpha, p.alpha]
    ].forEach(([el, value]) => {
      if (!el || el === skip) return;
      el.value = value;
      el.classList.remove('is-invalid');
    });
    if (dzEl.pMaterial && skip !== dzEl.pMaterial) dzEl.pMaterial.value = p.material;
    if (dzEl.pPrecision && skip !== dzEl.pPrecision) dzEl.pPrecision.value = String(p.precision);
  }

  function applyDzParams(next, opts) {
    opts = opts || {};
    dz.params = normalizeDzParams(next);
    dz.manualZoom = false;
    if (opts.syncInputs !== false) syncDzInputs(dz.params, { skip: opts.skip || null });
    rebuildDzScene();
  }

  function updateDzFromInputs(opts) {
    const o = opts || {};
    applyDzParams(readDzParams(o.override), { syncInputs: true, skip: o.skip || null });
  }

  if (dzEl.pModule) {
    // GB/T 1357 第一系列模数：滑块 0…6 对应标准模数索引
    dzEl.pModule.addEventListener('input', () => {
      const idx = clamp(Math.round(Number(dzEl.pModule.value)), 0, DZ_MODULES.length - 1);
      updateDzFromInputs({ override: { key: 'module', value: DZ_MODULES[idx] } });
    });
  }
  [dzEl.pZ1, dzEl.pZ2, dzEl.pWidth, dzEl.pAlpha].forEach((input) => {
    if (!input) return;
    input.addEventListener('input', () => updateDzFromInputs());
  });
  [
    [dzEl.nModule, 'module'], [dzEl.nZ1, 'z1'], [dzEl.nZ2, 'z2'],
    [dzEl.nWidth, 'width'], [dzEl.nAlpha, 'alpha']
  ].forEach(([input, key]) => {
    if (!input) return;
    input.addEventListener('input', () => {
      if (input.value === '' || !Number.isFinite(Number(input.value))) return;
      const v = Number(input.value);
      const min = Number(input.min), max = Number(input.max);
      input.classList.toggle('is-invalid', Number.isFinite(min) && Number.isFinite(max) && (v < min || v > max));
      updateDzFromInputs({ skip: input, override: { key, value: v } });
    });
    input.addEventListener('change', () => {
      if (input.value === '' || !Number.isFinite(Number(input.value))) {
        input.value = dz.params[key];
        input.classList.remove('is-invalid');
        syncDzInputs(dz.params);
        return;
      }
      updateDzFromInputs({ override: { key, value: Number(input.value) } });
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
    });
  });
  [dzEl.pPower, dzEl.pSpeed].forEach((input, idx) => {
    if (!input) return;
    const key = idx === 0 ? 'power' : 'speed';
    input.addEventListener('input', () => {
      if (input.value === '' || !Number.isFinite(Number(input.value))) return;
      const v = Number(input.value);
      const min = Number(input.min), max = Number(input.max);
      input.classList.toggle('is-invalid', Number.isFinite(min) && Number.isFinite(max) && (v < min || v > max));
      dz.params = readDzParams({ key, value: v });
      dz.manualZoom = false;
      rebuildDzScene();
    });
    input.addEventListener('change', () => {
      if (input.value === '' || !Number.isFinite(Number(input.value))) {
        input.value = dz.params[key];
        input.classList.remove('is-invalid');
        return;
      }
      input.classList.remove('is-invalid');
      updateDzFromInputs({ override: { key, value: Number(input.value) } });
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
    });
  });
  [dzEl.pMaterial, dzEl.pPrecision].forEach((select) => {
    if (select) select.addEventListener('change', () => updateDzFromInputs());
  });

  $$('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = DZ_PRESETS[btn.dataset.preset];
      if (!preset) return;
      applyDzParams(Object.assign({}, dz.params, preset), { syncInputs: true });
      showToast('已载入预设 · ' + btn.textContent.trim());
    });
  });

  dzEl.reset = $('#designerReset');
  dzEl.export = $('#designerExport');
  dzEl.sync = $('#designerSync');

  if (dzEl.close) dzEl.close.addEventListener('click', closeDesigner);
  $$('[data-designer-close]').forEach((el) => el.addEventListener('click', closeDesigner));

  /* view switch + drawing toolbar */
  dzEl.modeBtns.forEach((b) => b.addEventListener('click', () => setDzMode(b.dataset.dzMode)));
  if (dzEl.btnOpenDrawing) dzEl.btnOpenDrawing.addEventListener('click', () => setDzMode('drawing'));
  if (dzEl.btnBackModel) dzEl.btnBackModel.addEventListener('click', () => setDzMode('model'));
  dzEl.sheetBtns.forEach((b) => b.addEventListener('click', () => setDzSheet(b.dataset.dzSheet)));
  if (dzEl.btnZoomIn) dzEl.btnZoomIn.addEventListener('click', () => setDzZoom(dz.zoom * 1.2));
  if (dzEl.btnZoomOut) dzEl.btnZoomOut.addEventListener('click', () => setDzZoom(dz.zoom / 1.2));
  if (dzEl.btnZoomFit) dzEl.btnZoomFit.addEventListener('click', fitDzSheet);
  if (dzEl.btnFocus) dzEl.btnFocus.addEventListener('click', () => setDzFocus());
  if (dzEl.btnNewWindow) dzEl.btnNewWindow.addEventListener('click', openDzNewWindow);
  if (dzEl.btnExportSvg) dzEl.btnExportSvg.addEventListener('click', exportDzSvg);
  if (dzEl.btnExportPng) dzEl.btnExportPng.addEventListener('click', exportDzPng);
  if (dzEl.btnExportDxf) dzEl.btnExportDxf.addEventListener('click', exportDzDxf);
  if (dzEl.btnExport3d) dzEl.btnExport3d.addEventListener('click', exportDz3dDxf);
  if (dzEl.btnRenderPng) dzEl.btnRenderPng.addEventListener('click', renderDz3dPng);
  if (dzEl.btnPrint) dzEl.btnPrint.addEventListener('click', printDzSheet);

  if (dzEl.sheetViewport) {
    const vp = dzEl.sheetViewport;
    vp.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      dz.panning = true;
      dz.panStartX = e.clientX;
      dz.panStartY = e.clientY;
      dz.panOX = dz.panX;
      dz.panOY = dz.panY;
      vp.classList.add('panning');
      try { vp.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    });
    vp.addEventListener('pointermove', (e) => {
      if (!dz.panning) return;
      dz.panX = dz.panOX + (e.clientX - dz.panStartX);
      dz.panY = dz.panOY + (e.clientY - dz.panStartY);
      applyDzSheetTransform();
    });
    const endPan = () => { dz.panning = false; vp.classList.remove('panning'); };
    vp.addEventListener('pointerup', endPan);
    vp.addEventListener('pointercancel', endPan);
    vp.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (e.shiftKey) {
        dz.panX += e.deltaY * 0.7;
        applyDzSheetTransform();
      } else {
        setDzZoom(dz.zoom * Math.exp(-e.deltaY * 0.0014));
      }
    }, { passive: false });
    vp.addEventListener('dblclick', fitDzSheet);
  }

  if (dzEl.reset) {
    dzEl.reset.addEventListener('click', () => {
      dz.params = Object.assign({}, DZ_DEFAULTS);
      dz.manualZoom = false;
      dz.view.azimuth = 0.62;
      dz.view.polar = 1.12;
      syncDzInputs(dz.params);
      rebuildDzScene();
      showToast('参数已重置为默认设计 · m2 / 24:48 / 7.5 kW');
    });
  }

  if (dzEl.export) {
    dzEl.export.addEventListener('click', () => {
      const p = dz.params;
      const m = dz.metrics || computeDzMetrics(p);
      const g = (x) => ({
        teeth: x.z, pitchDiameter_mm: Number(x.d.toFixed(3)), tipDiameter_mm: Number(x.da.toFixed(3)),
        rootDiameter_mm: Number(x.df.toFixed(3)), baseDiameter_mm: Number(x.db.toFixed(3)),
        bore_mm: x.bore, hubDiameter_mm: x.hubD, hubLength_mm: x.hubLen,
        keyway: x.key, bearing: x.bearing, shaftEstimate_mm: Number(x.shaftEst.toFixed(1)),
        spanTeeth_k: x.k, baseTangentLength_mm: Number(x.W.toFixed(3)),
        chordToothThickness_mm: Number(x.chordS.toFixed(3)), chordAddendum_mm: Number(x.chordH.toFixed(3))
      });
      const data = {
        gearbox: 'GBX-2407',
        generatedAt: new Date().toISOString(),
        parameters: Object.assign({}, p),
        metrics: {
          ratio: Number(m.ratio.toFixed(4)),
          centerDistance_mm: Number(m.a.toFixed(2)),
          pitchDiameter1_mm: Number(m.d1.toFixed(2)),
          pitchDiameter2_mm: Number(m.d2.toFixed(2)),
          contactRatio: Number(m.contact.toFixed(3)),
          inputPower_kW: m.P, inputSpeed_rpm: m.n1, outputSpeed_rpm: Number(m.n2.toFixed(1)),
          inputTorque_Nm: Number(m.T1.toFixed(2)), outputTorque_Nm: Number(m.T2.toFixed(2)),
          tangentialForce_N: Number(m.Ft.toFixed(1)), radialForce_N: Number(m.Fr.toFixed(1)),
          pitchLineVelocity_mps: Number(m.velocity.toFixed(2)),
          estimatedBacklash_mm: Number(m.backlash.toFixed(3)),
          efficiency: DZ_EFF,
          estimatedGearMass_kg: Number(m.weight.toFixed(2)),
          accuracyDeviations_mm: {
            Fp: Number(m.qc.Fp.toFixed(4)), fpt: Number(m.qc.fpt.toFixed(4)),
            Fa: Number(m.qc.Fa.toFixed(4)), Fr: Number(m.qc.Fr.toFixed(4))
          }
        },
        standards: m.standards,
        material: m.materialInfo,
        gears: { pinion: g(m.gear1), gear: g(m.gear2) },
        housing: m.housing,
        checks: m.checks
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      downloadBlob(blob, 'GBX-2407-parametric.json');
      showToast('参数文件已导出 · GBX-2407-parametric.json');
    });
  }

  if (dzEl.sync) {
    dzEl.sync.addEventListener('click', () => {
      const p = dz.params;
      const m = dz.metrics || computeDzMetrics(p);
      stations[5].metrics = [
        ['传动比 i', m.ratio.toFixed(2)],
        ['中心距', m.a.toFixed(1) + ' mm'],
        ['输出扭矩', Math.round(m.T2) + ' N·m'],
        ['重合度 εα', m.contact.toFixed(2)]
      ];
      stations[5].desc = '齿轮、轴系、轴承与箱体完成总装；当前设计 i=' +
        m.ratio.toFixed(2) + '，中心距 ' + m.a.toFixed(1) + ' mm，P=' + p.power + ' kW / n1=' + p.speed + ' r/min，材料 ' + p.material + '。';
      updateGearboxLabel('GBX-2407 · i' + m.ratio.toFixed(2) + ' · P' + p.power + 'kW · ' + p.material);
      if (window.__digitalTwin) {
        window.__digitalTwin.gearboxSpec = {
          parameters: Object.assign({}, p),
          metrics: {
            ratio: m.ratio, centerDistance: m.a, contactRatio: m.contact, power: m.P,
            speedIn: m.n1, speedOut: m.n2, torqueIn: m.T1, torqueOut: m.T2
          },
          checks: m.checks
        };
      }
      closeDesigner();
      selectStation(5, { focus: true, beep: true });
      setNavActive('flow');
      showToast('设计参数已同步至 MES · OP-60 总装工位更新');
    });
  }

  dzEl.canvas.addEventListener('pointerdown', (e) => {
    if (!dz.open) return;
    dz.dragging = true;
    dz.lastX = e.clientX;
    dz.lastY = e.clientY;
    dzEl.canvas.setPointerCapture(e.pointerId);
  });
  dzEl.canvas.addEventListener('pointermove', (e) => {
    if (!dz.dragging) return;
    const dx = e.clientX - dz.lastX;
    const dy = e.clientY - dz.lastY;
    dz.lastX = e.clientX;
    dz.lastY = e.clientY;
    dz.view.azimuth -= dx * 0.008;
    dz.view.polar = clamp(dz.view.polar - dy * 0.006, 0.55, 1.45);
  });
  function endDzDrag() {
    dz.dragging = false;
  }
  dzEl.canvas.addEventListener('pointerup', endDzDrag);
  dzEl.canvas.addEventListener('pointercancel', endDzDrag);
  dzEl.canvas.addEventListener('pointerleave', () => { dz.dragging = false; });
  dzEl.canvas.addEventListener('wheel', (e) => {
    if (!dz.open) return;
    e.preventDefault();
    dz.manualZoom = true;
    dz.view.radius = clamp(dz.view.radius * Math.exp(e.deltaY * 0.001), 2.6, 32);
  }, { passive: false });

  /* ── Engineering drawing workspace ───────────── */
  function dzFileBase(sheet) {
    return window.GearDrawing ? window.GearDrawing.fileBase(sheet || dz.sheet, currentDesign()) : ('GBX-2407_' + (sheet || dz.sheet));
  }

  function refreshDzModeUI() {
    if (!dzEl.root) return;
    dzEl.root.classList.toggle('mode-drawing', dz.mode === 'drawing');
    dzEl.root.classList.toggle('dz-focus', !!dz.focus);
    dzEl.modeBtns.forEach((b) => {
      const on = b.dataset.dzMode === dz.mode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (dzEl.btnFocus) {
      dzEl.btnFocus.classList.toggle('active', dz.focus);
      const label = dzEl.btnFocus.querySelector('span');
      if (label) label.textContent = dz.focus ? '退出全屏' : '全屏查看';
    }
  }

  function applyDzSheetTransform() {
    if (dzEl.sheetMove) {
      dzEl.sheetMove.style.transform = 'translate(' + dz.panX.toFixed(1) + 'px,' + dz.panY.toFixed(1) + 'px) scale(' + dz.zoom.toFixed(4) + ')';
    }
    if (dzEl.zoomLabel) dzEl.zoomLabel.textContent = Math.round(dz.zoom * 100) + '%';
  }

  function layoutDzSheet() {
    const vp = dzEl.sheetViewport, stage = dzEl.sheetMove;
    if (!vp || !stage) return;
    const pad = dz.focus ? 0 : 22;
    const vw = vp.clientWidth - pad * 2, vh = vp.clientHeight - pad * 2;
    if (vw <= 0 || vh <= 0) return;
    const ar = 1680 / 1188;
    let w = vw, h = vw / ar;
    if (h > vh) { h = vh; w = vh * ar; }
    stage.style.width = Math.floor(w) + 'px';
    stage.style.height = Math.floor(h) + 'px';
    applyDzSheetTransform();
  }

  function fitDzSheet() {
    dz.zoom = 1;
    dz.panX = 0;
    dz.panY = 0;
    layoutDzSheet();
  }

  function setDzZoom(next) {
    dz.zoom = clamp(next, 0.4, 6);
    if (Math.abs(dz.zoom - 1) < 0.02) { dz.zoom = 1; dz.panX = 0; dz.panY = 0; }
    applyDzSheetTransform();
  }

  function updateDzDrawing() {
    if (!window.GearDrawing || !dzEl.sheetHolder) return;
    const design = currentDesign();
    let svg = '';
    try {
      svg = window.GearDrawing.buildSheet(dz.sheet, design);
    } catch (err) {
      console.error('[GearDrawing]', err);
      svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1680 1188"><rect width="1680" height="1188" fill="#f5f8f9"/>'
        + '<text x="60" y="100" font-size="30" fill="#bd7412">图纸生成失败：' + String(err && err.message || err) + '</text></svg>';
    }
    dzEl.sheetHolder.innerHTML = svg;
    const meta = window.GearDrawing.getSheetMeta(dz.sheet);
    if (dzEl.sheetTitle) dzEl.sheetTitle.textContent = meta.name;
    if (dzEl.sheetCode) dzEl.sheetCode.textContent = 'GBX-2407-' + meta.code;
    if (dzEl.sheetStage) dzEl.sheetStage.textContent = '张次 ' + meta.sheetNo + ' / ' + meta.total;
    dzEl.sheetBtns.forEach((b) => {
      const on = b.dataset.dzSheet === dz.sheet;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    dzEl.root.dataset.sheet = dz.sheet;
    if (dz.mode === 'drawing') requestAnimationFrame(layoutDzSheet);
  }

  function setDzMode(mode) {
    dz.mode = mode === 'drawing' ? 'drawing' : 'model';
    if (dz.mode !== 'drawing') dz.focus = false;
    refreshDzModeUI();
    if (dz.mode === 'drawing') {
      if (!dz.metrics) rebuildDzScene();
      updateDzDrawing();
      requestAnimationFrame(() => { layoutDzSheet(); if (dzEl.btnFocus) dzEl.btnFocus.focus({ preventScroll: true }); });
    } else {
      requestAnimationFrame(() => { resizeDz(); if (dzEl.canvas) dzEl.canvas.focus({ preventScroll: true }); });
    }
  }

  function setDzSheet(id) {
    if (DZ_SHEET_IDS.indexOf(id) < 0) return;
    dz.sheet = id;
    dz.zoom = 1;
    dz.panX = 0;
    dz.panY = 0;
    updateDzDrawing();
  }

  function setDzFocus(on) {
    dz.focus = typeof on === 'boolean' ? on : !dz.focus;
    refreshDzModeUI();
    requestAnimationFrame(() => { layoutDzSheet(); if (dz.focus && dzEl.btnFocus) dzEl.btnFocus.focus({ preventScroll: true }); });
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

  function currentSvgMarkup() {
    const svg = dzEl.sheetHolder ? dzEl.sheetHolder.querySelector('svg') : null;
    return svg ? svg.outerHTML : '';
  }

  function exportDzSvg() {
    const svg = currentSvgMarkup();
    if (!svg) return;
    const name = dzFileBase() + '.svg';
    downloadBlob(new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n' + svg], { type: 'image/svg+xml;charset=utf-8' }), name);
    showToast('SVG 图纸已导出 · ' + name);
  }

  function exportDzPng() {
    const svg = currentSvgMarkup();
    if (!svg) return;
    const name = dzFileBase() + '.png';
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const cv = document.createElement('canvas');
        cv.width = 3360;
        cv.height = 2376;
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#f5f8f9';
        ctx.fillRect(0, 0, cv.width, cv.height);
        ctx.drawImage(img, 0, 0, cv.width, cv.height);
        cv.toBlob((png) => {
          if (png) downloadBlob(png, name);
          showToast('PNG 图纸已导出 · ' + name);
        }, 'image/png');
      } catch (err) {
        showToast('PNG 导出失败 · 请改用导出 SVG');
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      showToast('PNG 导出失败 · 请改用导出 SVG');
    };
    img.src = url;
  }

  function buildDzDxf(sheet) {
    if (!window.DxfExport || !window.GearDrawing) return null;
    const svg = sheet && sheet !== dz.sheet
      ? window.GearDrawing.buildSheet(sheet, currentDesign())
      : (currentSvgMarkup() || window.GearDrawing.buildSheet(dz.sheet, currentDesign()));
    return window.DxfExport.fromSvg(svg, { withStats: true });
  }

  function exportDzDxf() {
    let out;
    try {
      if (!window.DxfExport) throw new Error('DXF 导出模块未加载');
      out = buildDzDxf();
    } catch (err) {
      console.error('[DXF]', err);
      showToast('DXF 导出失败 · ' + String(err && err.message || err), 3200);
      return;
    }
    if (!out) { showToast('DXF 导出失败 · 当前图纸为空'); return; }
    const name = dzFileBase() + '.dxf';
    downloadBlob(new Blob([out.dxf], { type: 'application/dxf;charset=utf-8' }), name);
    showToast('DXF 图纸已导出 · ' + name + ' · ' + out.stats.entities + ' 个图元 · ' + window.DxfExport.version, 3000);
  }

  /* ── 3D model export (AutoCAD 3D DXF) & studio render ── */
  function dzModelFileBase() {
    const p = dz.params;
    const mat = String(p.material || '20CrMnTi').replace(/[^A-Za-z0-9\-]/g, '');
    return 'GBX-2407_m' + p.module + '_z' + p.z1 + 'x' + p.z2 + '_' + mat;
  }

  function buildDz3dDxf() {
    if (!window.Model3D) throw new Error('三维导出模块未加载');
    if (!dz.scene) initDzScene();
    if (!dz.group || !dz.group.children.length) rebuildDzScene();
    if (!dz.group) throw new Error('三维模型尚未建立');
    return window.Model3D.buildDxf(dz.group, {
      scale: 1 / DZ_UNIT,
      defaultLayer: 'HOUSING',
      title: 'GBX-2407 齿轮箱三维模型'
    });
  }

  function exportDz3dDxf() {
    let out;
    try {
      out = buildDz3dDxf();
    } catch (err) {
      console.error('[3D DXF]', err);
      showToast('3D DXF 导出失败 · ' + String(err && err.message || err), 3200);
      return;
    }
    const name = dzModelFileBase() + '_3D.dxf';
    downloadBlob(new Blob([out.dxf], { type: 'application/dxf;charset=utf-8' }), name);
    const s = out.stats;
    showToast('3D DXF 已导出 · ' + name + ' · ' + s.faces + ' 个三角面 · ' + s.layers.length + ' 个图层 · mm', 3600);
  }

  function dzRenderMeta() {
    const p = dz.params, m = dz.metrics || computeDzMetrics(p);
    const date = new Date();
    const pad2 = (n) => (n < 10 ? '0' : '') + n;
    const matLabel = (m.materialInfo && m.materialInfo.label) || p.material;
    return {
      kicker: 'NEXUS GEARWORKS · 3D STUDIO RENDER',
      code: 'GBX-2407 · 3D',
      title: '齿轮箱三维渲染 · GBX-2407',
      lines: [
        'm' + p.module + ' · z ' + p.z1 + '/' + p.z2 + ' · α' + p.alpha + '° · b ' + p.width + ' mm · ' + matLabel + ' · 精度 ' + p.precision + ' 级',
        'a ' + m.a.toFixed(1) + ' mm · i ' + m.ratio.toFixed(2) + ' · T2 ' + m.T2.toFixed(0) + ' N·m · P ' + p.power + ' kW · n1 ' + p.speed + ' r/min'
      ],
      date: date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate()),
      footer: 'STUDIO RENDER · 2400 × 1800 PNG · 3D DXF READY'
    };
  }

  function renderDz3d(opts) {
    opts = opts || {};
    if (!window.Model3D) throw new Error('三维渲染模块未加载');
    if (!dz.scene || !dz.camera) initDzScene();
    if (!dz.group || !dz.group.children.length) rebuildDzScene();
    if (!dz.scene) throw new Error('三维场景尚未就绪');
    return window.Model3D.studioRender({
      scene: dz.scene,
      camera: dz.camera,
      root: dz.group,
      variant: 'gearbox',
      azimuth: 0.58,
      polar: 1.08,
      margin: 1.04,
      exposure: 1.05,
      meta: dzRenderMeta(),
      width: opts.width,
      height: opts.height,
      supersample: opts.supersample
    });
  }

  function renderDz3dPng() {
    let res;
    try {
      res = renderDz3d();
    } catch (err) {
      console.error('[3D render]', err);
      showToast('三维渲染失败 · ' + String(err && err.message || err), 3200);
      return;
    }
    const name = dzModelFileBase() + '_render.png';
    if (dzEl.btnRenderPng) dzEl.btnRenderPng.classList.add('working');
    window.Model3D.canvasToBlob(res.canvas, 'image/png').then((blob) => {
      downloadBlob(blob, name);
      showToast('三维渲染图已导出 · ' + name + ' · ' + res.width + ' × ' + res.height + ' PNG', 3400);
    }).catch((err) => {
      console.error('[3D render]', err);
      showToast('三维渲染图导出失败 · ' + String(err && err.message || err), 3200);
    }).then(() => {
      if (dzEl.btnRenderPng) dzEl.btnRenderPng.classList.remove('working');
      if (dz.open && dz.mode === 'model') resizeDz();
    });
  }

  function printDzSheet() {
    const svg = currentSvgMarkup();
    if (!svg) return;
    let frame = $('#dzPrintFrame');
    if (!frame) {
      frame = document.createElement('iframe');
      frame.id = 'dzPrintFrame';
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
      document.body.appendChild(frame);
    }
    const doc = frame.contentWindow.document;
    const title = 'GBX-2407 ' + dz.sheet + ' · A3';
    doc.open();
    doc.write('<!doctype html><html><head><meta charset="utf-8"><title>' + title + '</title><style>'
      + '@page{size:A3 landscape;margin:0}html,body{margin:0;padding:0;background:#fff}'
      + 'svg{display:block;width:420mm;height:297mm}</style></head><body>' + svg + '</body></html>');
    doc.close();
    showToast('打印视图已就绪 · 目标纸张 A3 横向 / 另存为 PDF');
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

  function dzQueryString(sheet) {
    const p = dz.params;
    return ['skipboot=1', 'open=drawing-focus', 'sheet=' + (sheet || dz.sheet),
      'm=' + p.module, 'z1=' + p.z1, 'z2=' + p.z2, 'width=' + p.width, 'alpha=' + p.alpha,
      'power=' + p.power, 'speed=' + p.speed, 'material=' + encodeURIComponent(p.material), 'precision=' + p.precision].join('&');
  }

  function openDzNewWindow() {
    const win = window.open(location.pathname + '?' + dzQueryString(), '_blank', 'noopener');
    if (!win) showToast('浏览器拦截了新窗口 · 请允许弹出窗口后重试');
    else showToast('已在新窗口打开图纸 · ' + dz.sheet);
  }

  function dzParamsFromQuery(q) {
    const raw = Object.assign({}, DZ_DEFAULTS);
    const map = { m: 'module', module: 'module', z1: 'z1', z2: 'z2', b: 'width', width: 'width', alpha: 'alpha', p: 'power', power: 'power', n: 'speed', rpm: 'speed', speed: 'speed', grade: 'precision', precision: 'precision' };
    Object.keys(map).forEach((key) => {
      const v = q.get(key);
      if (v !== null && v !== '' && Number.isFinite(Number(v))) raw[map[key]] = Number(v);
    });
    const mat = q.get('material');
    if (mat) raw.material = decodeURIComponent(mat);
    return normalizeDzParams(raw);
  }

  /* ── Live data ──────────────────────────────── */
  function formatNumber(n) {
    return Math.round(n).toLocaleString('en-US');
  }

  function updateClock() {
    const d = new Date();
    const pad = (v) => String(v).padStart(2, '0');
    dom.clock.textContent = pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
    const days = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    dom.date.textContent = d.getFullYear() + '.' + pad(d.getMonth() + 1) + '.' + pad(d.getDate()) + ' ' + days[d.getDay()];
  }
  updateClock();
  setInterval(updateClock, 1000);

  let outputValue = 12480;
  let wipValue = ROUTE_ANALYSIS.wip;
  let energyValue = 3.82;
  let yieldValue = 99.2;
  let oeeNumber = 86.4;
  let orderDone = 482;

  function updateLiveKPIs() {
    // Capstone 3: when the live MQTT/A* runtime is online, twin-bridge.js takes
    // over the HUD with real state instead of the offline random demo loop.
    if (window.__twinLive) {
      if (typeof window.__twinUpdateKpis === 'function') window.__twinUpdateKpis();
      return;
    }
    outputValue += Math.floor(1 + Math.random() * 3);
    wipValue = ROUTE_ANALYSIS.wip + Math.floor(Math.random() * 9) - 4;
    energyValue = 3.79 + Math.random() * 0.07;
    yieldValue = 99.05 + Math.random() * 0.25;
    oeeNumber = 86.2 + Math.random() * 0.4;

    dom.kpiOutput.innerHTML = formatNumber(outputValue) + '<small>件</small>';
    dom.kpiWip.innerHTML = wipValue + '<small>件</small>';
    dom.kpiEnergy.innerHTML = energyValue.toFixed(2) + '<small>kWh</small>';
    dom.kpiYield.innerHTML = yieldValue.toFixed(1) + '<small>%</small>';
    dom.oeeValue.textContent = oeeNumber.toFixed(1);
    dom.oeeRing.style.setProperty('--v', oeeNumber.toFixed(1));
    if (window.NexusModules) NexusModules.call('live', moduleHost);
  }
  setInterval(updateLiveKPIs, 3200);

  /* ── Tour loop ──────────────────────────────── */
  function updateTour(dt) {
    if (!tourActive) return;
    tourTimer += dt;
    if (tourTimer >= 5.1) {
      tourTimer = 0;
      tourIndex = (tourIndex + 1) % stations.length;
      selectStation(tourIndex, { focus: true });
    }
  }

  /* ── Frame pacing / adaptive quality ─────────── */
  function resetQualityWindow() {
    QUALITY.frames = 0;
    QUALITY.elapsed = 0;
    QUALITY.longFrames = 0;
    QUALITY.lastFrameTs = 0;
  }

  function trackFrameQuality(now) {
    const prev = QUALITY.lastFrameTs;
    QUALITY.lastFrameTs = now;
    if (!prev) return;
    const dtMs = now - prev;
    if (dtMs <= 0 || dtMs > 250) return;
    QUALITY.frames++;
    QUALITY.elapsed += dtMs;
    if (dtMs > 28) QUALITY.longFrames++;
    if (QUALITY.frames < 24 || QUALITY.elapsed < 1200) return;

    const avg = QUALITY.elapsed / QUALITY.frames;
    const longShare = QUALITY.longFrames / QUALITY.frames;
    if (avg > 19.5 || longShare > 0.12) {
      QUALITY.stableWindows = 0;
      if (QUALITY.ratio > QUALITY.min + 0.01 && now - QUALITY.lastAdjust > 1200) {
        const step = QUALITY.ratio > 1.5 ? 0.25 : 0.15;
        QUALITY.lastAdjust = now;
        setRenderRatio(QUALITY.ratio - step);
      }
    } else if (avg <= 18.2 && longShare <= 0.03) {
      QUALITY.stableWindows++;
      if (QUALITY.ratio < QUALITY.preferred - 0.01 && QUALITY.stableWindows >= 5 && now - QUALITY.lastAdjust > 1500) {
        QUALITY.stableWindows = 0;
        QUALITY.lastAdjust = now;
        setRenderRatio(Math.min(QUALITY.preferred, QUALITY.ratio + 0.25));
      }
    } else {
      QUALITY.stableWindows = 0;
    }
    QUALITY.frames = 0;
    QUALITY.elapsed = 0;
    QUALITY.longFrames = 0;
  }

  function trackFps(now) {
    const prev = QUALITY.fpsPrev;
    QUALITY.fpsPrev = now;
    if (!prev) return;
    const dtMs = now - prev;
    if (dtMs <= 0 || dtMs > 500) {
      QUALITY.fpsFrames = 0;
      QUALITY.fpsElapsed = 0;
      return;
    }
    QUALITY.fpsFrames++;
    QUALITY.fpsElapsed += dtMs;
    if (QUALITY.fpsElapsed < 500) return;
    QUALITY.fpsValue = Math.round(1000 / (QUALITY.fpsElapsed / QUALITY.fpsFrames));
    QUALITY.fpsFrames = 0;
    QUALITY.fpsElapsed = 0;
    if (dom.fpsStat && now - QUALITY.fpsTextAt >= 500) {
      QUALITY.fpsTextAt = now;
      const html = QUALITY.fpsValue + ' <em>FPS</em>';
      if (dom.fpsStat.innerHTML !== html) dom.fpsStat.innerHTML = html;
    }
  }

  function onDprChange() {
    watchDpr();
    refreshDpr();
  }

  function watchDpr() {
    if (!window.matchMedia) return;
    if (QUALITY.dprQuery) {
      if (QUALITY.dprQuery.removeEventListener) QUALITY.dprQuery.removeEventListener('change', onDprChange);
      else if (QUALITY.dprQuery.removeListener) QUALITY.dprQuery.removeListener(onDprChange);
    }
    QUALITY.dprQuery = window.matchMedia('(resolution: ' + (window.devicePixelRatio || 1) + 'dppx)');
    if (QUALITY.dprQuery.addEventListener) QUALITY.dprQuery.addEventListener('change', onDprChange);
    else if (QUALITY.dprQuery.addListener) QUALITY.dprQuery.addListener(onDprChange);
  }

  function refreshDpr() {
    const next = preferredPixelRatio();
    if (Math.abs(next - QUALITY.preferred) < 0.001) return;
    QUALITY.preferred = next;
    QUALITY.stableWindows = 0;
    QUALITY.lastAdjust = 0;
    QUALITY.ratio = next;
    resetQualityWindow();
    applyRenderSize(true);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    QUALITY.fpsPrev = 0;
    QUALITY.fpsFrames = 0;
    QUALITY.fpsElapsed = 0;
    resetQualityWindow();
  });

  /* ── Main loop ──────────────────────────────── */
  function resize() {
    refreshDpr();
    applyRenderSize(true);
    resetQualityWindow();
    if (dz.open) {
      if (dz.mode === 'drawing') layoutDzSheet();
      else resizeDz();
    }
  }

  function queueResize() {
    if (QUALITY.resizeQueued) return;
    QUALITY.resizeQueued = requestAnimationFrame(() => {
      QUALITY.resizeQueued = 0;
      resize();
    });
  }

  watchDpr();
  window.addEventListener('resize', queueResize);
  window.addEventListener('orientationchange', queueResize);

  function animate(now) {
    requestAnimationFrame(animate);
    now = typeof now === 'number' ? now : performance.now();
    const rawDt = Math.min(clock.getDelta(), 0.5);
    const dt = Math.min(rawDt, 0.1);
    const t = clock.elapsedTime;
    const printMode = document.body.classList.contains('print-mode');
    const booting = !printMode && dom.boot && !dom.boot.classList.contains('done');
    const modalOpen = document.body.classList.contains('designer-open');
    if (!printMode && !booting && !modalOpen) {
      updateTour(rawDt);
      updateCamera(dt, t);
      updateScene(dt, t);
      trackFrameQuality(now);
      renderer.info.reset();
      renderer.render(scene, camera);
    } else {
      resetQualityWindow();
    }
    updateDz(dt);
    if (!printMode) trackFps(now);
  }

  /* ── Boot sequence ──────────────────────────── */
  if (window.NexusModules) {
    NexusModules.mountAll(moduleHost);
    document.body.classList.toggle('single-module', NexusModules.size() <= 1);
  }
  renderViewPanels();
  applyView(window.NEXUS_SINGLE_MODULE || 'overview');
  updateStationUI(selectedIndex);
  overviewCamera(true);
  animate();

  /* ── Fastener → MES sync (called by fastener.js) ── */
  function syncFastener(payload) {
    if (!payload) return;
    const p = payload.params || {};
    const m = payload.metrics || {};
    const s = stations[5];
    const torqueTxt = (m.torque != null && isFinite(m.torque)) ? Math.round(m.torque) + ' N·m' : null;
    const pct = (m.utilization != null && isFinite(m.utilization)) ? (m.utilization * 100).toFixed(0) + '%' : '—';
    const hasSigma = m.sigma != null && isFinite(m.sigma);
    const sigmaTxt = hasSigma ? Math.round(m.sigma) + ' MPa' : (p.load + ' kN');
    s.metrics = [
      ['装配紧固件', payload.typeShort + ' M' + p.d],
      ['拧紧扭矩', torqueTxt || '—'],
      [hasSigma ? '预紧应力' : '轴向载荷', sigmaTxt],
      ['应力利用率', pct]
    ];
    s.desc = '齿轮、轴系、轴承与箱体完成总装；当前装配 ' + payload.designation + '（' + payload.standard + '），预紧力 ' +
      p.load + ' kN' + (torqueTxt ? '，拧紧扭矩 ' + torqueTxt : '') + '，应力利用率 ' + pct + '。';
    updateGearboxLabel(payload.code + ' · ' + (torqueTxt || ('M' + p.d)));
    if (window.__digitalTwin) window.__digitalTwin.fastenerSpec = payload;
    if (window.FastenerDesigner && window.FastenerDesigner.isOpen && window.FastenerDesigner.isOpen()) window.FastenerDesigner.close();
    selectStation(5, { focus: true, beep: true });
    setNavActive('flow');
    applyView('flow');
    showToast('紧固件参数已同步至 MES · OP-60 总装工位更新 · ' + payload.code, 2800);
  }

  // Lightweight debug handle (useful for presentations / automated captures)
  window.__digitalTwin = {
    syncFastener,
    showToast,
    stations,
    view,
    goal,
    selectStation,
    overviewCamera: () => overviewCamera(true),
    camera: () => camera.position.toArray(),
    quality: () => ({
      pixelRatio: renderer.getPixelRatio(),
      preferred: QUALITY.preferred,
      fps: QUALITY.fpsValue,
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures
    }),
    isTourActive: () => tourActive,
    setView: (name) => switchView(name, 'tab'),
    activeView: () => activeView,
    modules: () => (window.NexusModules ? NexusModules.ids() : []),
    moduleMode: () => (document.body.classList.contains('single-module') ? 'single' : 'merged'),
    processRoute: PROCESS_ROUTE,
    routeAnalysis: () => ROUTE_ANALYSIS,
    routePath: ROUTE_PATH,
    pipeRack: PIPE_RACK,
    pipeMedia: PIPE_MEDIA,
    pipeDrops: PIPE_DROPS,
    pipes: () => (PIPE_SYSTEM ? {
      dropCount: PIPE_SYSTEM.dropCount,
      media: Object.keys(PIPE_SYSTEM.media).map((k) => ({
        key: k,
        name: PIPE_SYSTEM.media[k].def.name,
        segments: PIPE_SYSTEM.media[k].segs.length,
        elbows: PIPE_SYSTEM.media[k].elbows.length
      })),
      flows: PIPE_SYSTEM.flows.length,
      particles: PIPE_SYSTEM.flows.reduce((a, f) => a + f.count, 0),
      visible: PIPE_SYSTEM.group.visible
    } : null),
    route: () => (ROUTE_OVERLAY ? { visible: ROUTE_OVERLAY.group.visible, pathPoints: ROUTE_PATH.length } : null),
    toggleRoute: (force) => toggleRouteOverlay(force),
    togglePipes: (force) => togglePipeLayer(force),
    openDesigner,
    closeDesigner,
    designer: dz,
    drawing: {
      sheets: DZ_SHEET_IDS,
      defaults: DZ_DEFAULTS,
      presets: DZ_PRESETS,
      materials: DZ_MATERIALS,
      compute: (params) => computeDzMetrics(normalizeDzParams(params || dz.params)),
      buildSheet: (sheetId, params) => {
        if (!window.GearDrawing) return '';
        const p = normalizeDzParams(params || dz.params);
        return window.GearDrawing.buildSheet(sheetId, { params: p, metrics: computeDzMetrics(p), meta: { date: dz.date || '' } });
      },
      setMode: setDzMode,
      setSheet: setDzSheet,
      setFocus: setDzFocus,
      fit: fitDzSheet,
      refresh: updateDzDrawing,
      exportSvg: exportDzSvg,
      exportPng: exportDzPng,
      exportDxf: exportDzDxf,
      export3dDxf: exportDz3dDxf,
      render3dPng: renderDz3dPng,
      render3d: renderDz3d,
      build3dDxf: (params) => {
        if (params) {
          if (!dz.scene) initDzScene();
          const prev = dz.params;
          dz.params = normalizeDzParams(params);
          try { rebuildDzScene(); return buildDz3dDxf(); } finally { dz.params = prev; rebuildDzScene(); }
        }
        return buildDz3dDxf();
      },
      modelFileBase: dzModelFileBase,
      buildDxf: (sheetId, params) => {
        if (!window.DxfExport || !window.GearDrawing) return null;
        const p = normalizeDzParams(params || dz.params);
        const svg = window.GearDrawing.buildSheet(sheetId || dz.sheet, { params: p, metrics: computeDzMetrics(p), meta: { date: dz.date || '' } });
        return window.DxfExport.fromSvg(svg, { withStats: true });
      },
      print: printDzSheet,
      query: dzQueryString
    }
  };

  /* ── Boot sequence & URL routes ─────────────── */
  const bootQuery = new URLSearchParams(location.search);
  const bootHasParams = ['m', 'module', 'z1', 'z2', 'b', 'width', 'alpha', 'p', 'power', 'n', 'rpm', 'speed', 'material', 'precision', 'grade']
    .some((key) => bootQuery.has(key));
  const bootParams = bootHasParams ? dzParamsFromQuery(bootQuery) : null;
  const routeOpen = bootQuery.get('open');
  const routeSheet = bootQuery.get('sheet');
  const printArg = bootQuery.get('print');

  if (printArg) {
    const sheetId = DZ_SHEET_IDS.indexOf(printArg) >= 0 ? printArg : 'assembly';
    const p = bootParams || Object.assign({}, DZ_DEFAULTS);
    const m = computeDzMetrics(p);
    dz.params = p;
    dz.metrics = m;
    dz.sheet = sheetId;
    syncDzInputs(p);
    if (dzEl.printRoot && window.GearDrawing) {
      dzEl.printRoot.innerHTML = window.GearDrawing.buildSheet(sheetId, { params: p, metrics: m, meta: { date: dz.date || '' } });
      document.body.classList.add('print-mode');
      document.title = 'GBX-2407 ' + window.GearDrawing.getSheetMeta(sheetId).name + ' · 工程图';
    }
  } else if (bootParams) {
    dz.params = bootParams;
    syncDzInputs(bootParams);
    rebuildDzScene();
  }

  const bootStatus = dom.bootStatus;
  if (bootQuery.has('skipboot') || printArg || routeOpen) {
    dom.boot.classList.add('done');
  } else {
    setTimeout(() => { bootStatus.textContent = '同步设备与工位状态'; }, 520);
    setTimeout(() => { bootStatus.textContent = '构建 1:1 实时孪生场景'; }, 1040);
    setTimeout(() => {
      dom.boot.classList.add('done');
      showToast('数字孪生体同步完成 · 全厂 8 个工位在线', 2800);
    }, 1680);
  }

  setTimeout(() => {
    if (printArg) return;
    if (routeOpen === 'fastener') {
      if (window.FastenerDesigner) window.FastenerDesigner.open({ type: bootQuery.get('type') || undefined });
    } else if (routeOpen === 'designer') {
      openDesigner({ params: bootParams || undefined });
    } else if (routeOpen === 'drawing' || routeOpen === 'drawing-focus') {
      openDesigner({
        params: bootParams || undefined,
        mode: routeOpen === 'drawing-focus' ? 'drawing-focus' : 'drawing',
        sheet: routeSheet || 'assembly'
      });
      if (bootQuery.get('zoom')) dz.zoom = clamp(Number(bootQuery.get('zoom')) || 1, 0.4, 4), applyDzSheetTransform();
    }
  }, 80);

  console.info('%c NEXUS GEARWORKS ', 'background:#45f0ff;color:#04141a;font-weight:bold', 'Digital twin workshop ready.');
})();




