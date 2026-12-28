/* ============================================================
   NEXUS GEARWORKS · 模块 01 · 全厂总览 (overview)
   ------------------------------------------------------------
   · 独立运行：直接打开 modules/overview/index.html
   · 合并运行：由根目录 index.html 与 core/nexus-modules.js 加载
   · 依赖共享内核 app.js 通过 ctx(host) 提供的场景、数据与动作
   ============================================================ */
(function () {
  'use strict';

  var ICON = '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>';

  /* 模块面板 HTML 片段（由内核挂载为 [data-pane="overview"]） */
  var PANEL_HTML = `<div class="view-kpi-grid">
  <div class="vstat"><span>在线工位</span><strong>8<small>/8</small></strong><em class="vok">全部在线</em></div>
  <div class="vstat"><span>设备健康均值</span><strong>94.4<small>%</small></strong><em class="vwarn">2 项预警</em></div>
  <div class="vstat"><span>计划达成</span><strong id="ovPlan">73.0%</strong><em class="vok">今日 660 台</em></div>
  <div class="vstat"><span>单位能耗</span><strong id="ovEnergy">3.82<small>kWh/件</small></strong><em class="vdown">−4.1%</em></div>
</div>

<div class="subhead"><span>工位实时矩阵</span><span class="subhead-live"><i></i>点击聚焦</span></div>
<div class="station-matrix" id="overviewMatrix"></div>

<div class="order-card">
  <div class="order-top">
    <span class="order-code">ORD-2026-1207</span>
    <span class="order-priority">P1 · 加急</span>
  </div>
  <div class="order-name">GBX-2407 精密齿轮减速箱</div>
  <button class="order-design-btn" id="orderDesignBtn">
    <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="m12 3 1 2.2 2.4-.4.5 2.4 2.1 1.1-1 2.2 1 2.2-2.1 1.1-.5 2.4-2.4-.4-1 2.2-1-2.2-2.4.4-.5-2.4-2.1-1.1 1-2.2-1-2.2 2.1-1.1.5-2.4 2.4.4L12 3Z"/></svg>
    齿轮箱参数化设计
    <span>打开设计器 →</span>
  </button>
  <button class="order-design-btn ft-order-btn" id="orderFastenerBtn">
    <svg viewBox="0 0 24 24"><path d="m12 2.8 8 4.6v9.2l-8 4.6-8-4.6V7.4l8-4.6Z"/><circle cx="12" cy="12" r="3.4"/></svg>
    紧固件参数化设计
    <span>6 类标准件 →</span>
  </button>
  <div class="order-info">
    <div><span>计划数量</span><strong>660 <small>台</small></strong></div>
    <div><span>已完成</span><strong>482 <small>台</small></strong></div>
    <div><span>交付时间</span><strong>今日 18:00</strong></div>
  </div>
  <div class="order-progress">
    <div><span>订单进度</span><b id="orderPct">73.0%</b></div>
    <i><em id="orderBar" style="width:73%"></em></i>
  </div>
</div>

<div class="station-card">
  <div class="station-head">
    <div>
      <span class="eyebrow">SELECTED WORKSTATION</span>
      <h3 id="stationName">总成装配</h3>
    </div>
    <span class="station-status" id="stationStatus"><i></i>装配中</span>
  </div>
  <div class="station-meta">
    <span id="stationCode">OP-60</span>
    <span>节拍 <b id="stationCycle">100s</b></span>
    <span>负载 <b id="stationLoad">92%</b></span>
  </div>
  <p class="station-desc" id="stationDesc">齿轮、轴系、轴承与箱体在双轴拧紧单元完成总装，节拍 100 s，为全线当前瓶颈。</p>
  <div class="station-metrics" id="stationMetrics"></div>
  <div class="station-foot">
    <span>设备综合效率</span>
    <i><em id="stationHealthBar" style="width:94%"></em></i>
    <b id="stationHealth">94%</b>
  </div>
</div>

<div class="subhead"><span>实时事件流</span><span class="subhead-live"><i></i>LIVE</span></div>
<div class="log-list" id="logList">
  <div class="log-item"><span class="log-time">14:31:02</span><span class="log-dot cyan"></span><p><b>OP-60</b> 第 482 台减速箱完成扭矩校验</p></div>
  <div class="log-item"><span class="log-time">14:30:48</span><span class="log-dot green"></span><p><b>QC-01</b> 齿轮测量中心数据已上传 MES</p></div>
  <div class="log-item"><span class="log-time">14:30:21</span><span class="log-dot amber"></span><p><b>HT-01</b> 2# 炉温偏差已自动补偿</p></div>
</div>`;

  var LOG_TEMPLATES = [
    ['QC-01', '第 {n} 台减速箱齿轮测量数据已上传', 'green'],
    ['OP-30', 'CNC-02 完成刀具寿命预警自检', 'cyan'],
    ['AGV-04', '原料配送任务已完成，返回待命点', 'amber'],
    ['OP-50', '砂轮修整完成，补偿量 0.012 mm', 'green'],
    ['OP-60', '装配机器人拧紧曲线判定通过', 'cyan'],
    ['WMS', '成品库位 FG-A-12 入库完成', 'green'],
    ['HT-01', '炉温曲线回归工艺窗口', 'amber'],
    ['MES', '订单 ORD-2026-1207 同步节拍正常', 'cyan']
  ];

  var state = { els: null, orderDone: 482, logCounter: 484, timers: [] };

  function cache(root) {
    return {
      matrix: root.querySelector('#overviewMatrix'),
      ovPlan: root.querySelector('#ovPlan'),
      ovEnergy: root.querySelector('#ovEnergy'),
      orderDesignBtn: root.querySelector('#orderDesignBtn'),
      orderFastenerBtn: root.querySelector('#orderFastenerBtn'),
      orderPct: root.querySelector('#orderPct'),
      orderBar: root.querySelector('#orderBar'),
      logList: root.querySelector('#logList'),
      stationName: root.querySelector('#stationName'),
      stationStatus: root.querySelector('#stationStatus'),
      stationCode: root.querySelector('#stationCode'),
      stationCycle: root.querySelector('#stationCycle'),
      stationLoad: root.querySelector('#stationLoad'),
      stationDesc: root.querySelector('#stationDesc'),
      stationMetrics: root.querySelector('#stationMetrics'),
      stationHealthBar: root.querySelector('#stationHealthBar'),
      stationHealth: root.querySelector('#stationHealth')
    };
  }

  function updateOrder() {
    if (state.orderDone < 520) state.orderDone += 1;
    var pct = (state.orderDone / 660 * 100).toFixed(1);
    var els = state.els;
    if (!els) return;
    if (els.orderPct) els.orderPct.textContent = pct + '%';
    if (els.orderBar) els.orderBar.style.width = pct + '%';
    if (els.ovPlan) els.ovPlan.textContent = pct + '%';
  }

  function pushLog() {
    var els = state.els;
    if (!els || !els.logList) return;
    var item = LOG_TEMPLATES[Math.floor(Math.random() * LOG_TEMPLATES.length)];
    var now = new Date();
    var pad = function (v) { return String(v).padStart(2, '0'); };
    var time = pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds());
    var row = document.createElement('div');
    row.className = 'log-item';
    row.innerHTML = '<span class="log-time">' + time + '</span>' +
      '<span class="log-dot ' + item[2] + '"></span>' +
      '<p><b>' + item[0] + '</b> ' + item[1].replace('{n}', state.logCounter++) + '</p>';
    els.logList.insertBefore(row, els.logList.firstChild);
    while (els.logList.children.length > 3) els.logList.removeChild(els.logList.lastChild);
  }

  /* 生命周期：mount → render → (station / live / activate) */
  function mount(root, host) {
    var els = cache(root);
    state.els = els;
    if (els.orderDesignBtn) els.orderDesignBtn.addEventListener('click', function () { host.openDesigner(); });
    if (els.orderFastenerBtn) els.orderFastenerBtn.addEventListener('click', function () { host.openFastener(); });
    state.timers.push(setInterval(updateOrder, 14000));
    state.timers.push(setInterval(pushLog, 7000));
  }

  function render(root, host) {
    var els = state.els || (state.els = cache(root));
    var stations = host.data.stations;
    if (els.matrix) {
      els.matrix.innerHTML = stations.map(function (s, i) {
        var load = host.stationLoadPct(s);
        var warn = s.statusType === 'warn' || s.health < 90;
        return '<button type="button" class="mx-cell' + (warn ? ' warn' : '') + '" data-station-index="' + i + '"'
          + ' title="' + host.escHtml(s.code + ' ' + s.name + ' · 负载 ' + load + '% · 健康 ' + s.health + '%') + '">'
          + '<span class="mx-code">' + host.escHtml(s.code) + '</span>'
          + '<strong>' + host.escHtml(s.name) + '</strong>'
          + '<i class="mx-bar"><em style="width:' + load + '%"></em></i>'
          + '<small>' + load + '% · ' + s.health + '</small>'
          + '</button>';
      }).join('');
    }
    if (els.ovPlan) els.ovPlan.textContent = (state.orderDone / 660 * 100).toFixed(1) + '%';
    if (els.ovEnergy) els.ovEnergy.innerHTML = host.getEnergyValue().toFixed(2) + '<small>kWh/件</small>';
  }

  function live(root, host) {
    var els = state.els;
    if (els && els.ovEnergy) els.ovEnergy.innerHTML = host.getEnergyValue().toFixed(2) + '<small>kWh/件</small>';
  }

  /* 选中工位时刷新「SELECTED WORKSTATION」卡片 */
  function station(root, host, s) {
    var els = state.els;
    if (!els) return;
    els.stationName.textContent = s.name;
    var statusClass = s.statusType === 'warn' ? ' warn' : (s.statusType === 'wait' ? ' wait' : '');
    els.stationStatus.className = 'station-status' + statusClass;
    els.stationStatus.innerHTML = '<i></i>' + s.status;
    els.stationCode.textContent = s.code;
    els.stationCycle.textContent = s.cycle;
    els.stationLoad.textContent = s.load;
    els.stationDesc.textContent = s.desc;
    els.stationMetrics.innerHTML = s.metrics.map(function (m) {
      return '<div class="station-metric"><span>' + m[0] + '</span><strong>' + m[1] + '</strong></div>';
    }).join('');
    els.stationHealth.textContent = s.health + '%';
    els.stationHealthBar.style.width = s.health + '%';
    els.stationHealthBar.style.background = s.health < 90 ? 'var(--amber)' : 'var(--green)';
  }

  function activate(root, host, source) {
    if (source !== 'rail') return;
    host.stopTour(false);
    host.overviewCamera();
    host.showToast('已复位至全厂总览视角');
  }

  window.NexusModules.register({
    id: 'overview',
    order: 1,
    tab: '总览',
    railLabel: '总览',
    railAria: '全厂总览',
    icon: ICON,
    meta: {
      eyebrow: 'PLANT OVERVIEW',
      title: '全厂总览',
      kicker: 'REAL-TIME DIGITAL TWIN',
      heading: '全厂实时态势',
      subline: '原料车间 <span>→</span> 齿轮加工 <span>→</span> 总装检测 <span>→</span> 成品车间'
    },
    panelHtml: PANEL_HTML,
    mount: mount,
    render: render,
    live: live,
    station: station,
    activate: activate
  });
})();
