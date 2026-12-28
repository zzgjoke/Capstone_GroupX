/* ============================================================
   NEXUS GEARWORKS · 模块 05 · 能耗分析 (energy)
   ------------------------------------------------------------
   · 独立运行：直接打开 modules/energy/index.html
   · 合并运行：由根目录 index.html 与 core/nexus-modules.js 加载
   ============================================================ */
(function () {
  'use strict';

  var ICON = '<svg viewBox="0 0 24 24"><path d="m13 2-9 12h7l-1 8 9-12h-7l1-8Z"/></svg>';

  var PANEL_HTML = `<div class="view-kpi-grid">
  <div class="vstat"><span>今日总耗电</span><strong>47,674<small>kWh</small></strong><em class="vdown">−4.1%</em></div>
  <div class="vstat"><span>单位能耗</span><strong id="eUnit">3.82<small>kWh/件</small></strong><em class="vdown">优于基准</em></div>
  <div class="vstat"><span>峰值负荷</span><strong>1,286<small>kW</small></strong><em class="vwarn">14:20 出现</em></div>
  <div class="vstat"><span>碳排放</span><strong>27.2<small>tCO₂</small></strong><em class="vdown">−1.1 t</em></div>
</div>
<div class="energy-hero" id="energyHero"></div>
<div class="subhead"><span>分项能耗占比</span><span class="subhead-live">kWh · 今日</span></div>
<div class="energy-list" id="energyList"></div>
<div class="subhead"><span>节能措施</span><span class="subhead-live">进行中 3 项</span></div>
<div class="energy-tips" id="energyTips"></div>`;

  /* 模块自有数据：分项能耗、24 小时负荷、节能措施 */
  var ENERGY_TOTAL_KWH = 47674;
  var ENERGY = [
    { name: '热处理工序', kwh: 16209, pct: 34 },
    { name: '齿轮加工', kwh: 11442, pct: 24 },
    { name: '精密磨削', kwh: 8105, pct: 17 },
    { name: '总成装配', kwh: 4291, pct: 9 },
    { name: '原料与仓储', kwh: 3814, pct: 8 },
    { name: '公用工程', kwh: 3813, pct: 8 }
  ];
  var HOURLY_BARS = [38, 30, 28, 42, 55, 68, 74, 88, 82, 77, 70, 58];
  var TIPS = [
    ['热处理炉余热回收', '预计年节约 38,000 kWh', '进行中'],
    ['磨齿机主轴变频改造', '预计年节约 12,500 kWh', '实施中'],
    ['空压站群控与管网检漏', '预计年节约 9,800 kWh', '评估中']
  ];

  var state = { els: null };

  function cache(root) {
    return {
      eUnit: root.querySelector('#eUnit'),
      energyHero: root.querySelector('#energyHero'),
      energyList: root.querySelector('#energyList'),
      energyTips: root.querySelector('#energyTips')
    };
  }

  function render(root, host) {
    var els = state.els || (state.els = cache(root));
    var esc = host.escHtml;
    if (els.eUnit) els.eUnit.innerHTML = host.getEnergyValue().toFixed(2) + '<small>kWh/件</small>';
    if (els.energyHero) {
      els.energyHero.innerHTML = '<div class="energy-top"><div><span>今日累计用电</span><strong>' + host.formatNumber(ENERGY_TOTAL_KWH) + ' <small>kWh</small></strong></div>'
        + '<span class="up-pill">−4.1%</span></div>'
        + '<div class="energy-bars">' + HOURLY_BARS.map(function (h) { return '<i><em style="height:' + h + '%"></em></i>'; }).join('') + '</div>'
        + '<div class="energy-axis"><span>00:00</span><span>12:00</span><span>24:00</span></div>';
    }
    if (els.energyList) {
      els.energyList.innerHTML = ENERGY.map(function (e) {
        return '<div class="energy-row">'
          + '<div class="energy-row-head"><span>' + esc(e.name) + '</span><em>' + e.kwh.toLocaleString('en-US') + ' kWh</em><b>' + e.pct + '%</b></div>'
          + '<i class="vbar"><em style="width:' + e.pct * 2.4 + '%"></em></i>'
          + '</div>';
      }).join('');
    }
    if (els.energyTips) {
      els.energyTips.innerHTML = TIPS.map(function (t) {
        return '<div class="energy-tip"><span class="tip-dot"></span>'
          + '<div><strong>' + esc(t[0]) + '</strong><small>' + esc(t[1]) + '</small></div>'
          + '<em>' + esc(t[2]) + '</em></div>';
      }).join('');
    }
  }

  /* 实时刷新：单位能耗随内核 live 节拍更新 */
  function live(root, host) {
    var els = state.els;
    if (els && els.eUnit) els.eUnit.innerHTML = host.getEnergyValue().toFixed(2) + '<small>kWh/件</small>';
  }

  function activate(root, host, source) {
    if (source !== 'rail') return;
    host.stopTour(false);
    host.selectStation(3, { beep: true });
    host.showToast('已聚焦热处理能耗节点 · OP-40');
  }

  window.NexusModules.register({
    id: 'energy',
    order: 5,
    tab: '能耗',
    railLabel: '能耗',
    railAria: '能耗分析',
    icon: ICON,
    meta: {
      eyebrow: 'ENERGY & CARBON',
      title: '能耗分析',
      kicker: 'ENERGY & CARBON MONITOR',
      heading: '能耗与碳排监测',
      subline: '分项计量 <span>→</span> 峰值负荷 <span>→</span> 单位能耗 <span>→</span> 节能降碳'
    },
    panelHtml: PANEL_HTML,
    mount: function (root) { state.els = cache(root); },
    render: render,
    live: live,
    activate: activate
  });
})();
