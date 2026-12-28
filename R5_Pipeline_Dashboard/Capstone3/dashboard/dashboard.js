/* Capstone 3 · real-time dashboard client: REST + SSE, zero external dependencies */
(() => {
  'use strict';
  const LIVE = window.__CAPSTONE3_BACKEND__ === true; // injected by Flask index route; absent on GitHub Pages / raw / file://
  const $ = (id) => document.getElementById(id);
  const SVGNS = 'http://www.w3.org/2000/svg';
  const MACHINES = ['CNC-01', 'CNC-02', 'CNC-03', 'CNC-04', 'CMM-01', 'CONV-01'];
  const LANE_COLORS = { OP10: '#38bdf8', OP20: '#0ea5e9', OP30: '#a78bfa', OP40: '#34d399' };
  const OP_ORDER = ['OP10', 'OP20', 'OP30', 'OP40'];
  const METRIC_NAME = { temperature: '温度', vibration: '振动', humidity: '湿度' };
  const TARGET_ORDER = ['CNC-01', 'CNC-02', 'CNC-03', 'CNC-04', 'CMM-01', 'RAW-BUF', 'WAREHOUSE'];
  const METRIC_ORDER = ['temperature', 'vibration', 'humidity'];

  let factory = null;
  let state = null;
  let optSummary = null;
  let processData = { rows: [] };
  let scheduleData = { rows: [], replanned_rows: [] };
  let warehouseData = { rows: [] };
  let sensorHistory = {};
  let ganttMode = 'base';
  let replanSeen = 0;
  let lastSeq = -1;
  let lastEventKey = '';
  let inspect = null;          // { type: 'machine' | 'sensor' | 'warehouse', id, task? }
  let activeWarehouse = 0;
  let agvAnim = 0;
  const events = [];

  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmtTime = (iso) => { try { const d = new Date(iso); return d.toLocaleTimeString('zh-CN', { hour12: false }); } catch (e) { return '--:--:--'; } };
  const num = (v, digits = 2) => (v == null || v === '' || Number.isNaN(Number(v))) ? '—' : Number(v).toFixed(digits);
  const SY = (y) => (factory ? factory.layout.height_mm : 24000) - y;

  function svgEl(tag, attrs = {}, text = null) {
    const el = document.createElementNS(SVGNS, tag);
    Object.keys(attrs).forEach((k) => { if (attrs[k] != null) el.setAttribute(k, attrs[k]); });
    if (text != null) el.textContent = text;
    return el;
  }
  function svgPoly(points, cls, extra = {}) {
    const pts = points.map(([x, y]) => `${x},${SY(y)}`).join(' ');
    return svgEl('polygon', { points: pts, class: cls, ...extra });
  }
  function svgText(x, y, text, attrs = {}) {
    return svgEl('text', { x, y: SY(y), ...attrs }, text);
  }

  /* ---------- shared lookups ---------- */
  function currentScheduleRows() {
    if (ganttMode === 'replan' && (scheduleData.replanned_rows || []).length) return scheduleData.replanned_rows;
    return scheduleData.rows || [];
  }
  function currentMachineState(id) {
    if (!state) return null;
    return (state.machines || []).find((m) => m.id === id) || null;
  }
  function machineMeta(id) {
    if (!factory) return { id, name: id };
    if (id === 'CONV-01') return { id, name: '成品输送带', type: 'CONVEYOR', capabilities: ['OP40'] };
    const all = [...(factory.machines || []), ...(factory.inspection || [])];
    return all.find((m) => m.id === id) || { id, name: id };
  }
  function isOfflineMachine(st) {
    return !!(st && (st.status === 'DISABLED' || st.status === 'OFFLINE' || st.enabled === false));
  }
  function pickupOf(r) { return [Number(r.pickup_x_m) * 1000, Number(r.pickup_y_m) * 1000]; }
  function dropoffOf(r) { return [Number(r.dropoff_x_m) * 1000, Number(r.dropoff_y_m) * 1000]; }

  /* ---------- 2D factory layout from /api/factory ---------- */
  async function loadFactory() {
    const r = await fetch('/api/factory');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    factory = await r.json();
    drawLayout();
    setLayoutFoot(state);
  }

  function drawLayout() {
    const svg = $('layoutSvg');
    if (!factory || !factory.layout) return;
    const L = factory.layout, W = L.width_mm, H = L.height_mm;
    svg.setAttribute('viewBox', `-900 -900 ${W + 1800} ${H + 1800}`);
    svg.innerHTML = '';
    const defs = svgEl('defs');
    const glow = svgEl('filter', { id: 'glow', x: '-50%', y: '-50%', width: '200%', height: '200%' });
    glow.appendChild(svgEl('feGaussianBlur', { stdDeviation: '110', result: 'b' }));
    const merge = svgEl('feMerge'); merge.appendChild(svgEl('feMergeNode', { in: 'b' })); merge.appendChild(svgEl('feMergeNode', { in: 'SourceGraphic' })); glow.appendChild(merge); defs.appendChild(glow); svg.appendChild(defs);
    svg.appendChild(svgEl('rect', { x: 0, y: 0, width: W, height: H, rx: 160, class: 'factory-bg' }));
    // grid
    for (let x = 4000; x < W; x += 4000) svg.appendChild(svgEl('line', { x1: x, y1: 0, x2: x, y2: H, class: 'grid-line' }));
    for (let y = 4000; y < H; y += 4000) svg.appendChild(svgEl('line', { x1: 0, y1: SY(y), x2: W, y2: SY(y), class: 'grid-line' }));
    // building walls
    svg.appendChild(svgEl('rect', { x: 0, y: 0, width: W, height: H, rx: 160, class: 'wall' }));
    svg.appendChild(svgEl('rect', { x: 600, y: 600, width: W - 1200, height: H - 1200, rx: 80, class: 'wall-inner' }));
    // areas
    const areaCls = { raw_buffer: 'area raw', conveyor: 'area conveyor', warehouse: 'area warehouse', agv_depot: 'area agv' };
    Object.keys(factory.areas || {}).forEach((key) => {
      if (key === 'warehouse_zones') {
        (factory.areas[key] || []).forEach((z) => {
          svg.appendChild(svgPoly(z.polygon_mm, 'area zone'));
          svg.appendChild(svgText(z.center_m[0] * 1000, z.center_m[1] * 1000, z.id, { class: 'zone-label', 'text-anchor': 'middle', 'dominant-baseline': 'middle' }));
        });
      } else if (areaCls[key] && factory.areas[key].polygon_mm) {
        const a = factory.areas[key];
        svg.appendChild(svgPoly(a.polygon_mm, areaCls[key]));
        const ly = key === 'warehouse' ? a.center_m[1] * 1000 + 2100 : a.center_m[1] * 1000;
        svg.appendChild(svgText(a.center_m[0] * 1000, ly, a.id, { class: 'area-label', 'text-anchor': 'middle', 'dominant-baseline': 'middle' }));
      }
    });
    // subtle process route hint from DXF centers
    const routeIds = ['RAW-BUF', 'CNC-01', 'CNC-02', 'CNC-04', 'CNC-03', 'CMM-01', 'CONV-01'];
    const pts = routeIds.map((id) => centerOf(id)).filter(Boolean);
    if (pts.length > 1) {
      svg.appendChild(svgEl('polyline', { points: pts.map((p) => `${p[0]},${SY(p[1])}`).join(' '), class: 'route-hint' }));
    }
    // AGV overlay (interactive task segments, drawn above areas, below equipment)
    svg.appendChild(svgEl('g', { id: 'agvLayer', class: 'agv-layer' }));
    // machines
    const selMachine = inspect && inspect.type === 'machine' ? inspect.id : null;
    [...(factory.machines || []), ...(factory.inspection || [])].forEach((m) => {
      const st = currentMachineState(m.id);
      const off = isOfflineMachine(st);
      const g = svgEl('g', {
        class: (m.type === 'CMM' ? 'machine cmm' : 'machine') + (off ? ' disabled' : '') + (selMachine === m.id ? ' selected' : ''),
        id: `m-${m.id}`, 'data-mid': m.id, tabindex: '0', role: 'button',
        'aria-label': `${m.id} ${m.name}，${off ? '已禁用' : '运行中'}，点击查看设备与排程详情`,
      });
      g.appendChild(svgPoly(m.polygon_mm, 'machine-body'));
      g.appendChild(svgText(m.center_mm[0], m.center_mm[1] + 280, m.id, { class: 'machine-label', 'text-anchor': 'middle', 'dominant-baseline': 'middle' }));
      g.appendChild(svgText(m.center_mm[0], m.center_mm[1] - 500, m.type === 'CMM' ? 'CMM 质检' : 'CNC 加工', { class: 'machine-sub', 'text-anchor': 'middle', 'dominant-baseline': 'middle' }));
      g.appendChild(svgText(m.center_mm[0], m.center_mm[1] - 1120, off ? '● DISABLED' : '● RUNNING', { class: 'machine-status', id: `st-${m.id}`, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }));
      g.appendChild(svgEl('title', {}, `${m.id} · ${m.name} · ${m.capabilities ? m.capabilities.join('/') : ''} · 点击查看详情`));
      svg.appendChild(g);
    });
    // sensors on top (interactive)
    (factory.sensors || []).forEach((s) => {
      const live = state && state.sensors ? state.sensors[s.id] : null;
      const sel = inspect && inspect.type === 'sensor' && inspect.id === s.id;
      const sg = svgEl('g', {
        class: 'sensor-node' + (sel ? ' selected' : ''), 'data-sid': s.id, tabindex: '0', role: 'button',
        'aria-label': `${s.id} ${s.target_id} ${METRIC_NAME[s.metric] || s.metric} 阈值 ${s.alarm_high} ${s.unit}，点击查看传感器详情`,
      });
      sg.appendChild(svgEl('circle', { cx: s.center_mm[0], cy: SY(s.center_mm[1]), r: 300, class: 'sensor-hit' }));
      sg.appendChild(svgEl('circle', { cx: s.center_mm[0], cy: SY(s.center_mm[1]), r: 145, class: 'sensor-dot' + (live && live.exceeded ? ' exceeded' : ''), 'data-sid': s.id }));
      sg.appendChild(svgEl('title', {}, `${s.id} · ${s.target_id} · ${METRIC_NAME[s.metric] || s.metric} · 阈值 ${s.alarm_high} ${s.unit}${live ? ' · 当前 ' + live.value + ' ' + live.unit : ''}`));
      svg.appendChild(sg);
    });
    // scale bar
    svg.appendChild(svgEl('line', { x1: W - 4700, y1: SY(1500), x2: W - 1700, y2: SY(1500), class: 'scale-bar' }));
    svg.appendChild(svgText(W - 3200, 900, '3 m', { class: 'scale-label', 'text-anchor': 'middle' }));
    if ((warehouseData.rows || []).length) drawAgvOverlay();
  }

  function centerOf(id) {
    if (!factory) return null;
    const all = [...(factory.machines || []), ...(factory.inspection || [])];
    const m = all.find((x) => x.id === id);
    if (m) return m.center_mm;
    for (const k of Object.keys(factory.areas || {})) {
      if (k === 'warehouse_zones') continue;
      if (factory.areas[k].id === id) return [factory.areas[k].center_m[0] * 1000, factory.areas[k].center_m[1] * 1000];
    }
    return null;
  }

  /* ---------- AGV route overlay: one curved leg per task, numbered badges, selected-task animation ---------- */
  function stopAgvAnim() {
    if (agvAnim) cancelAnimationFrame(agvAnim);
    agvAnim = 0;
  }

  function agvCurve(p, q, idx) {
    // Fan out overlapping pickup→dropoff legs with a small perpendicular bend.
    const bend = ((idx % 5) - 2) * 320;
    const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    return [(p[0] + q[0]) / 2 + nx * bend, (p[1] + q[1]) / 2 + ny * bend];
  }
  function quadPathD(p, c, q) {
    return `M ${p[0].toFixed(1)} ${SY(p[1]).toFixed(1)} Q ${c[0].toFixed(1)} ${SY(c[1]).toFixed(1)} ${q[0].toFixed(1)} ${SY(q[1]).toFixed(1)}`;
  }
  function depotPoint() {
    const loc = factory && factory.transport && factory.transport.locations && factory.transport.locations['AGV-DEPOT'];
    return loc ? [Number(loc.x_m) * 1000, Number(loc.y_m) * 1000] : null;
  }

  function drawAgvOverlay() {
    const layer = $('agvLayer');
    if (!layer || !factory) return;
    stopAgvAnim();
    layer.innerHTML = '';
    const rows = warehouseData.rows || [];
    if (!rows.length) return;
    const segs = svgEl('g', { class: 'agv-segs' });
    const leaders = svgEl('g', { class: 'agv-leaders' });
    const badges = svgEl('g', { class: 'agv-badges' });
    const W = factory.layout ? factory.layout.width_mm : 40000;
    const H = factory.layout ? factory.layout.height_mm : 24000;
    const placed = [];
    const MIN_BADGE_GAP = 1350; // mm between badge centres (selected badge r=520)
    const at = (p, c, q, t) => {
      const k = 1 - t;
      return [k * k * p[0] + 2 * k * t * c[0] + t * t * q[0], k * k * p[1] + 2 * k * t * c[1] + t * t * q[1]];
    };
    const nudge = (p, c, q, t, off) => {
      const base = at(p, c, q, t);
      const tx = 2 * (1 - t) * (c[0] - p[0]) + 2 * t * (q[0] - c[0]);
      const ty = 2 * (1 - t) * (c[1] - p[1]) + 2 * t * (q[1] - c[1]);
      const len = Math.hypot(tx, ty) || 1;
      return [base[0] + (-ty / len) * off, base[1] + (tx / len) * off];
    };
    // Text anchors drawn by drawLayout() that badges should not cover.
    const zones = ((factory.areas && factory.areas.warehouse_zones) || []).map((z) => [z.center_m[0] * 1000, z.center_m[1] * 1000, 620, 500]);
    const labelBlocks = [
      [21500, 4300, 2500, 560],   // CONV-01
      [27000, 4200, 2100, 560],   // AGV-DEPOT
      [34000, 7350, 3600, 520],   // WAREHOUSE
      ...zones,
    ];
    const PAD = 450; // badge radius
    const blocked = (x, y) => labelBlocks.some(([cx, cy, hw, hh]) => Math.abs(x - cx) < hw + PAD && Math.abs(y - cy) < hh + PAD);
    function placeBadge(p, c, q, idx) {
      // Keep numbered markers clear of each other, equipment/zone labels:
      // search along the leg and fan sideways, preferring the midpoint.
      const tList = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82, 0.12, 0.88];
      const offsets = [0, 700, -700, 1150, -1150, 1600, -1600];
      const jitter = (idx % 3) * 0.03;
      for (const off of offsets) {
        for (const t0 of tList) {
          const t = Math.max(0.08, Math.min(0.92, t0 + (t0 === 0.5 ? 0 : (idx % 2 ? jitter : -jitter))));
          const pos = nudge(p, c, q, t, off);
          if (pos[0] < 500 || pos[0] > W - 500 || pos[1] < 500 || pos[1] > H - 500) continue;
          if (blocked(pos[0], pos[1])) continue;
          if (placed.every((b) => Math.hypot(b[0] - pos[0], b[1] - pos[1]) >= MIN_BADGE_GAP)) return pos;
        }
      }
      return at(p, c, q, 0.5);
    }
    rows.forEach((r, idx) => {
      const p = pickupOf(r), q = dropoffOf(r), c = agvCurve(p, q, idx);
      const dir = r.type === 'INBOUND' ? 'in' : 'out';
      const tip = `#${String(idx + 1).padStart(2, '0')} ${r.task_id} ${r.pickup}→${r.dropoff} · ${dir === 'in' ? '入库' : '出库'} · ${num(r.leg_total_m, 1)} m`;
      const seg = svgEl('path', { d: quadPathD(p, c, q), class: `agv-seg ${dir}${r.urgent === 'TRUE' ? ' urgent' : ''}`, 'data-idx': idx });
      seg.appendChild(svgEl('title', {}, tip));
      segs.appendChild(seg);
      const mid = at(p, c, q, 0.5);
      const pos = placeBadge(p, c, q, idx);
      placed.push(pos);
      if (Math.hypot(pos[0] - mid[0], pos[1] - mid[1]) > 120) {
        leaders.appendChild(svgEl('line', {
          x1: mid[0].toFixed(1), y1: SY(mid[1]).toFixed(1), x2: pos[0].toFixed(1), y2: SY(pos[1]).toFixed(1),
          class: `agv-leader ${dir}`, 'data-idx': idx,
        }));
      }
      const g = svgEl('g', {
        class: `agv-badge ${dir}`, 'data-idx': idx, tabindex: '0', role: 'button',
        transform: `translate(${pos[0].toFixed(1)} ${SY(pos[1]).toFixed(1)})`,
        'aria-label': `AGV 任务 ${idx + 1} ${r.task_id}，${r.pickup} 到 ${r.dropoff}，点击在布局与下方卡片中高亮`,
      });
      g.appendChild(svgEl('circle', { r: 430, class: 'agv-badge-bg' }));
      g.appendChild(svgEl('text', { class: 'agv-badge-num', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, String(idx + 1)));
      g.appendChild(svgEl('title', {}, `${tip} · 点击高亮`));
      badges.appendChild(g);
    });
    layer.appendChild(segs);
    layer.appendChild(leaders);
    layer.appendChild(badges);
    layer.appendChild(svgEl('path', { id: 'agvDeadhead', class: 'agv-deadhead', d: '' }));
    layer.appendChild(svgEl('path', { id: 'agvActive', class: 'agv-active', d: '' }));
    layer.appendChild(svgEl('circle', { id: 'agvMarker', class: 'agv-marker', r: 235, cx: 0, cy: 0, opacity: 0 }));
    updateAgvSelection();
  }

  function updateAgvSelection() {
    const rows = warehouseData.rows || [];
    if (!rows.length) return;
    const idx = Math.max(0, Math.min(activeWarehouse, rows.length - 1));
    activeWarehouse = idx;
    document.querySelectorAll('#agvLayer .agv-seg, #agvLayer .agv-badge, #agvLayer .agv-leader').forEach((el) => {
      el.classList.toggle('selected', Number(el.dataset.idx) === idx);
    });
    const row = rows[idx];
    const dir = row.type === 'INBOUND' ? 'in' : 'out';
    const p = pickupOf(row), q = dropoffOf(row), c = agvCurve(p, q, idx);
    const active = $('agvActive');
    if (active) {
      active.setAttribute('d', quadPathD(p, c, q));
      active.setAttribute('class', `agv-active ${dir}`);
    }
    // faint deadhead leg from the previous dropoff (or AGV depot) to this pickup
    const dead = $('agvDeadhead');
    const prev = idx > 0 ? dropoffOf(rows[idx - 1]) : depotPoint();
    if (dead) {
      if (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 20) {
        const dc = [(prev[0] + p[0]) / 2, (prev[1] + p[1]) / 2 + (idx % 2 ? 220 : -220)];
        dead.setAttribute('d', quadPathD(prev, dc, p));
        dead.setAttribute('class', `agv-deadhead ${dir}`);
      } else {
        dead.setAttribute('d', '');
      }
    }
    const marker = $('agvMarker');
    if (marker) {
      marker.setAttribute('class', `agv-marker ${dir}`);
      animateAgvCurve(p, c, q, marker);
    }
  }

  function animateAgvCurve(p, c, q, marker) {
    stopAgvAnim();
    const P = [p[0], SY(p[1])], C = [c[0], SY(c[1])], Q = [q[0], SY(q[1])];
    const at = (t) => {
      const k = 1 - t;
      return [k * k * P[0] + 2 * k * t * C[0] + t * t * Q[0], k * k * P[1] + 2 * k * t * C[1] + t * t * Q[1]];
    };
    const place = (t) => {
      const [x, y] = at(t);
      marker.setAttribute('cx', x.toFixed(1));
      marker.setAttribute('cy', y.toFixed(1));
      marker.setAttribute('opacity', '1');
    };
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { place(1); return; }
    const cycle = 5200, startHold = 0.12, endHold = 0.82;
    const t0 = performance.now();
    function step(now) {
      if (!marker.isConnected) { stopAgvAnim(); return; }
      const phase = ((now - t0) % cycle) / cycle;
      let prog;
      if (phase < startHold) prog = 0;
      else if (phase < endHold) prog = (phase - startHold) / (endHold - startHold);
      else prog = 1;
      place(prog);
      agvAnim = requestAnimationFrame(step);
    }
    agvAnim = requestAnimationFrame(step);
  }

  function setAgvHover(idx) {
    document.querySelectorAll('#agvLayer .agv-seg, #agvLayer .agv-badge, #agvLayer .agv-leader').forEach((el) => {
      const on = idx != null && Number(el.dataset.idx) === idx;
      el.classList.toggle('hover', on);
      if (el.classList.contains('agv-badge')) el.classList.toggle('selected', Number(el.dataset.idx) === activeWarehouse);
    });
    document.querySelectorAll('.wh-item').forEach((el) => {
      el.classList.toggle('hover', idx != null && Number(el.dataset.idx) === idx);
    });
  }

  /* ---------- state rendering ---------- */
  function handleState(s) {
    if (!s) return;
    state = s;
    const seq = s.sequence || 0;
    if (seq === lastSeq) return;
    lastSeq = seq;
    const phase = s.phase || 'WAITING';
    const online = s.online !== false;
    $('connBadge').className = 'conn ' + (online ? 'online' : 'offline');
    $('connText').textContent = online ? 'SSE 实时在线' : '连接断开';
    const pb = $('phaseBadge'); pb.textContent = phase;
    pb.className = 'phase' + (phase === 'ALARM_REPLAN' || phase === 'DEGRADED' ? ' alarm' : (phase === 'COMPLETE' ? ' complete' : ''));
    $('kpiPhase').textContent = ({ RUNNING: '运行中', COMPLETE: '已完成', ALARM_REPLAN: '告警重优化', STARTING: '启动中', WAITING: '等待中', DEGRADED: '降级' })[phase] || phase;
    const phaseSub = $('kpiPhaseSub');
    phaseSub.textContent = s.last_event || '—';
    phaseSub.title = s.last_event || '';
    const k = s.kpis || {};
    $('kpiOrders').textContent = `${k.orders != null ? k.orders : '—'} / ${k.pieces != null ? k.pieces : '—'}`;
    const hasReplan = s.replan && s.replan.last;
    if (hasReplan) {
      $('kpiMakespan').innerHTML = `${num(k.replanned_makespan_min)}<small>min</small>`;
      $('kpiMakespanSub').textContent = `A* 基线 ${num(s.optimization && s.optimization.schedule_makespan_min)} → 故障重排`;
    } else {
      $('kpiMakespan').innerHTML = `${num(k.schedule_makespan_min || (s.optimization && s.optimization.schedule_makespan_min))}<small>min</small>`;
      $('kpiMakespanSub').textContent = `贪心 EDD 基线 ${num(s.optimization && s.optimization.schedule_baseline_makespan_min)} min`;
    }
    $('kpiSensors').textContent = `${k.sensors_online != null ? k.sensors_online : 0} / ${(s.factory && s.factory.sensor_count) || 13}`;
    const sensorVals = Object.values(s.sensors || {});
    const exceeded = sensorVals.filter((x) => x.exceeded).length;
    $('kpiSensorsSub').textContent = exceeded ? `${exceeded} 个点位超限 · 13 个 DXF 点位` : '全部在阈值内 · 13 个 DXF 点位';
    $('kpiRows').textContent = k.telemetry_rows != null ? k.telemetry_rows : 0;
    const disabled = s.disabled_machines || [];
    const activeAlarms = (s.alarms || []).filter((a) => a.active).length;
    $('kpiAlarm').textContent = `${activeAlarms} / ${disabled.length}`;
    $('kpiAlarm').parentElement.className = 'kpi' + ((activeAlarms || disabled.length) ? ' warn' : ' ok');
    $('kpiAlarmSub').textContent = disabled.length ? `已禁用 ${disabled.join(', ')}` : '阈值实时判定';
    $('footSeq').textContent = `seq ${seq}` + (s.updated_at ? ` · ${fmtTime(s.updated_at)}` : '');
    applyMachines(s);
    renderSensors(s);
    renderAlarms(s);
    renderReplan(s);
    renderEvents(s);
    setLayoutFoot(s);
    if (inspect) renderInspect();
    if (hasReplan && s.replan.count !== replanSeen) {
      replanSeen = s.replan.count;
      loadSchedule(); // make the replanned gantt available
    }
  }

  function applyMachines(s) {
    const map = {};
    (s.machines || []).forEach((m) => { map[m.id] = m; });
    (factory ? [...(factory.machines || []), ...(factory.inspection || [])] : []).forEach((m) => {
      const g = document.getElementById(`m-${m.id}`);
      if (!g) return;
      const st = map[m.id] || { status: 'RUNNING' };
      const off = isOfflineMachine(st);
      g.classList.toggle('disabled', off);
      const label = document.getElementById(`st-${m.id}`);
      if (label) label.textContent = off ? '● DISABLED' : '● RUNNING';
    });
    // refresh any AGV / selection border while keeping layout nodes untouched
    document.querySelectorAll('.sensor-dot').forEach((dot) => {
      const d = (s.sensors || {})[dot.dataset.sid];
      dot.classList.toggle('exceeded', !!(d && d.exceeded));
    });
  }

  function setLayoutFoot(s) {
    if (!factory) return;
    const L = factory.layout, ss = factory.spatial_summary || {};
    const widthM = L.width_m != null ? L.width_m : (L.width_mm || 40000) / 1000;
    const heightM = L.height_m != null ? L.height_m : (L.height_mm || 24000) / 1000;
    let meta = `DXF ${factory.dxf_version || ''} · ${num(widthM, 0)}×${num(heightM, 0)} m · ${ss.cnc_count || 4} CNC + ${ss.inspection_count || 1} CMM · ${ss.sensor_count || 13} 传感器 · ${ss.warehouse_zone_count || 4} 库区 · 重叠 ${(ss.machine_overlaps || []).length}`;
    if (s) meta += ` · 状态 seq ${s.sequence} · ${fmtTime(s.updated_at)}` + (s.cad_sync && s.cad_sync.synced_at ? ` · CAD 已同步 ${fmtTime(s.cad_sync.synced_at)}` : '');
    $('layoutFoot').textContent = meta;
  }

  /* ---------- sensor tiles & sparklines ---------- */
  function sparkSvg(points, threshold, alarm, w = 120, h = 26) {
    if (!points || points.length < 2) return '<span class="spark-empty">趋势采集中</span>';
    const vals = points.map((p) => Number(p.value)).filter(Number.isFinite);
    if (vals.length < 2) return '<span class="spark-empty">趋势采集中</span>';
    const th = Number(threshold) || 0;
    const maxV = (Math.max(th * 1.08, ...vals) || 1);
    const padX = 2, padY = 3;
    const X = (i) => padX + i * (w - padX * 2) / (vals.length - 1);
    const Y = (v) => h - padY - (Math.max(0, Math.min(v, maxV)) / maxV) * (h - padY * 2);
    const ty = Y(th);
    const pts = vals.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
    return `<svg class="spark${alarm ? ' alarm' : ''}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><line class="spark-th" x1="${padX}" y1="${ty.toFixed(1)}" x2="${w - padX}" y2="${ty.toFixed(1)}"/><polyline class="spark-line" points="${pts}"/></svg>`;
  }

  function renderSensors(s) {
    const grid = $('sensorGrid');
    const sensors = (s && s.sensors) || {};
    const ids = Object.keys(sensors);
    if (!ids.length) {
      if (!grid.dataset.empty) { grid.innerHTML = '<div class="empty" style="grid-column:1/-1">等待 MQTT 遥测帧…</div>'; grid.dataset.empty = '1'; }
      $('sensorMeta').textContent = '等待数据 …';
      return;
    }
    delete grid.dataset.empty;
    const tIdx = (id) => { const i = TARGET_ORDER.indexOf(sensors[id].target_id); return i < 0 ? 99 : i; };
    const mIdx = (id) => { const i = METRIC_ORDER.indexOf(sensors[id].metric); return i < 0 ? 99 : i; };
    ids.sort((a, b) => (tIdx(a) - tIdx(b)) || (mIdx(a) - mIdx(b)) || a.localeCompare(b));
    const alarms = ids.filter((id) => sensors[id].exceeded).length;
    $('sensorMeta').textContent = `${ids.length} 在线 · ${alarms} 超限 · tick ${sensors[ids[0]].tick} · sensor_log.csv`;
    grid.innerHTML = ids.map((id) => {
      const d = sensors[id];
      const pct = Math.max(2, Math.min(100, d.value / (d.alarm_high * 1.15) * 100));
      const pts = sensorHistory[id] || [];
      const histAlarm = d.exceeded || pts.some((p) => Number(p.value) > Number(d.alarm_high));
      const selected = inspect && inspect.type === 'sensor' && inspect.id === id;
      return `<div class="sensor-tile${d.exceeded ? ' alarm' : ''}${selected ? ' selected' : ''}" data-sid="${esc(id)}" tabindex="0" role="button" aria-label="${esc(d.target_id)} ${metricLabel(d.metric)} ${num(d.value, 1)} ${esc(d.unit)}，阈值 ${d.alarm_high}${d.exceeded ? '，已超限' : ''}，点击查看详情" title="${esc(d.label || id)} · 阈值 ${d.alarm_high} ${esc(d.unit)} · 点击查看趋势与详情">
        <div class="sensor-top"><b>${esc(d.target_id)}</b><span>${esc(metricLabel(d.metric))}</span></div>
        <div class="sensor-val"><strong>${num(d.value, 1)}</strong><small>${esc(d.unit)}</small></div>
        <div class="sensor-bar"><i style="width:${pct.toFixed(1)}%"></i></div>
        <div class="sensor-spark">${sparkSvg(pts, d.alarm_high, histAlarm, 120, 26)}</div>
        <div class="sensor-sub"><span>${esc(id.replace(/^S-/, ''))}</span><span>阈 ${d.alarm_high}</span></div>
      </div>`;
    }).join('');
  }
  function metricLabel(metric) { return METRIC_NAME[metric] || metric || ''; }

  async function loadSensorHistory() {
    try {
      const r = await fetch('/api/sensors');
      if (!r.ok) return;
      const data = await r.json();
      const grouped = {};
      (data.rows || []).forEach((row) => {
        const id = row.sensor_id;
        if (!grouped[id]) grouped[id] = [];
        grouped[id].push({ tick: Number(row.tick), value: Number(row.value) });
      });
      Object.keys(grouped).forEach((id) => grouped[id].sort((a, b) => a.tick - b.tick));
      sensorHistory = grouped;
      if (state) renderSensors(state);
      if (inspect && inspect.type === 'sensor') renderInspect();
    } catch (e) { /* sparkline history is optional */ }
  }

  /* ---------- inspection bar ---------- */
  function defaultInspectHtml() {
    return '<span class="inspect-tag">交互提示</span><div class="inspect-body">点击布局中的设备 / 传感器，或点击甘特图任务条，查看实时状态与关联排程。</div>';
  }

  function applySelectionClasses() {
    const selMachine = inspect && inspect.type === 'machine' ? inspect.id : null;
    const selSensor = inspect && inspect.type === 'sensor' ? inspect.id : null;
    document.querySelectorAll('#layoutSvg .machine').forEach((g) => g.classList.toggle('selected', g.dataset.mid === selMachine));
    document.querySelectorAll('#layoutSvg .sensor-node').forEach((g) => g.classList.toggle('selected', g.dataset.sid === selSensor));
    document.querySelectorAll('.sensor-tile').forEach((el) => el.classList.toggle('selected', el.dataset.sid === selSensor));
    document.querySelectorAll('.wh-item').forEach((el) => el.classList.toggle('selected', Number(el.dataset.idx) === activeWarehouse));
  }

  function setInspect(next) {
    inspect = next;
    applySelectionClasses();
    renderInspect();
  }
  function selectMachine(id, task = null) { setInspect({ type: 'machine', id, task }); }
  function selectSensor(id) { setInspect({ type: 'sensor', id }); }
  function clearInspect() { setInspect(null); }

  function selectWarehouse(idx) {
    activeWarehouse = idx;
    inspect = { type: 'warehouse', id: idx };
    applySelectionClasses();
    updateAgvSelection();
    renderInspect();
  }

  function renderInspect() {
    const bar = $('inspectBar');
    if (!bar) return;
    if (!inspect) { bar.innerHTML = defaultInspectHtml(); return; }
    if (inspect.type === 'machine') { renderInspectMachine(bar); return; }
    if (inspect.type === 'sensor') { renderInspectSensor(bar); return; }
    if (inspect.type === 'warehouse') { renderInspectWarehouse(bar); return; }
    bar.innerHTML = defaultInspectHtml();
  }

  function renderInspectMachine(bar) {
    const id = inspect.id;
    const meta = machineMeta(id);
    const st = currentMachineState(id);
    const off = isOfflineMachine(st);
    const activeAlarm = !!(st && st.alarm_reason);
    const cls = off ? 'bad' : (activeAlarm ? 'warn' : 'ok');
    const statusLabel = off ? '已禁用' : (st ? '运行中' : '运行中');
    const labelText = (meta.name || '').replace(id, '').trim() || (meta.type === 'CMM' ? '三坐标质检站' : (meta.type === 'CONVEYOR' ? '成品输送带' : 'CNC 加工中心'));
    const sensors = Object.values((state && state.sensors) || {}).filter((x) => x.target_id === id);
    const sensorTxt = sensors.map((x) => `${metricLabel(x.metric)} ${num(x.value, 1)} ${esc(x.unit || '')}${x.exceeded ? ' ⚠' : ''}`).join(' · ');
    const modeLabel = ganttMode === 'replan' && (scheduleData.replanned_rows || []).length ? '告警重优化排程' : 'A* 基线排程';
    const rows = currentScheduleRows().filter((r) => r.machine_id === id).sort((a, b) => Number(a.start_min) - Number(b.start_min));
    let chips = '';
    if (rows.length) {
      chips = rows.slice(0, 8).map((r) => {
        const sel = inspect.task && r.order_id === inspect.task.order_id && r.operation === inspect.task.operation;
        return `<span class="inspect-chip task${sel ? ' selected-task' : ''}" title="${esc(r.start_time)}–${esc(r.end_time)} · ${esc(r.order_id)} ${esc(r.operation)}">${esc(r.order_id.replace('WO-', ''))} ${esc(r.operation)} ${num(r.start_min, 1)}–${num(r.end_min, 1)}′</span>`;
      }).join('');
      if (rows.length > 8) chips += `<span class="inspect-chip">+${rows.length - 8} 道</span>`;
    } else {
      chips = `<span class="inspect-muted">${off && modeLabel.includes('重优化') ? '重优化后未向该设备分配工序' : '当前排程无该设备任务'}</span>`;
    }
    const loadTxt = st && st.load_min != null ? `基线工艺负荷 <b>${num(st.load_min, 1)}′</b> · ` : '';
    const reason = st && st.alarm_reason ? ` · 告警原因 <b>${esc(st.alarm_reason)}</b>` : '';
    bar.innerHTML = `<span class="inspect-tag ${cls}">${off ? '设备禁用' : '设备详情'}</span><div class="inspect-body">
      <div class="inspect-title"><b>${esc(id)}</b><span>${esc(labelText)}</span><em class="pill ${cls}">${statusLabel}</em>${meta.capabilities ? `<span class="pill cyan">${esc(meta.capabilities.join(' / '))}</span>` : ''}<span class="inspect-kv">${loadTxt}传感器：${sensorTxt || '无关联点位'}${reason}</span></div>
      <div class="inspect-kv">${modeLabel} · 本设备共 <b>${rows.length}</b> 道工序${inspect.task ? ' · 已定位所选任务条' : ''}</div>
      <div class="inspect-chips">${chips}</div>
    </div>`;
  }

  function renderInspectSensor(bar) {
    const id = inspect.id;
    const meta = ((factory && factory.sensors) || []).find((s) => s.id === id) || {};
    const d = (state && state.sensors) ? state.sensors[id] : null;
    const target = (d && d.target_id) || meta.target_id || '';
    const metric = (d && d.metric) || meta.metric || '';
    const threshold = d ? d.alarm_high : meta.alarm_high;
    const valueTxt = d ? `${num(d.value, metric === 'vibration' ? 2 : 1)} ${esc(d.unit || '')}` : '—';
    const cls = d && d.exceeded ? 'bad' : 'ok';
    const statusTxt = d ? (d.exceeded ? `超限 &gt; ${threshold}` : `正常 · 阈值 ${threshold}`) : '等待遥测';
    const pts = sensorHistory[id] || [];
    const histAlarm = !!(d && d.exceeded) || pts.some((p) => Number(p.value) > Number(threshold));
    const spark = pts.length > 1 ? `<span class="inspect-spark">${sparkSvg(pts, threshold, histAlarm, 132, 26)}</span>` : '';
    bar.innerHTML = `<span class="inspect-tag ${cls === 'bad' ? 'bad' : ''}">传感器</span><div class="inspect-body">
      <div class="inspect-title"><b>${esc(id)}</b><span>${esc(target)} · ${esc(metricLabel(metric))}</span><em class="pill ${cls}">${d && d.exceeded ? 'ALARM' : (d ? '在线' : '等待')}</em><span class="inspect-kv">当前 <b>${valueTxt}</b> · ${statusTxt}${d ? ` · tick ${d.tick}` : ''}${spark}</span></div>
      <div class="inspect-kv">目标设备 / 区域 <b>${esc(target)}</b> · 来源 <b>sensor_log.csv</b> · 最近 ${pts.length || 0} 个 MQTT 采样点${d && d.fault_injected ? ' · <b style="color:#fca5a5">故障注入窗口</b>' : ''}</div>
      <div class="inspect-chips"><span class="inspect-chip">${esc(target)}</span><span class="inspect-chip">${esc(metricLabel(metric))}</span><span class="inspect-chip">阈值 ${threshold} ${esc((d && d.unit) || meta.unit || '')}</span>${d && d.exceeded ? '<span class="inspect-chip alarm">超限</span>' : ''}${d && d.fault_injected ? '<span class="inspect-chip alarm">故障注入</span>' : ''}</div>
    </div>`;
  }

  function renderInspectWarehouse(bar) {
    const idx = inspect.id;
    const row = (warehouseData.rows || [])[idx];
    if (!row) { bar.innerHTML = defaultInspectHtml(); return; }
    const pen = Number(row.urgency_penalty_m || 0);
    const urgent = row.urgent === 'TRUE';
    bar.innerHTML = `<span class="inspect-tag warn">AGV 任务</span><div class="inspect-body">
      <div class="inspect-title"><b>#${String(row.sequence).padStart(2, '0')} ${esc(row.task_id)}</b><span>${esc(row.type === 'INBOUND' ? '入库' : '出库')} · ${esc(row.order_id)} · ${esc(row.item)} × ${esc(row.qty)}</span>${urgent ? '<em class="pill warn">紧急</em>' : ''}<span class="inspect-kv">路径 <b>${esc(row.pickup)} → ${esc(row.dropoff)}</b> · 本段 <b>${num(row.leg_total_m, 1)} m</b> · 累计 <b>${num(row.cumulative_m, 1)} m</b></span></div>
      <div class="inspect-kv">到达 ${num(row.arrival_min, 1)}′ → 完成 ${num(row.finish_min, 1)}′${urgent ? ` · 时限 #${esc(row.deadline_slot)}` : ''} · 超期惩罚 <b>${num(pen, 1)} m</b> · 布局中已高亮该段 AGV 路径</div>
      <div class="inspect-chips"><span class="inspect-chip">${esc(row.pickup)}</span><span class="route-arrow">→</span><span class="inspect-chip">${esc(row.dropoff)}</span><span class="inspect-chip">${esc(row.type)}</span>${pen > 0 ? `<span class="inspect-chip alarm">惩罚 +${num(pen, 1)} m</span>` : '<span class="inspect-chip">准时</span>'}</div>
    </div>`;
  }

  /* ---------- alarms / replan / events ---------- */
  function renderAlarms(s) {
    const list = $('alarmList');
    const alarms = (s.alarms || []).slice().reverse();
    const active = alarms.filter((a) => a.active).length;
    const badge = $('alarmCount');
    badge.textContent = alarms.length;
    badge.className = 'count-badge' + (active ? ' alarm' : '');
    if (!alarms.length) { list.innerHTML = '<div class="empty">暂无告警，所有设备运行正常</div>'; return; }
    list.innerHTML = alarms.slice(0, 6).map((a) => `<div class="alarm-item ${a.active ? '' : 'resolved'}">
      <span class="bar"></span><div>
        <strong>${esc(a.alarm_id)} · ${esc(a.target_id)} ${esc(a.metric)} ${num(a.value, 2)} ${esc(a.unit)} &gt; ${a.threshold}</strong>
        <p>${esc(a.sensor_id)} · ${a.active ? 'ACTIVE' : 'RECOVERED'} · ${esc(a.action)}${a.replan_event_id ? ' → ' + esc(a.replan_event_id) : ''} · ${fmtTime(a.timestamp)}</p>
      </div></div>`).join('');
  }

  function renderReplan(s) {
    const last = s.replan && s.replan.last;
    if (!last) {
      $('replanEvent').textContent = '—';
      $('replanOld').textContent = '—'; $('replanNew').textContent = '—'; $('replanSaving').textContent = '—';
      $('replanRoutes').textContent = '等待告警触发自动重优化 …';
      return;
    }
    $('replanEvent').textContent = last.event_id || '—';
    $('replanOld').textContent = `${num(last.old_makespan_min)}′`;
    $('replanNew').textContent = `${num(last.replanned_makespan_min)}′`;
    const saving = Number(last.replan_baseline_greedy_makespan_min) - Number(last.replanned_makespan_min);
    const savingEl = $('replanSaving');
    savingEl.textContent = Number.isFinite(saving) ? `${saving.toFixed(2)}′` : '—';
    savingEl.title = `A* 重排 ${num(last.replanned_makespan_min)} min，重排贪心 ${num(last.replan_baseline_greedy_makespan_min)} min，节省 ${num(saving)} min（${num(last.improvement_vs_replan_greedy_pct)}%）`;
    savingEl.style.color = Number.isFinite(saving) && saving > 0 ? '#86efac' : '';
    const routes = (s.replan.new_process_summary && s.replan.new_process_summary.astar_routes) || {};
    const routeTxt = Object.keys(routes).map((f) => `${f}: ${routes[f].replace(/->/g, '→')}`).join(' · ');
    const affected = (last.affected_orders || '').split('|').filter(Boolean).join('、');
    $('replanRoutes').textContent = `已禁用 ${(last.disabled_machines || '').replace(/\|/g, ', ')} · 受影响工单 ${affected || '—'} · A* 新工艺路线 ${routeTxt || '—'}`;
  }

  function renderEvents(s) {
    const keyParts = [];
    (s.alarms || []).forEach((a) => keyParts.push(a.alarm_id + (a.active ? 'A' : 'R')));
    if (s.replan && s.replan.last) keyParts.push(s.replan.last.event_id);
    keyParts.push(s.phase);
    const key = keyParts.join('|');
    if (key === lastEventKey) return;
    lastEventKey = key;
    const evs = [];
    (s.alarms || []).forEach((a) => evs.push({ t: a.timestamp, text: `${a.alarm_id} ${a.target_id} ${a.metric}=${a.value} ${a.unit} 超阈值 ${a.threshold} · ${a.action}`, cls: 'alarm' }));
    if (s.replan && s.replan.last) {
      const e = s.replan.last;
      evs.push({ t: e.timestamp, text: `${e.event_id} 禁用 ${e.disabled_machines} → A* 自动重优化，makespan ${e.old_makespan_min}→${e.replanned_makespan_min} min（较重排贪心 -${e.improvement_vs_replan_greedy_pct}%）`, cls: 'ok' });
    }
    if (s.phase === 'COMPLETE') evs.push({ t: s.updated_at, text: `遥测与重优化流程结束：${s.last_event || ''}`, cls: 'ok' });
    if (!evs.length && s.last_event) evs.push({ t: s.updated_at, text: s.last_event, cls: '' });
    evs.sort((a, b) => String(b.t).localeCompare(String(a.t)));
    events.length = 0;
    evs.forEach((e) => events.push({ text: e.text, cls: e.cls, time: new Date(e.t) }));
    if (events.length) $('eventList').innerHTML = events.map((e) => `<div class="event-item ${e.cls}"><time>${e.time.toLocaleTimeString('zh-CN', { hour12: false })}</time>${esc(e.text)}</div>`).join('');
  }

  /* ---------- three A* optimization cards ---------- */
  async function loadOptimization() {
    try {
      const r = await fetch('/api/optimization');
      const o = await r.json();
      optSummary = o;
      const p = o.process_route || {}, s = o.schedule || {}, w = o.warehouse_sequence || {};
      $('optProcA').textContent = p.astar_cost != null ? `${num(p.astar_cost, 1)} min` : '—';
      $('optProcB').textContent = p.baseline_cost != null ? `${num(p.baseline_cost, 1)} min` : '—';
      $('optProcBar').style.width = Math.max(0, Math.min(100, p.improvement_pct || 0)) + '%';
      const loads = Object.values(p.cnc_loads_min || {}).map(Number).filter(Number.isFinite);
      const loadSpan = loads.length ? `${num(Math.min(...loads), 1)}–${num(Math.max(...loads), 1)} min` : '—';
      $('optProcNote').textContent = p.improvement_pct != null ? `A* 优于贪心 ${p.improvement_pct}% · 负载均衡 ${loadSpan} · 拥堵成本 ${num(p.astar_congestion_cost, 1)} vs ${num(p.baseline_congestion_cost, 1)} min` : '—';
      $('optSchedA').textContent = s.astar_makespan_min != null ? `${num(s.astar_makespan_min)} min` : '—';
      $('optSchedB').textContent = s.baseline_makespan_min != null ? `${num(s.baseline_makespan_min)} min` : '—';
      $('optSchedBar').style.width = Math.max(0, Math.min(100, s.improvement_pct || 0)) + '%';
      $('optSchedNote').textContent = s.improvement_pct != null ? `A* 优于 EDD 贪心 ${s.improvement_pct}% · 展开 ${s.astar_stats ? s.astar_stats.expanded : '—'} 状态 · 8 工单 / 32 工序` : '—';
      $('optWhA').textContent = w.astar_total_cost_m != null ? `${num(w.astar_total_cost_m, 1)} m` : '—';
      $('optWhB').textContent = w.baseline_total_cost_m != null ? `${num(w.baseline_total_cost_m, 1)} m` : '—';
      $('optWhBar').style.width = Math.max(0, Math.min(100, w.improvement_pct || 0)) + '%';
      $('optWhNote').textContent = w.improvement_pct != null ? `A* 优于最近邻贪心 ${w.improvement_pct}% · 紧急任务零超期 · 12 出入库任务` : '—';
      renderProcessPanel();
      renderWarehouseMeta();
    } catch (e) { /* leave placeholders */ }
  }

  /* ---------- process route / CNC load / order matrix ---------- */
  async function loadProcess() {
    try {
      const r = await fetch('/api/process');
      processData = await r.json();
      renderProcessPanel();
    } catch (e) { /* leave placeholders */ }
  }

  function routeChain(route, withFixed = true) {
    const parts = String(route || '').split(/\s*(?:->|→)\s*/).filter(Boolean);
    if (withFixed) parts.push('CMM-01', 'CONV-01');
    return parts.map((p, i) => `${i ? '<span class="route-arrow">→</span>' : ''}<span class="route-chip">${esc(p)}</span>`).join('');
  }

  function renderProcessPanel() {
    const familyList = $('familyList');
    const loadChart = $('loadChart');
    const matrix = $('processMatrix');
    if (!familyList || !loadChart || !matrix) return;
    const rows = (processData && processData.rows) || [];
    const p = (optSummary && optSummary.process_route) || {};
    const routesA = p.astar_routes || {};
    const routesB = p.baseline_routes || {};
    const families = ['F-A', 'F-B', 'F-C', 'F-D'];

    if (!rows.length && !Object.keys(routesA).length) {
      familyList.innerHTML = '<div class="empty">等待工艺路径数据…</div>';
      loadChart.innerHTML = '<div class="empty">等待 CNC 负荷数据…</div>';
      matrix.innerHTML = '<div class="empty">等待 process_plan.csv …</div>';
      return;
    }

    familyList.innerHTML = families.map((f) => {
      const famRows = rows.filter((r) => r.family === f);
      const orderCount = new Set(famRows.map((r) => r.order_id)).size;
      const ra = routesA[f] || (famRows[0] && famRows[0].family_astar_route) || '';
      const rb = routesB[f] || (famRows[0] && famRows[0].family_baseline_route) || '';
      const product = famRows[0] ? famRows[0].product : '';
      return `<div class="family-row">
        <div class="family-id"><b>${esc(f)}</b><small>${orderCount || 2} 工单 · ${esc(product)}</small></div>
        <div class="family-routes">
          <div class="route-line astar"><span class="route-tag">A*</span><div class="route-chips">${routeChain(ra)}</div></div>
          <div class="route-line base"><span class="route-tag">贪心</span><div class="route-chips">${routeChain(rb)}</div></div>
        </div>
      </div>`;
    }).join('');

    const loads = p.cnc_loads_min || {};
    const base = p.baseline_cnc_loads_min || {};
    const cncIds = ['CNC-01', 'CNC-02', 'CNC-03', 'CNC-04'];
    const maxV = Math.max(1, ...cncIds.flatMap((id) => [Number(loads[id] || 0), Number(base[id] || 0)]));
    const threshold = Number(p.congestion_threshold_min || 48);
    const thLeft = Math.min(98, threshold / maxV * 100).toFixed(1);
    loadChart.innerHTML = `<div class="load-legend"><span><i class="lg a"></i>A* 工艺路线</span><span><i class="lg b"></i>贪心基线</span><span><i class="lg t"></i>拥堵阈值 ${num(threshold, 0)}′</span></div>
      <div class="load-rows">${cncIds.map((id) => {
        const a = Number(loads[id] || 0), b = Number(base[id] || 0);
        return `<div class="load-row"><span class="load-id">${id}</span><div class="load-tracks">
          <div class="load-track-row"><div class="load-track astar"><i style="width:${(a / maxV * 100).toFixed(1)}%"></i><span class="load-th" style="left:${thLeft}%" title="拥堵阈值 ${threshold} min"></span></div><span class="load-val">${num(a, 1)}′</span></div>
          <div class="load-track-row"><div class="load-track base"><i style="width:${(b / maxV * 100).toFixed(1)}%"></i><span class="load-th" style="left:${thLeft}%"></span></div><span class="load-val base">${num(b, 1)}′</span></div>
        </div></div>`;
      }).join('')}</div>`;

    if (!rows.length) { matrix.innerHTML = '<div class="empty">等待 process_plan.csv …</div>'; return; }
    const orderMap = new Map();
    const orders = [];
    rows.forEach((r) => {
      if (!orderMap.has(r.order_id)) {
        const o = { order_id: r.order_id, family: r.family, product: r.product, qty: r.qty, ops: {} };
        orderMap.set(r.order_id, o); orders.push(o);
      }
      orderMap.get(r.order_id).ops[r.operation] = r;
    });
    matrix.innerHTML = `<table class="pm-table">
      <thead><tr><th>工单</th><th>产品 / 族</th>${OP_ORDER.map((op) => `<th>${op}</th>`).join('')}</tr></thead>
      <tbody>${orders.map((o) => `<tr>
        <td class="pm-order"><b>${esc(o.order_id)}</b><small>${esc(o.qty)} 件</small></td>
        <td><b>${esc(o.family)}</b><small title="${esc(o.product)}">${esc(o.product)}</small></td>
        ${OP_ORDER.map((op) => {
          const c = o.ops[op];
          if (!c) return '<td class="pm-empty">—</td>';
          const dur = c.processing_min ? `${num(c.processing_min, 1)} min` : '';
          return `<td title="${esc(c.operation_name || op)} · 合格设备 ${esc(c.eligible_machines || '')} · 加工 ${esc(c.processing_min || '')} min · 换型 ${esc(c.setup_alloc_min || '0')} min"><b>${esc(c.machine_id)}</b><span class="pm-op-name">${esc(c.operation_name || op)} <span class="pm-dur">${dur}</span></span></td>`;
        }).join('')}
      </tr>`).join('')}</tbody>
    </table>`;
  }

  /* ---------- Gantt ---------- */
  async function loadSchedule() {
    try {
      const r = await fetch('/api/schedule');
      scheduleData = await r.json();
      const hasReplan = !!(scheduleData.replanned_rows && scheduleData.replanned_rows.length);
      $('ganttReplan').disabled = !hasReplan;
      if (!hasReplan && ganttMode === 'replan') setGanttMode('base');
      drawGantt();
      if (inspect) renderInspect();
    } catch (e) { /* ignore */ }
  }

  function setGanttMode(mode) {
    ganttMode = mode === 'replan' ? 'replan' : 'base';
    const baseBtn = $('ganttBase'), replanBtn = $('ganttReplan');
    const isReplan = ganttMode === 'replan';
    baseBtn.classList.toggle('active', !isReplan);
    replanBtn.classList.toggle('active', isReplan);
    baseBtn.setAttribute('aria-pressed', String(!isReplan));
    replanBtn.setAttribute('aria-pressed', String(isReplan));
    drawGantt();
    if (inspect) renderInspect();
  }

  function drawGantt() {
    const rowsAll = currentScheduleRows();
    const rows = rowsAll.slice();
    const svg = $('ganttSvg');
    const W = 920, H = 330, left = 78, right = 20, top = 26, bottom = 34;
    svg.innerHTML = '';
    if (!rows.length) {
      svg.appendChild(svgEl('text', { x: 20, y: 40, fill: '#64748b', 'font-size': 12 }, '等待排程数据…'));
      $('ganttMeta').textContent = '等待排程数据…';
      return;
    }
    const makespan = Math.max(...rows.map((r) => Number(r.end_min) || 0));
    const laneH = (H - top - bottom) / MACHINES.length;
    const x = (t) => left + (Number(t) / makespan) * (W - left - right);
    const ticks = 8;
    for (let i = 0; i <= ticks; i++) {
      const t = makespan * i / ticks; const px = x(t);
      svg.appendChild(svgEl('line', { x1: px, y1: top - 6, x2: px, y2: H - bottom, stroke: 'rgba(86,148,210,.16)', 'stroke-width': 1 }));
      svg.appendChild(svgEl('text', { x: px, y: top - 11, fill: '#64748b', 'font-size': 9, 'text-anchor': 'middle', 'font-family': 'Consolas,monospace' }, `${t.toFixed(0)}′`));
    }
    MACHINES.forEach((m, i) => {
      const y = top + i * laneH;
      svg.appendChild(svgEl('rect', { x: 0, y, width: left - 6, height: laneH - 3, rx: 3, fill: i % 2 ? 'rgba(12,28,48,.55)' : 'rgba(16,36,60,.48)' }));
      svg.appendChild(svgEl('text', { x: left - 12, y: y + laneH / 2 + 3, fill: '#a8c4e0', 'font-size': 10.5, 'text-anchor': 'end', 'font-family': 'Consolas,monospace' }, m));
      svg.appendChild(svgEl('line', { x1: left, y1: y + laneH - 1.5, x2: W - right, y2: y + laneH - 1.5, stroke: 'rgba(86,148,210,.10)' }));
    });
    rows.forEach((r) => {
      const li = MACHINES.indexOf(r.machine_id); if (li < 0) return;
      const x0 = x(r.start_min), x1 = Math.max(x0 + 2, x(r.end_min)), y = top + li * laneH + 4, h = laneH - 10;
      const w = x1 - x0;
      const col = LANE_COLORS[r.operation] || '#38bdf8';
      const selectedTask = inspect && inspect.type === 'machine' && inspect.task && inspect.task.order_id === r.order_id && inspect.task.operation === r.operation;
      const g = svgEl('g', {
        class: 'gantt-bar', tabindex: '0', role: 'button',
        'data-gantt-machine': r.machine_id, 'data-gantt-order': r.order_id, 'data-gantt-op': r.operation,
        'aria-label': `${r.order_id} ${r.operation} ${r.machine_id} ${num(r.start_min)} 到 ${num(r.end_min)} 分钟，点击查看设备详情`,
      });
      g.appendChild(svgEl('rect', {
        x: x0, y, width: w, height: h, rx: 3, fill: col, 'fill-opacity': r.operation === 'OP40' ? .8 : .72,
        stroke: selectedTask ? '#fde047' : col, 'stroke-width': selectedTask ? 2 : 0.8,
      }));
      g.appendChild(svgEl('title', {}, `${r.order_id} ${r.operation} ${r.machine_id}  ${num(r.start_min)}→${num(r.end_min)} min (${r.start_time}–${r.end_time}) · 点击查看`));
      if (w > 46) {
        g.appendChild(svgEl('text', { x: x0 + 4, y: y + h / 2 + 3, fill: '#04111f', 'font-size': 8.5, 'font-weight': 700, 'font-family': 'Consolas,monospace', 'pointer-events': 'none' }, `${r.order_id.replace('WO-', '')} ${r.operation}`));
      }
      svg.appendChild(g);
    });
    const a = rows[0] && rows[0].astar_makespan_min;
    const b = rows[0] && rows[0].baseline_makespan_min;
    $('ganttMeta').textContent = ganttMode === 'replan'
      ? `告警重优化 · ${rows.length} 行 · makespan ${num(a)} min / 重排贪心 ${num(b)} min`
      : `A* 基线 · ${rows.length} 行 · makespan ${num(a)} min / 贪心 EDD ${num(b)} min`;
  }

  function onGanttActivate(ev) {
    const isKey = ev.type === 'keydown';
    if (isKey && !(ev.key === 'Enter' || ev.key === ' ')) return;
    const g = ev.target.closest ? ev.target.closest('[data-gantt-machine]') : null;
    if (!g) return;
    if (isKey) ev.preventDefault();
    selectMachine(g.dataset.ganttMachine, { order_id: g.dataset.ganttOrder, operation: g.dataset.ganttOp });
    drawGantt(); // keep selected task stroke in sync
  }

  /* ---------- Warehouse / AGV sequence ---------- */
  async function loadWarehouse() {
    try {
      const r = await fetch('/api/warehouse');
      warehouseData = await r.json();
      const rows = warehouseData.rows || [];
      if (!rows.length) return;
      activeWarehouse = Math.min(activeWarehouse, rows.length - 1);
      renderWarehouseList();
      renderWarehouseMeta();
      if (factory) drawAgvOverlay();
    } catch (e) { /* ignore */ }
  }

  function renderWarehouseMeta() {
    const rows = warehouseData.rows || [];
    if (!rows.length) return;
    const w = (optSummary && optSummary.warehouse_sequence) || {};
    const parts = [`A* 总代价 ${num(rows[0].astar_total_cost_m, 1)} m`, `贪心 ${num(rows[0].baseline_total_cost_m, 1)} m`, `节省 ${rows[0].improvement_pct}%`];
    if (w.astar_travel_m != null) parts.push(`A* 行驶 ${num(w.astar_travel_m, 1)} m / 超期惩罚 ${num(w.astar_penalty_m, 1)} m`);
    parts.push('布局编号 / 卡片联动高亮');
    $('whMeta').textContent = parts.join(' · ');
  }

  function renderWarehouseList() {
    const rows = warehouseData.rows || [];
    const host = $('whList');
    if (!rows.length) { host.innerHTML = '<div class="empty" style="grid-column:1/-1">等待 warehouse_sequence.csv …</div>'; return; }
    host.innerHTML = rows.map((r, idx) => {
      const pen = Number(r.urgency_penalty_m || 0);
      const urgent = r.urgent === 'TRUE';
      return `<div class="wh-item ${r.type === 'INBOUND' ? 'in' : 'out'}${urgent ? ' urgent' : ''}${idx === activeWarehouse ? ' selected' : ''}" data-idx="${idx}" tabindex="0" role="button" aria-label="AGV 任务 ${esc(r.task_id)} ${r.type === 'INBOUND' ? '入库' : '出库'} ${esc(r.order_id)}，点击在布局中高亮路径" aria-pressed="${idx === activeWarehouse}" title="${esc(r.item)} · ${esc(r.type)} · 点击在布局图高亮 AGV 路径">
        <div class="wh-step"><span>#${String(r.sequence).padStart(2, '0')} ${r.type === 'INBOUND' ? '入库' : '出库'}</span><span>${esc(r.order_id)}</span></div>
        <div class="wh-task">${esc(r.task_id)} <small style="color:#6f8dad;font-weight:500">· ${esc(r.qty)} 件</small></div>
        <div class="wh-route">${esc(r.pickup)} → ${esc(r.dropoff)}</div>
        <div class="wh-sub"><span>${num(r.arrival_min, 1)}→${num(r.finish_min, 1)} min</span><span>累计 ${num(r.cumulative_m, 1)} m</span></div>
        <div class="wh-sub"><span>${urgent ? '紧急 · 期限 #' + esc(r.deadline_slot) : '常规任务'}</span><span class="pen">${pen > 0 ? '惩罚 ' + num(pen, 1) + ' m' : '准时'}</span></div>
      </div>`;
    }).join('');
  }

  function onWarehouseActivate(ev) {
    const isKey = ev.type === 'keydown';
    if (isKey && !(ev.key === 'Enter' || ev.key === ' ')) return;
    const card = ev.target.closest ? ev.target.closest('.wh-item') : null;
    if (!card) return;
    if (isKey) ev.preventDefault();
    selectWarehouse(Number(card.dataset.idx));
  }

  /* ---------- event delegation for layout / sensors ---------- */
  function onLayoutActivate(ev) {
    const isKey = ev.type === 'keydown';
    if (isKey && !(ev.key === 'Enter' || ev.key === ' ')) return;
    const agv = ev.target.closest ? ev.target.closest('.agv-badge, .agv-seg') : null;
    if (agv) { if (isKey) ev.preventDefault(); selectWarehouse(Number(agv.dataset.idx)); return; }
    const sensor = ev.target.closest ? ev.target.closest('.sensor-node') : null;
    if (sensor) { if (isKey) ev.preventDefault(); selectSensor(sensor.dataset.sid); return; }
    const machine = ev.target.closest ? ev.target.closest('.machine') : null;
    if (machine) { if (isKey) ev.preventDefault(); selectMachine(machine.dataset.mid); return; }
    if (!isKey) clearInspect();
  }

  function onSensorGridActivate(ev) {
    const isKey = ev.type === 'keydown';
    if (isKey && !(ev.key === 'Enter' || ev.key === ' ')) return;
    const tile = ev.target.closest ? ev.target.closest('.sensor-tile') : null;
    if (!tile) return;
    if (isKey) ev.preventDefault();
    selectSensor(tile.dataset.sid);
  }

  /* ---------- SSE + boot ---------- */
  function connectSSE() {
    if (!window.EventSource) return;
    const es = new EventSource('/api/stream');
    es.addEventListener('state', (ev) => { try { handleState(JSON.parse(ev.data)); } catch (e) { /* ignore */ } });
    es.onopen = () => { $('connBadge').className = 'conn online'; $('connText').textContent = 'SSE 实时在线'; };
    es.onerror = () => { $('connBadge').className = 'conn offline'; $('connText').textContent = 'SSE 重连中…'; };
  }
  function tickClock() {
    const d = new Date();
    $('clock').textContent = d.toLocaleTimeString('zh-CN', { hour12: false });
    $('dateText').textContent = d.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' });
  }
  /* ---------- static hosting (GitHub Pages / raw): no backend calls, show a clear notice ---------- */
  function applyStaticHostMode() {
    const notice = $('staticNotice');
    if (notice) notice.hidden = false;
    const badge = $('connBadge');
    if (badge) badge.className = 'conn offline';
    const connText = $('connText');
    if (connText) connText.textContent = '静态托管 · 无实时后端';
    const phase = $('phaseBadge');
    if (phase) { phase.textContent = 'STATIC'; phase.className = 'phase'; }
    const siteLink = $('siteLink');
    if (siteLink) siteLink.href = '../';
    const footSeq = $('footSeq');
    if (footSeq) footSeq.textContent = '静态预览';
  }

  async function boot() {
    tickClock(); setInterval(tickClock, 1000);

    // GitHub Pages / raw / file:// only serve static files: do not issue /api requests that would 404.
    if (!LIVE) {
      applyStaticHostMode();
      return;
    }

    const layoutSvg = $('layoutSvg');
    layoutSvg.addEventListener('click', onLayoutActivate);
    layoutSvg.addEventListener('keydown', onLayoutActivate);
    const sensorGrid = $('sensorGrid');
    sensorGrid.addEventListener('click', onSensorGridActivate);
    sensorGrid.addEventListener('keydown', onSensorGridActivate);
    const whList = $('whList');
    whList.addEventListener('click', onWarehouseActivate);
    whList.addEventListener('keydown', onWarehouseActivate);
    whList.addEventListener('mouseover', (ev) => {
      const card = ev.target.closest ? ev.target.closest('.wh-item') : null;
      setAgvHover(card ? Number(card.dataset.idx) : null);
    });
    whList.addEventListener('mouseleave', () => setAgvHover(null));
    whList.addEventListener('focusin', (ev) => {
      const card = ev.target.closest ? ev.target.closest('.wh-item') : null;
      if (card) setAgvHover(Number(card.dataset.idx));
    });
    whList.addEventListener('focusout', () => setAgvHover(null));
    const ganttSvg = $('ganttSvg');
    ganttSvg.addEventListener('click', onGanttActivate);
    ganttSvg.addEventListener('keydown', onGanttActivate);
    $('ganttBase').addEventListener('click', () => setGanttMode('base'));
    $('ganttReplan').addEventListener('click', () => { if (!(scheduleData.replanned_rows || []).length) return; setGanttMode('replan'); });

    await loadFactory().catch(() => { $('layoutFoot').textContent = '无法加载 factory_data.json，请确认实时后端已启动'; });
    loadOptimization();
    loadProcess();
    loadSensorHistory();
    loadSchedule();
    loadWarehouse();
    try { const r = await fetch('/api/state'); handleState(await r.json()); } catch (e) { /* SSE will retry */ }
    connectSSE();
  }
  document.addEventListener('DOMContentLoaded', boot);
  window.__capstone3Dashboard = { boot, getState: () => state, getFactory: () => factory, getOptimization: () => optSummary, selectMachine, selectSensor, selectWarehouse, clearInspect };
})();
