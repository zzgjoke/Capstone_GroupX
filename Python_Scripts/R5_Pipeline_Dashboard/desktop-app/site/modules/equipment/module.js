/* ============================================================
   NEXUS GEARWORKS · 模块 03 · 设备管理 (equipment)
   ------------------------------------------------------------
   · 独立运行：直接打开 modules/equipment/index.html
   · 合并运行：由根目录 index.html 与 core/nexus-modules.js 加载
   ============================================================ */
(function () {
  'use strict';

  var ICON = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 1.7 1.7 0 0 0-.4 1.1V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 8.6 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1 1.7 1.7 0 0 0-1.1-.4H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 8.6a1.7 1.7 0 0 0-.34-1.88l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-.6 1.7 1.7 0 0 0 .4-1.1V3a2 2 0 1 1 4 0v.1A1.7 1.7 0 0 0 15.4 4.6a1.7 1.7 0 0 0 1.88-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.2.36.51.7 1 .9.3.1.6.1 1 .1h.1a2 2 0 1 1 0 4H21a1.7 1.7 0 0 0-1.6 1Z"/></svg>';

  var PANEL_HTML = `<div class="view-kpi-grid">
  <div class="vstat"><span>设备在线</span><strong>26<small>/26</small></strong><em class="vok">在线率 100%</em></div>
  <div class="vstat"><span>平均健康</span><strong>94.3<small>%</small></strong><em class="vok">整体稳定</em></div>
  <div class="vstat"><span>平均负载</span><strong>68.8<small>%</small></strong><em class="vok">负荷均衡</em></div>
  <div class="vstat"><span>预测维护</span><strong>3<small>项</small></strong><em class="vwarn">30 天内</em></div>
</div>
<div class="subhead"><span>关键设备清单</span><span class="subhead-live">点击定位工位</span></div>
<div class="equip-list" id="equipmentList"></div>
<div class="equip-note" id="equipmentNote"></div>`;

  /* 模块自有数据：8 组关键设备清单 */
  var EQUIPMENT = [
    { code: 'WH-01', name: '原料立体库', sub: 'RACK-01 / AGV-04' },
    { code: 'OP-20', name: '带锯下料与中频锻造', sub: 'SAW-01 / IF-02' },
    { code: 'OP-30', name: '数控滚齿机群', sub: 'CNC-01 / CNC-02 / CNC-03' },
    { code: 'OP-40', name: '渗碳淬火生产线', sub: 'HT-01 / HT-02' },
    { code: 'OP-50', name: '蜗杆砂轮磨齿机', sub: 'GR-02 / GR-03' },
    { code: 'OP-60', name: '总装与拧紧单元', sub: 'RB-06 / TN-06' },
    { code: 'QC-01', name: '齿轮测量中心', sub: 'QC-01 / CMM-01' },
    { code: 'FG-01', name: '成品码垛与仓储', sub: 'PL-08 / FG-01' }
  ];

  var state = { els: null };

  function cache(root) {
    return {
      equipmentList: root.querySelector('#equipmentList'),
      equipmentNote: root.querySelector('#equipmentNote')
    };
  }

  function render(root, host) {
    var els = state.els || (state.els = cache(root));
    var stations = host.data.stations;
    var esc = host.escHtml;
    if (els.equipmentList) {
      els.equipmentList.innerHTML = stations.map(function (s, i) {
        var eq = EQUIPMENT[i] || { name: s.name, sub: s.code };
        var warn = s.health < 90;
        return '<button type="button" class="vrow equip-row' + (warn ? ' warn' : '') + '" data-station-index="' + i + '">'
          + '<span class="vrow-main"><b class="vrow-code">' + esc(eq.code) + '</b><strong>' + esc(eq.name) + '</strong>'
          + '<em>' + s.health + '%</em></span>'
          + '<small class="equip-sub">' + esc(eq.sub) + ' · 负载 ' + host.stationLoadPct(s) + '%</small>'
          + '<i class="vbar' + (warn ? ' warn' : '') + '"><em style="width:' + s.health + '%"></em></i>'
          + '</button>';
      }).join('');
    }
    if (els.equipmentNote) {
      els.equipmentNote.innerHTML = '<i></i><span>在线 26 / 26 台 · 预测性维护 3 项：HT-01 烧嘴检查、CNC-03 主轴振动趋势、GR-02 砂轮修整器保养</span>';
    }
  }

  function activate(root, host, source) {
    if (source !== 'rail') return;
    host.stopTour(false);
    host.selectStation(2, { beep: true });
    host.showToast('已聚焦齿轮加工设备群 · CNC-01 / CNC-02');
  }

  window.NexusModules.register({
    id: 'equipment',
    order: 3,
    tab: '设备',
    railLabel: '设备',
    railAria: '设备状态',
    icon: ICON,
    meta: {
      eyebrow: 'EQUIPMENT HEALTH',
      title: '设备管理',
      kicker: 'CONNECTED ASSET FLEET',
      heading: '设备群健康态势',
      subline: '26 台关键设备 <span>→</span> 实时状态 <span>→</span> 健康评估 <span>→</span> 预测维护'
    },
    panelHtml: PANEL_HTML,
    mount: function (root) { state.els = cache(root); },
    render: render,
    activate: activate
  });
})();
