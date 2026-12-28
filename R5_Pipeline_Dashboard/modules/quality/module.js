/* ============================================================
   NEXUS GEARWORKS · 模块 04 · 质量管理 (quality)
   ------------------------------------------------------------
   · 独立运行：直接打开 modules/quality/index.html
   · 合并运行：由根目录 index.html 与 core/nexus-modules.js 加载
   · 质检门数据来自 PROCESS_ROUTE（与工艺路线同源）
   ============================================================ */
(function () {
  'use strict';

  var ICON = '<svg viewBox="0 0 24 24"><path d="M12 3 4 6v6c0 5 3.4 8.3 8 9 4.6-.7 8-4 8-9V6l-8-3Z"/><path d="m8.5 12 2.2 2.2 4.8-5"/></svg>';

  var PANEL_HTML = `<div class="view-kpi-grid">
  <div class="vstat"><span>一次合格率</span><strong id="qFpy">99.2<small>%</small></strong><em class="vok">↗ +0.3%</em></div>
  <div class="vstat"><span>过程能力</span><strong>1.53<small>Cpk</small></strong><em class="vok">≥ 1.33</em></div>
  <div class="vstat"><span>今日不良</span><strong>98<small>件</small></strong><em class="vdown">−0.3%</em></div>
  <div class="vstat"><span>追溯覆盖</span><strong>100<small>%</small></strong><em class="vok">全流程</em></div>
</div>

<div class="quality-card">
  <div class="quality-head">
    <div><span>一次合格率趋势</span><strong>99.2<small>%</small></strong></div>
    <span class="up-pill">↗ 0.3%</span>
  </div>
  <svg class="sparkline" viewBox="0 0 320 74" preserveAspectRatio="none" aria-label="合格率趋势图">
    <defs>
      <linearGradient id="qAreaGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#43e08b" stop-opacity=".28"/>
        <stop offset="100%" stop-color="#43e08b" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="qLineGrad" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#45f0ff"/>
        <stop offset="100%" stop-color="#43e08b"/>
      </linearGradient>
    </defs>
    <line x1="0" y1="18" x2="320" y2="18" class="grid-line"/>
    <line x1="0" y1="44" x2="320" y2="44" class="grid-line"/>
    <path d="M0 52 L32 46 L64 49 L96 38 L128 41 L160 32 L192 34 L224 25 L256 29 L288 19 L320 22 L320 74 L0 74 Z" fill="url(#qAreaGrad)"/>
    <path d="M0 52 L32 46 L64 49 L96 38 L128 41 L160 32 L192 34 L224 25 L256 29 L288 19 L320 22" fill="none" stroke="url(#qLineGrad)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="288" cy="19" r="3.4" fill="#43e08b" class="spark-dot"/>
  </svg>
  <div class="quality-axis"><span>08:00</span><span>11:00</span><span>14:00</span><span>17:00</span></div>
</div>

<div class="subhead"><span>缺陷类型分布</span><span class="subhead-live">今日 · 98 件</span></div>
<div class="defect-list" id="qualityDefects"></div>
<div class="subhead"><span>质量门与检测节点</span><span class="subhead-live">点击定位</span></div>
<div class="gate-list" id="qualityGates"></div>`;

  /* 模块自有数据：今日缺陷类型 Pareto 分布 */
  var DEFECTS = [
    { name: '齿面粗糙度超差', count: 34, pct: 35 },
    { name: '齿距累积偏差', count: 26, pct: 26 },
    { name: '热处理变形', count: 18, pct: 18 },
    { name: '装配扭矩偏差', count: 12, pct: 12 },
    { name: '外观与清洁度', count: 8, pct: 9 }
  ];

  var state = { els: null };

  function cache(root) {
    return {
      qFpy: root.querySelector('#qFpy'),
      qualityDefects: root.querySelector('#qualityDefects'),
      qualityGates: root.querySelector('#qualityGates')
    };
  }

  function render(root, host) {
    var els = state.els || (state.els = cache(root));
    var D = host.data;
    var stations = D.stations;
    var R = D.PROCESS_ROUTE;
    var esc = host.escHtml;
    if (els.qFpy) els.qFpy.innerHTML = host.getYieldValue().toFixed(1) + '<small>%</small>';

    if (els.qualityDefects) {
      els.qualityDefects.innerHTML = DEFECTS.map(function (d) {
        return '<div class="defect-row">'
          + '<div class="defect-head"><span>' + esc(d.name) + '</span><em>' + d.count + ' 件 · ' + d.pct + '%</em></div>'
          + '<i class="vbar"><em style="width:' + d.pct + '%"></em></i>'
          + '</div>';
      }).join('');
    }

    if (els.qualityGates) {
      els.qualityGates.innerHTML = R.map(function (r, i) {
        var s = stations[i];
        return '<button type="button" class="vrow gate-row" data-station-index="' + i + '">'
          + '<span class="vrow-main"><b class="vrow-code">' + esc(s.code) + '</b><strong>' + esc(r.gate) + '</strong>'
          + '<em>' + r.gatePct.toFixed(1) + '%</em></span>'
          + '<small class="equip-sub">' + esc(s.name + ' · 一次放行率') + '</small>'
          + '<i class="vbar ok"><em style="width:' + r.gatePct + '%"></em></i>'
          + '</button>';
      }).join('');
    }
  }

  /* 实时刷新：一次合格率随内核 live 节拍更新 */
  function live(root, host) {
    var els = state.els;
    if (els && els.qFpy) els.qFpy.innerHTML = host.getYieldValue().toFixed(1) + '<small>%</small>';
  }

  function activate(root, host, source) {
    if (source !== 'rail') return;
    host.stopTour(false);
    host.selectStation(6, { beep: true });
    host.showToast('已聚焦在线检测工位 · QC-01');
  }

  window.NexusModules.register({
    id: 'quality',
    order: 4,
    tab: '质量',
    railLabel: '质量',
    railAria: '质量检测',
    icon: ICON,
    meta: {
      eyebrow: 'QUALITY ASSURANCE',
      title: '质量管理',
      kicker: 'ZERO-DEFECT TRACEABILITY',
      heading: '全流程质量管控',
      subline: '来料检验 <span>→</span> 过程控制 <span>→</span> 在线检测 <span>→</span> 全生命周期追溯'
    },
    panelHtml: PANEL_HTML,
    mount: function (root) { state.els = cache(root); },
    render: render,
    live: live,
    activate: activate
  });
})();
