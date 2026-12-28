/* ============================================================
   NEXUS GEARWORKS · Capstone 3 Digital Twin Live Bridge
   ------------------------------------------------------------
   · 当 Capstone3 运行时在线（http://127.0.0.1:5055）时：
       - 通过 SSE /api/stream 接收真实 MQTT 遥测与 A* 重优化状态
       - 在现有 3D 站点内注入“实时孪生”面板并接管 HUD KPI
       - 补充三类 A* 对比、A* 工艺路线/排程、CAD 同步与设备负载
   · 后端未启动 / file:// 直接打开时：
       - 自动回退离线演示模式，不影响原 3D、图纸、设计器功能
   ============================================================ */
(() => {
  'use strict';

  const API = (() => {
    if (window.__CAPSTONE3_API__) return String(window.__CAPSTONE3_API__).replace(/\/$/, '');
    if (location.protocol.startsWith('http') && location.port === '5055') return location.origin;
    return 'http://127.0.0.1:5055';
  })();
  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const num = (v, d = 2) => (v == null || v === '' || Number.isNaN(Number(v))) ? '—' : Number(v).toFixed(d);
  const fmtTime = (v) => { try { return new Date(v).toLocaleTimeString('zh-CN', { hour12: false }); } catch (e) { return '—'; } };

  let state = null;
  let opt = null;
  let factory = null;
  let cad = null;
  let online = false;
  let es = null;
  let retryTimer = 0;
  let lastSeq = -1;
  let lastCadAt = 0;
  let failedProbes = 0;
  let lastEnsureAt = 0;
  let panelOpen = location.hash === '#twin';
  const RETRY_DELAYS = [1200, 2500, 4000, 6000];
  const OFFLINE_HINT = '桌面版会自动启动后端；网页版请双击根目录“启动实时大屏.cmd”';

  const ui = {
    toggle: null, panel: null, conn: null, connText: null, phase: null, seq: null,
    makespan: null, makespanSub: null, alarms: null, replan: null, machines: null,
    sensors: null, sensorGrid: null, alarmList: null, event: null, dashLink: null,
    retry: null, hudNote: null, mini: null, opt: null, routes: null, cad: null,
    replanDetail: null, close: null,
  };

  /* ---------- inject UI ---------- */
  function inject() {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = 'twin-bridge.css';
    document.head.appendChild(css);

    const btn = document.createElement('button');
    btn.type = 'button'; btn.id = 'twinBridgeToggle'; btn.className = 'twin-bridge-toggle offline';
    btn.title = 'Capstone 3 实时数字孪生状态';
    btn.setAttribute('aria-label', '打开或关闭 Capstone 3 实时数字孪生面板');
    btn.setAttribute('aria-controls', 'twinBridgePanel');
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-expanded', panelOpen ? 'true' : 'false');
    btn.innerHTML = '<i aria-hidden="true"></i><span>实时孪生</span><b id="twinBridgeMini">离线演示</b>';
    const host = $('.top-right') || document.body;
    host.appendChild(btn);

    const panel = document.createElement('aside');
    panel.id = 'twinBridgePanel'; panel.className = 'twin-bridge-panel';
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'false');
    panel.setAttribute('aria-labelledby', 'twinBridgeTitle');
    panel.setAttribute('aria-hidden', panelOpen ? 'false' : 'true');
    panel.setAttribute('tabindex', '-1');
    panel.innerHTML = `
      <div class="tb-head">
        <div><span class="tb-eyebrow">CAPSTONE 3 · LIVE DIGITAL TWIN</span><h3 id="twinBridgeTitle">实时孪生运行面板</h3></div>
        <button type="button" class="tb-close" id="twinBridgeClose" aria-label="关闭实时孪生面板" title="关闭 (Esc)">✕</button>
      </div>
      <div class="tb-conn offline" id="tbConn" role="status" aria-live="polite"><i></i><span id="tbConnText">正在探测实时服务…</span><b id="tbSeq">seq —</b></div>
      <div class="tb-live-note">实时数据来自 paho-mqtt → processor → Flask/SSE；离线时恢复原演示模式。</div>
      <div class="tb-grid">
        <div class="tb-stat"><span>运行阶段</span><strong id="tbPhase">—</strong><em id="tbEvent">—</em></div>
        <div class="tb-stat"><span>排产 makespan</span><strong id="tbMakespan">—</strong><small id="tbMakespanSub">—</small></div>
        <div class="tb-stat"><span>告警 / 禁用</span><strong id="tbAlarms">—</strong><small id="tbReplan">等待告警重优化</small></div>
        <div class="tb-stat"><span>在线传感器</span><strong id="tbSensors">—</strong><small id="tbRows">遥测 0 条</small></div>
      </div>
      <div class="tb-section-title"><span>三类 A* 优化 / A* vs GREEDY</span></div>
      <div class="tb-opt" id="tbOpt"><div class="tb-offline-tip">正在加载 /api/optimization …</div></div>
      <div class="tb-routes" id="tbRoutes"></div>
      <div class="tb-section-title"><span>设备状态与负载 / MACHINE STATUS</span></div>
      <div class="tb-machines" id="tbMachines"><div class="tb-offline-tip">正在等待设备状态…</div></div>
      <div class="tb-section-title"><span>传感器 / MQTT TELEMETRY</span></div>
      <div class="tb-sensors" id="tbSensorsGrid"><div class="tb-offline-tip">等待 MQTT 遥测…</div></div>
      <div class="tb-section-title"><span>告警与自动重优化 / ALARM → A* REPLAN</span></div>
      <div class="tb-alarms" id="tbAlarmList"><div class="tb-offline-tip">暂无告警数据</div></div>
      <div class="tb-replan-detail" id="tbReplanDetail"><div class="tb-offline-tip">等待重优化记录…</div></div>
      <div class="tb-section-title"><span>CAD 实时同步 / DXF SNAPSHOT</span></div>
      <div class="tb-cad" id="tbCad"><div class="tb-offline-tip">正在等待 /api/cad …</div></div>
      <div class="tb-foot">
        <a id="tbDashLink" class="tb-link" href="${API}/" target="_blank" rel="noopener">打开实时调度大屏 ↗</a>
        <button type="button" class="tb-link tb-retry" id="tbRetry">重新连接</button>
      </div>
      <div class="tb-api">API ${esc(API)} · /api/state · /api/stream · /api/optimization · /api/cad</div>`;
    document.body.appendChild(panel);

    ui.toggle = btn; ui.panel = panel; ui.close = $('#twinBridgeClose');
    ui.conn = $('#tbConn'); ui.connText = $('#tbConnText'); ui.seq = $('#tbSeq');
    ui.phase = $('#tbPhase'); ui.event = $('#tbEvent'); ui.makespan = $('#tbMakespan');
    ui.makespanSub = $('#tbMakespanSub'); ui.alarms = $('#tbAlarms'); ui.replan = $('#tbReplan');
    ui.sensors = $('#tbSensors'); ui.rows = $('#tbRows'); ui.machines = $('#tbMachines');
    ui.sensorGrid = $('#tbSensorsGrid'); ui.alarmList = $('#tbAlarmList'); ui.dashLink = $('#tbDashLink');
    ui.retry = $('#tbRetry'); ui.mini = $('#twinBridgeMini');
    ui.opt = $('#tbOpt'); ui.routes = $('#tbRoutes'); ui.cad = $('#tbCad'); ui.replanDetail = $('#tbReplanDetail');
    ui.hudNote = $('.oee-note');

    btn.addEventListener('click', () => togglePanel());
    ui.close.addEventListener('click', () => togglePanel(false));
    ui.retry.addEventListener('click', () => {
      failedProbes = 0;
      if (!online) setConnecting('正在重新连接实时服务…');
      closeEs();
      lastEnsureAt = 0;
      ensureDesktopBackend();
      probe();
    });
    ui.dashLink.addEventListener('click', (ev) => {
      if (online) return;
      ev.preventDefault();
      failedProbes = 0;
      setConnecting('正在检测实时服务…');
      closeEs();
      lastEnsureAt = 0;
      ensureDesktopBackend();
      probe();
    });
    document.addEventListener('keydown', (ev) => {
      if ((ev.key === 'Escape' || ev.key === 'Esc') && panelOpen) {
        ev.preventDefault();
        togglePanel(false);
      }
    });
    if (panelOpen) panel.classList.add('open');
  }

  function togglePanel(force) {
    const next = force == null ? !panelOpen : !!force;
    if (next === panelOpen) return;
    panelOpen = next;
    ui.panel.classList.toggle('open', panelOpen);
    ui.panel.setAttribute('aria-hidden', panelOpen ? 'false' : 'true');
    if (ui.toggle) ui.toggle.setAttribute('aria-expanded', panelOpen ? 'true' : 'false');
    if (panelOpen) {
      try { ui.panel.focus({ preventScroll: true }); } catch (e) { /* older browsers */ }
    } else if (ui.panel.contains(document.activeElement) && ui.toggle) {
      try { ui.toggle.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
  }

  /* ---------- online / offline / connecting ---------- */
  function setConnecting(text) {
    if (ui.conn) ui.conn.className = 'tb-conn connecting';
    if (ui.connText) ui.connText.textContent = text || '正在探测实时服务…';
  }

  function setOnline(on) {
    online = !!on;
    window.__twinLive = online;
    if (online) failedProbes = 0;
    if (ui.toggle) {
      ui.toggle.className = 'twin-bridge-toggle ' + (online ? 'online' : 'offline');
      if (ui.mini) ui.mini.textContent = online ? '实时在线' : '离线演示';
    }
    if (ui.conn) ui.conn.className = 'tb-conn ' + (online ? 'online' : 'offline');
    if (ui.connText) ui.connText.textContent = online ? 'SSE 实时在线 · 数据已接入' : '实时服务未连接，当前为离线演示模式';
    if (ui.conn) ui.conn.title = online ? '实时孪生后端在线' : ('实时后端未运行：' + OFFLINE_HINT);
    if (ui.dashLink) {
      ui.dashLink.classList.toggle('disabled', !online);
      ui.dashLink.title = online ? '打开实时调度大屏' : ('实时后端未运行：' + OFFLINE_HINT);
    }
  }

  function retryDelay() {
    return RETRY_DELAYS[Math.min(Math.max(failedProbes - 1, 0), RETRY_DELAYS.length - 1)];
  }

  /* Desktop app host: ask it to (re)start the local backend when a probe fails. */
  function ensureDesktopBackend() {
    const now = Date.now();
    if (now - lastEnsureAt < 15000) return;
    lastEnsureAt = now;
    try {
      if (window.chrome && window.chrome.webview && typeof window.chrome.webview.postMessage === 'function') {
        window.chrome.webview.postMessage('ensure-backend');
      }
    } catch (e) { /* plain browser: no desktop host, launcher script handles it */ }
  }

  function closeEs() {
    if (es) { try { es.close(); } catch (e) { /* ignore */ } es = null; }
    clearTimeout(retryTimer);
  }

  async function fetchJson(path) {
    const r = await fetch(API + path, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }

  async function probe() {
    clearTimeout(retryTimer);
    if (!online) setConnecting(failedProbes ? `正在重连实时服务（第 ${failedProbes + 1} 次尝试）…` : '正在探测实时服务…');
    ensureDesktopBackend();
    try {
      await fetchJson('/api/health');
      setOnline(true);
      // Load supporting datasets in parallel, then attach SSE.
      Promise.allSettled([
        fetchJson('/api/optimization').then((d) => { opt = d; renderOptimization(); applyKpis(); }),
        fetchJson('/api/factory').then((d) => { factory = d; }),
        fetchJson('/api/state').then((d) => handleState(d)),
      ]);
      refreshCad(true);
      attachSSE();
    } catch (e) {
      failedProbes += 1;
      setOnline(false);
      closeEs();
      renderOffline();
      const delay = retryDelay();
      if (ui.connText) {
        ui.connText.textContent = `实时服务未连接${failedProbes > 1 ? '（已尝试 ' + failedProbes + ' 次）' : ''} · ${Math.round(delay / 1000)} 秒后自动重试`;
      }
      retryTimer = setTimeout(probe, delay);
    }
  }

  function attachSSE() {
    if (!window.EventSource) return;
    closeEs();
    try {
      es = new EventSource(API + '/api/stream');
      es.addEventListener('state', (ev) => {
        try { handleState(JSON.parse(ev.data)); } catch (err) { /* ignore malformed frame */ }
      });
      es.onopen = () => { if (!online) probe(); };
      es.onerror = () => {
        // EventSource auto-reconnects; if backend died, probe will switch to offline demo mode.
        if (ui.connText) ui.connText.textContent = 'SSE 连接中断，正在重连…';
        clearTimeout(retryTimer);
        retryTimer = setTimeout(async () => {
          try {
            await fetchJson('/api/health');
          } catch (e) {
            failedProbes += 1;
            closeEs();
            setOnline(false);
            renderOffline();
            const delay = retryDelay();
            if (ui.connText) ui.connText.textContent = `实时服务已断开 · 已切换离线演示，${Math.round(delay / 1000)} 秒后自动重试`;
            retryTimer = setTimeout(probe, delay);
          }
        }, 3000);
      };
    } catch (e) { setOnline(false); retryTimer = setTimeout(probe, 6000); }
  }

  /* ---------- render bridge ---------- */
  function offlineTip(text) {
    return `<div class="tb-offline-tip">${text}</div>`;
  }

  function renderOffline() {
    state = null; opt = null; cad = null; lastSeq = -1;
    if (ui.phase) { ui.phase.textContent = 'OFFLINE'; ui.phase.style.color = '#fde68a'; }
    if (ui.event) ui.event.textContent = '离线演示模式 · 启动实时后端后自动接入（桌面版自动启动；网页版双击“启动实时大屏.cmd”）';
    if (ui.makespan) ui.makespan.textContent = '—';
    if (ui.makespanSub) ui.makespanSub.textContent = '等待 A* 优化数据';
    if (ui.alarms) ui.alarms.textContent = '—';
    if (ui.replan) ui.replan.textContent = '等待告警重优化';
    if (ui.sensors) ui.sensors.textContent = '—';
    if (ui.rows) ui.rows.textContent = '遥测 0 条';
    if (ui.seq) ui.seq.textContent = 'seq —';
    const tip = offlineTip('实时后端未运行（127.0.0.1:5055）。' + OFFLINE_HINT + '；也可运行 Capstone3/scripts/run_digital_twin.py。原三维场景、图纸、参数化设计器仍可离线使用。');
    const tipShort = offlineTip('实时后端未运行 · 桌面版自动启动，网页版请运行“启动实时大屏.cmd”。');
    if (ui.machines) ui.machines.innerHTML = tip;
    if (ui.sensorGrid) ui.sensorGrid.innerHTML = tip;
    if (ui.alarmList) ui.alarmList.innerHTML = tip;
    if (ui.opt) ui.opt.innerHTML = tipShort;
    if (ui.routes) ui.routes.innerHTML = '';
    if (ui.replanDetail) ui.replanDetail.innerHTML = tipShort;
    if (ui.cad) ui.cad.innerHTML = offlineTip('实时后端未运行 · CAD 同步状态不可用（启动后端后自动恢复）。');
    resetHudLabels();
  }

  function handleState(s) {
    if (!s) return;
    state = s;
    setOnline(true);
    const seq = s.sequence || 0;
    if (seq === lastSeq) return;
    lastSeq = seq;
    const k = s.kpis || {};
    const phase = s.phase || 'WAITING';
    const disabled = s.disabled_machines || [];
    const alarms = s.alarms || [];
    const activeAlarms = alarms.filter((a) => a.active).length;
    const hasReplan = s.replan && s.replan.last;
    ui.phase.textContent = phase;
    ui.phase.style.color = phase === 'ALARM_REPLAN' || phase === 'DEGRADED' ? '#fca5a5' : (phase === 'COMPLETE' ? '#86efac' : '#e0f2fe');
    ui.event.textContent = s.last_event || '—';
    ui.event.title = s.last_event || '';
    ui.seq.textContent = `seq ${seq} · ${s.updated_at ? fmtTime(s.updated_at) : '—'}`;
    if (ui.makespan) ui.makespan.textContent = hasReplan ? `${num(k.replanned_makespan_min)} min` : `${num(k.schedule_makespan_min || (s.optimization && s.optimization.schedule_makespan_min))} min`;
    if (ui.makespanSub) ui.makespanSub.textContent = hasReplan
      ? `基线 ${num(s.optimization && s.optimization.schedule_makespan_min)} → 故障重排 ${num(s.replan.last.replanned_makespan_min)} min`
      : `贪心 EDD 基线 ${num(s.optimization && s.optimization.schedule_baseline_makespan_min)} min`;
    if (ui.alarms) ui.alarms.textContent = `${activeAlarms} / ${disabled.length}`;
    if (ui.replan) {
      ui.replan.textContent = hasReplan
        ? `${s.replan.last.event_id} · A* 重排 ${s.replan.last.replanned_makespan_min} min（优于重排贪心 ${s.replan.last.improvement_vs_replan_greedy_pct}%）`
        : (disabled.length ? `已禁用 ${disabled.join(', ')} · 等待重优化` : '所有 CNC 正常运行');
    }
    if (ui.sensors) ui.sensors.textContent = `${k.sensors_online != null ? k.sensors_online : Object.keys(s.sensors || {}).length} / ${(s.factory && s.factory.sensor_count) || 13}`;
    if (ui.rows) ui.rows.textContent = `遥测 ${k.telemetry_rows != null ? k.telemetry_rows : 0} 条 · 告警 ${alarms.length}`;
    renderMachines(s);
    renderSensors(s);
    renderAlarms(s);
    renderReplanDetail(s);
    applyKpis();
    if (phase === 'COMPLETE') {
      refreshCad(false);
      // cad_sync.py writes after the final state; pick that snapshot up shortly after.
      setTimeout(() => { if (online) refreshCad(true); }, 2800);
    }
  }

  function renderOptimization() {
    if (!ui.opt) return;
    if (!opt) {
      ui.opt.innerHTML = offlineTip('等待 /api/optimization 数据…');
      if (ui.routes) ui.routes.innerHTML = '';
      return;
    }
    const p = opt.process_route || {}, s = opt.schedule || {}, w = opt.warehouse_sequence || {};
    const card = (name, big, unit, base, baseUnit, pct, note) => {
      const n = pct == null ? null : Number(pct);
      const pctCls = n != null && n >= 0 ? 'good' : 'warn';
      const pctTxt = n == null || Number.isNaN(n) ? '—' : `${n >= 0 ? '↓' : '↑'}${num(Math.abs(n))}%`;
      return `<div class="tb-opt-card" title="${esc(note || '')}">
        <span class="tb-opt-name">${name}</span>
        <strong>${big}<small>${unit}</small></strong>
        <div class="tb-opt-sub"><small>贪心 ${base}${baseUnit || ''}</small><b class="${pctCls}">${pctTxt}</b></div>
        <em>${esc(note || '—')}</em>
      </div>`;
    };
    const loads = Object.values(p.cnc_loads_min || {}).map(Number).filter(Number.isFinite);
    const loadTxt = loads.length ? `${num(Math.min(...loads), 1)}–${num(Math.max(...loads), 1)}′` : '—';
    ui.opt.innerHTML = `<div class="tb-opt-grid">
      ${card('① 工艺路径', num(p.astar_cost, 1), 'min', num(p.baseline_cost, 1), ' min', p.improvement_pct, `拥堵 ${num(p.astar_congestion_cost, 1)} vs ${num(p.baseline_congestion_cost, 1)}′ · 负载 ${loadTxt}`)}
      ${card('② 生产排程', num(s.astar_makespan_min), 'min', num(s.baseline_makespan_min), ' min', s.improvement_pct, `展开 ${s.astar_stats ? s.astar_stats.expanded : '—'} · 8 工单 / 32 工序`)}
      ${card('③ 出入库 AGV', num(w.astar_total_cost_m, 1), 'm', num(w.baseline_total_cost_m, 1), ' m', w.improvement_pct, `行驶 ${num(w.astar_travel_m, 1)} m · 超期 ${num(w.astar_penalty_m, 1)} m`)}
    </div>`;
    if (ui.routes) {
      const ra = p.astar_routes || {};
      const fam = ['F-A', 'F-B', 'F-C', 'F-D'].map((f) => `<div class="tb-route-cell"><b>${f}</b><span>${esc(String(ra[f] || '—').replace(/->/g, ' → '))}</span></div>`).join('');
      const seq = (s.astar_sequence || []).map((x) => esc(String(x).replace('WO-', ''))).join(' → ');
      ui.routes.innerHTML = `<div class="tb-route-title"><span>A* 工艺路线</span><small>4 产品族 · CNC-01~04</small></div>
        <div class="tb-route-grid">${fam}</div>
        <div class="tb-route-seq" title="${esc((s.astar_sequence || []).join(' → '))}"><span>A* 排程</span><b>${seq || '—'}</b></div>`;
    }
  }

  function renderMachines(s) {
    const list = s.machines || [];
    if (!list.length) { if (ui.machines) ui.machines.innerHTML = offlineTip('等待设备状态…'); return; }
    const loads = list.map((m) => Number(m.load_min) || 0);
    const maxLoad = Math.max(1, ...loads);
    ui.machines.innerHTML = list.map((m) => {
      const off = m.status === 'DISABLED' || m.status === 'OFFLINE' || m.enabled === false;
      const load = Number(m.load_min) || 0;
      const pct = off ? 0 : Math.min(100, load / maxLoad * 100);
      return `<span class="tb-machine ${off ? 'off' : (m.type === 'CMM' ? 'cmm' : 'run')}" title="${esc(m.name)}${off && m.alarm_reason ? ' · ' + esc(m.alarm_reason) : ''} · 基线负荷 ${num(load, 1)} min">
        <i></i><b>${esc(m.id)}</b><small>${off ? '禁用' : '运行'}${m.load_min != null ? ' · ' + num(m.load_min, 0) + '′' : ''}</small>
        <span class="tb-machine-load"><em style="width:${pct.toFixed(0)}%"></em></span></span>`;
    }).join('');
  }

  function renderSensors(s) {
    const sensors = s.sensors || {};
    const ids = Object.keys(sensors);
    if (!ids.length) { if (ui.sensorGrid) ui.sensorGrid.innerHTML = offlineTip('等待 MQTT 遥测…'); return; }
    const mname = { temperature: '温度', vibration: '振动', humidity: '湿度' };
    ui.sensorGrid.innerHTML = ids.slice().sort((a, b) => a.localeCompare(b)).map((id) => {
      const d = sensors[id];
      return `<div class="tb-sensor ${d.exceeded ? 'alarm' : ''}" title="${esc(d.label || id)} · 阈值 ${d.alarm_high} ${esc(d.unit)}${d.fault_injected ? ' · 故障注入窗口' : ''}">
        <span>${esc(d.target_id)} ${mname[d.metric] || esc(d.metric)}</span>
        <strong>${num(d.value, 1)}<small>${esc(d.unit)}</small></strong>
        <em>${d.exceeded ? 'ALARM > ' + d.alarm_high : '阈值 ' + d.alarm_high}</em>
      </div>`;
    }).join('');
  }

  function renderAlarms(s) {
    const alarms = (s.alarms || []).slice().reverse();
    if (!alarms.length) { ui.alarmList.innerHTML = offlineTip('暂无告警，设备运行正常。'); return; }
    ui.alarmList.innerHTML = alarms.slice(0, 4).map((a) => `<div class="tb-alarm ${a.active ? '' : 'resolved'}">
      <b>${esc(a.alarm_id)} · ${esc(a.target_id)} ${esc(a.metric)} ${num(a.value, 2)} ${esc(a.unit)} &gt; ${a.threshold}</b>
      <span>${a.active ? 'ACTIVE' : '已恢复'} · ${esc(a.action)}${a.replan_event_id ? ' → ' + esc(a.replan_event_id) : ''}</span>
    </div>`).join('');
  }

  function renderReplanDetail(s) {
    if (!ui.replanDetail) return;
    const last = s && s.replan && s.replan.last;
    if (!last) {
      ui.replanDetail.innerHTML = offlineTip('当前未触发自动重优化：全部设备可用，基线 A* 方案生效。');
      return;
    }
    const np = s.replan.new_process_summary || {};
    const ns = s.replan.new_schedule_summary || {};
    const routes = np.astar_routes || {};
    const routeTxt = ['F-A', 'F-B', 'F-C', 'F-D'].filter((f) => routes[f]).map((f) => `${f} ${String(routes[f]).replace(/->/g, '→')}`).join(' · ');
    const seq = (ns.astar_sequence || []).map((x) => String(x));
    const affected = String(last.affected_orders || '').split('|').filter(Boolean).join(' / ');
    const saving = Number(last.replan_baseline_greedy_makespan_min) - Number(last.replanned_makespan_min);
    ui.replanDetail.innerHTML = `<div class="tb-replan-box">
      <div class="tb-replan-head"><b>${esc(last.event_id || 'REPLAN')}</b><span class="tb-pill warn">禁用 ${esc(String(last.disabled_machines || '').replace(/\|/g, ' / '))}</span><em>${esc(last.timestamp ? fmtTime(last.timestamp) : '')}</em></div>
      <div class="tb-replan-kv"><span>makespan</span><b>${num(last.old_makespan_min)}′ → ${num(last.replanned_makespan_min)}′</b><small>重排贪心 ${num(last.replan_baseline_greedy_makespan_min)}′ · A* 优 ${num(last.improvement_vs_replan_greedy_pct)}%${Number.isFinite(saving) && saving > 0 ? `（省 ${num(saving)}′）` : ''}</small></div>
      <div class="tb-replan-kv"><span>工艺代价</span><b>${num(last.old_process_cost, 1)}′ → ${num(last.replanned_process_cost, 1)}′</b><small>受影响工单 ${esc(affected || '—')}</small></div>
      <div class="tb-replan-routes"><span>新工艺路线</span><b>${esc(routeTxt || '—')}</b></div>
      <div class="tb-replan-routes"><span>新排程顺序</span><b>${esc(seq.length ? seq.join(' → ') : '—')}</b></div>
    </div>`;
  }

  function refreshCad(force) {
    const now = Date.now();
    if (!force && now - lastCadAt < 3000) return;
    lastCadAt = now;
    fetchJson('/api/cad').then((d) => { cad = d; renderCad(); }).catch(() => { /* keep previous state or loading tip */ });
  }

  function renderCad() {
    if (!ui.cad) return;
    if (!cad || !cad.synced_at) {
      ui.cad.innerHTML = offlineTip('CAD 尚未同步：等待 runtime/cad_sync.json（告警重优化后由 cad_sync.py 生成）。');
      return;
    }
    const disabled = (cad.disabled_machines || []).join(' / ') || '无';
    const statuses = Object.entries(cad.status_by_machine || {}).map(([k, v]) => `${k} ${v === 'DISABLED' ? '禁用' : '运行'}`).join(' · ');
    ui.cad.innerHTML = `<div class="tb-cad-box">
      <div class="tb-cad-head"><span class="tb-cad-dot"></span><b>CAD 已同步</b><em>${esc(fmtTime(cad.synced_at))} · seq ${esc(cad.state_sequence != null ? cad.state_sequence : '—')}</em></div>
      <div class="tb-cad-grid">
        <div><span>同步块数</span><b>${esc(cad.blocks_synced != null ? cad.blocks_synced : '—')}</b></div>
        <div><span>禁用设备</span><b>${esc(disabled)}</b></div>
        <div><span>运行阶段</span><b>${esc(cad.phase || '—')}</b></div>
      </div>
      <p class="tb-cad-line">设备图层：${esc(statuses || '—')}</p>
      <p class="tb-cad-line">DXF <code>${esc(cad.live_dxf || '—')}</code> · 预览 <code>${esc(cad.preview_png || '—')}</code></p>
      <p class="tb-cad-line dim">${esc(cad.engine || '')}${cad.autocad ? ' · AutoCAD ' + esc(cad.autocad) : ''}</p>
    </div>`;
  }

  /* ---------- existing HUD KPI takeover ---------- */
  function setKpiLabel(id, text) {
    const el = document.getElementById(id);
    const card = el && el.closest('.kpi');
    const label = card && card.querySelector('span');
    if (label) label.textContent = text;
  }
  function setOeeRow(index, label, pct) {
    const rows = document.querySelectorAll('.oee-side .oee-row');
    const row = rows[index]; if (!row) return;
    const sp = row.querySelector('span'), b = row.querySelector('b'), bar = row.querySelector('em');
    if (sp) sp.textContent = label;
    if (b) b.textContent = pct.toFixed(1) + '%';
    if (bar) bar.style.width = Math.max(0, Math.min(100, pct)).toFixed(1) + '%';
  }
  function estimatedEnergy() {
    const loads = opt && opt.process_route && opt.process_route.cnc_loads_min;
    if (!loads) return null;
    const totalMin = Object.values(loads).reduce((a, b) => a + Number(b || 0), 0);
    return totalMin * 7.5 / 60; // 7.5 kW average installed CNC power
  }
  function applyKpis() {
    if (!online || !state || !state.kpis) return;
    const k = state.kpis;
    const totalSensors = (state.factory && state.factory.sensor_count) || 13;
    const machines = state.machines || [];
    const running = machines.filter((m) => m.status !== 'DISABLED' && m.status !== 'OFFLINE' && m.enabled !== false).length;
    const availability = machines.length ? running / machines.length * 100 : 0;
    const sensorRate = totalSensors ? (k.sensors_online || 0) / totalSensors * 100 : 0;
    const progress = Math.min(100, (k.telemetry_rows || 0) / 312 * 100);
    const energy = estimatedEnergy();
    const kOut = document.getElementById('kpiOutput');
    const kY = document.getElementById('kpiYield');
    const kE = document.getElementById('kpiEnergy');
    const kW = document.getElementById('kpiWip');
    if (kOut) { setKpiLabel('kpiOutput', '计划产量'); kOut.innerHTML = `${k.pieces != null ? k.pieces : '—'}<small>件</small>`; }
    if (kY) { setKpiLabel('kpiYield', '传感在线率'); kY.innerHTML = `${sensorRate.toFixed(1)}<small>%</small>`; }
    if (kE) { setKpiLabel('kpiEnergy', '计划 CNC 能耗'); kE.innerHTML = `${energy != null ? energy.toFixed(1) : '—'}<small>kWh</small>`; }
    if (kW) { setKpiLabel('kpiWip', '在制工单'); kW.innerHTML = `${k.orders != null ? k.orders : '—'}<small>单</small>`; }
    const oee = document.getElementById('oeeValue');
    const ring = document.getElementById('oeeRing');
    if (oee) oee.textContent = availability.toFixed(1);
    if (ring) ring.style.setProperty('--v', availability.toFixed(1));
    const ringSmall = document.querySelector('#oeeRing .oee-center small');
    if (ringSmall) ringSmall.textContent = '可用率';
    setOeeRow(0, '设备可用率', availability);
    setOeeRow(1, '传感在线率', sensorRate);
    setOeeRow(2, '遥测完成度', progress);
    const note = document.querySelector('.oee-note');
    if (note) note.innerHTML = '<span class="up">LIVE</span> 实时数据来自运行时 state.json';
  }
  function resetHudLabels() {
    setKpiLabel('kpiOutput', '今日产量');
    setKpiLabel('kpiYield', '一次良率');
    setKpiLabel('kpiEnergy', '单位能耗');
    setKpiLabel('kpiWip', '在制品');
    const ringSmall = document.querySelector('#oeeRing .oee-center small');
    if (ringSmall) ringSmall.textContent = 'OEE';
    // restore oee side labels for offline demo; values continue to be driven by app.js demo loop
    setOeeRow(0, '时间开动率', 92.1);
    setOeeRow(1, '性能开动率', 95.6);
    setOeeRow(2, '质量合格率', 99.2);
    const note = document.querySelector('.oee-note');
    if (note) note.innerHTML = '<span class="up">↗ 2.6%</span> 较昨日提升';
  }

  function boot() {
    if (!document.body) return;
    inject();
    // app.js updateLiveKPIs() calls this hook while __twinLive is true
    window.__twinUpdateKpis = applyKpis;
    probe();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();

  window.__Capstone3Bridge = {
    probe, getState: () => state, getOptimization: () => opt, getCad: () => cad,
    isOnline: () => online, api: API, togglePanel,
  };
})();
