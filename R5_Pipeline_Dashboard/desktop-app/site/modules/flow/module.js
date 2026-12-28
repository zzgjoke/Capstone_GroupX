/* ============================================================
   NEXUS GEARWORKS · 模块 02 · 流程分析 (flow)
   ------------------------------------------------------------
   · 独立运行：直接打开 modules/flow/index.html
   · 合并运行：由根目录 index.html 与 core/nexus-modules.js 加载
   · 所有 KPI 均由 PROCESS_ROUTE / ROUTE_ANALYSIS 动态推导
   ============================================================ */
(function () {
  'use strict';

  var ICON = '<svg viewBox="0 0 24 24"><circle cx="5" cy="6" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><path d="M7 6h10M6 8l5 8M18 8l-5 8"/></svg>';

  var PANEL_HTML = `<div class="view-kpi-grid">
  <div class="vstat"><span>流程平衡率</span><strong id="flowBalance">88.0<small>%</small></strong><em class="vok" id="flowBalanceNote">均值 88.0 s · 损失 12.0%</em></div>
  <div class="vstat"><span>瓶颈节拍</span><strong id="flowTakt">100<small>s</small></strong><em class="vwarn" id="flowTaktNote">OP-60 总成装配</em></div>
  <div class="vstat"><span>在制品</span><strong id="flowWip">326<small>件</small></strong><em class="vok" id="flowWipNote">8 工位标准在制</em></div>
  <div class="vstat"><span>今日流转</span><strong id="flowThroughput">12,480<small>件</small></strong><em class="vok" id="flowThroughputNote">线节拍 100 s · 产能 864 台/日</em></div>
</div>
<div class="route-facts" id="flowFacts">
  <div><span>端到端前置时间</span><b id="flowLead">12 min 29 s</b></div>
  <div><span>单件加工节拍合计</span><b id="flowTotalTakt">704 s</b></div>
  <div><span>工序间转运合计</span><b id="flowTransfer">45 s</b></div>
  <div><span>订单需求节拍</span><b id="flowDemand">130.9 s</b></div>
  <div><span>瓶颈产能余量</span><b id="flowMargin">+30.9%</b></div>
</div>
<div class="route-note" id="flowRouteLine">原料入库 → 下料锻坯 → 齿轮加工 → 热处理 → 精密磨削 → 总成装配 → 在线检测 → 成品入库 · 平滑度指数 39.3 s</div>
<div class="bottleneck-card" id="flowBottleneck"></div>
<div class="subhead"><span>端到端管线介质</span><span class="subhead-live"><i></i><span id="flowKeeps">5 介质 · 22 条支路</span></span></div>
<div class="pipe-list" id="flowPipes"></div>
<div class="subhead"><span>工艺路线 · 节拍 / 负载 / 转运</span><span class="subhead-live">点击定位工位</span></div>
<div class="flow-list" id="flowList"></div>`;

  var state = { els: null };

  function cache(root) {
    return {
      flowBalance: root.querySelector('#flowBalance'),
      flowBalanceNote: root.querySelector('#flowBalanceNote'),
      flowTakt: root.querySelector('#flowTakt'),
      flowTaktNote: root.querySelector('#flowTaktNote'),
      flowWip: root.querySelector('#flowWip'),
      flowWipNote: root.querySelector('#flowWipNote'),
      flowThroughput: root.querySelector('#flowThroughput'),
      flowThroughputNote: root.querySelector('#flowThroughputNote'),
      flowLead: root.querySelector('#flowLead'),
      flowTotalTakt: root.querySelector('#flowTotalTakt'),
      flowTransfer: root.querySelector('#flowTransfer'),
      flowDemand: root.querySelector('#flowDemand'),
      flowMargin: root.querySelector('#flowMargin'),
      flowKeeps: root.querySelector('#flowKeeps'),
      flowPipes: root.querySelector('#flowPipes'),
      flowRouteLine: root.querySelector('#flowRouteLine'),
      flowBottleneck: root.querySelector('#flowBottleneck'),
      flowList: root.querySelector('#flowList')
    };
  }

  function bindPipeRows(host, A) {
    var els = state.els;
    if (!els || !els.flowPipes) return;
    var D = host.data;
    Array.prototype.forEach.call(els.flowPipes.querySelectorAll('.pipe-row'), function (row) {
      var key = row.dataset.pipe;
      var m = D.PIPE_MEDIA_BY_KEY[key];
      if (!m) return;
      var used = (A.taps[key] || []).map(function (i) {
        return D.stations[i].code + ' ' + D.stations[i].name;
      }).join(' / ');
      row.addEventListener('mouseenter', function () { host.highlightPipe(key); });
      row.addEventListener('mouseleave', function () { host.clearPipeHighlight(); });
      row.addEventListener('click', function () {
        host.highlightPipe(key);
        host.showToast(m.name + ' · ' + m.spec + ' · 支路：' + used, 2800);
      });
    });
  }

  function render(root, host) {
    var D = host.data;
    var A = D.ROUTE_ANALYSIS;
    var stations = D.stations;
    var R = D.PROCESS_ROUTE;
    var P = D.PIPE_MEDIA;
    var els = state.els || (state.els = cache(root));
    var esc = host.escHtml;

    /* 路线 KPI（全部来自单一数据源 ROUTE_ANALYSIS） */
    var bn = stations[A.bottleneck];
    var bnRoute = R[A.bottleneck];
    var prevTakt = A.bottleneck > 0 ? A.takts[A.bottleneck - 1] : null;
    var nextTakt = A.bottleneck < A.takts.length - 1 ? A.takts[A.bottleneck + 1] : null;
    if (els.flowBalance) els.flowBalance.textContent = A.balance.toFixed(1);
    if (els.flowBalanceNote) els.flowBalanceNote.textContent = '均值 ' + A.avg.toFixed(1) + ' s · 损失 ' + A.balanceLoss.toFixed(1) + '%';
    if (els.flowTakt) els.flowTakt.textContent = String(A.maxTakt);
    if (els.flowTaktNote) els.flowTaktNote.textContent = bn.code + ' ' + bn.name;
    if (els.flowWip) els.flowWip.innerHTML = A.wip + '<small>件</small>';
    if (els.flowWipNote) els.flowWipNote.textContent = stations.length + ' 工位标准在制';
    if (els.flowThroughput) els.flowThroughput.innerHTML = host.formatNumber(host.getOutputValue()) + '<small>件</small>';
    if (els.flowThroughputNote) els.flowThroughputNote.textContent = '线节拍 ' + A.maxTakt + ' s · 产能 ' + A.dailyCapacity + ' 台/日';
    if (els.flowLead) els.flowLead.textContent = Math.floor(A.lead / 60) + ' min ' + String(A.lead % 60).padStart(2, '0') + ' s';
    if (els.flowTotalTakt) els.flowTotalTakt.textContent = A.total + ' s';
    if (els.flowTransfer) els.flowTransfer.textContent = A.transfer + ' s';
    if (els.flowDemand) els.flowDemand.textContent = A.demandTakt.toFixed(1) + ' s';
    if (els.flowMargin) els.flowMargin.textContent = '+' + A.capacityMargin.toFixed(1) + '%';
    if (els.flowRouteLine) {
      els.flowRouteLine.textContent = stations.map(function (s) { return s.name; }).join(' → ') + ' · 平滑度指数 ' + A.smoothness.toFixed(1) + ' s';
    }
    if (els.flowKeeps) els.flowKeeps.textContent = A.mediaCount + ' 介质 · ' + A.drops + ' 条支路';

    /* 瓶颈卡 */
    if (els.flowBottleneck) {
      var context = [];
      if (prevTakt != null) context.push('前序 ' + stations[A.bottleneck - 1].name + ' ' + prevTakt + ' s');
      if (nextTakt != null) context.push('后续 ' + stations[A.bottleneck + 1].name + ' ' + nextTakt + ' s');
      els.flowBottleneck.innerHTML = '<span class="tag">BOTTLENECK · 当前瓶颈</span>'
        + '<strong>' + esc(bn.code + ' ' + bn.name + ' · 节拍 ' + A.maxTakt + ' s') + '</strong>'
        + '<p>' + esc(context.join('、') + '，工位负载 ' + host.stationLoadPct(bn) + '%；' + bnRoute.action + '。') + '</p>';
    }

    /* 工艺路线 · 节拍 / 负载 / 转运 */
    if (els.flowList) {
      els.flowList.innerHTML = stations.map(function (s, i) {
        var load = host.stationLoadPct(s);
        var r = R[i];
        var isBn = i === A.bottleneck;
        return '<button type="button" class="vrow flow-row' + (isBn ? ' bottleneck' : '') + '" data-station-index="' + i + '"'
          + ' title="质检门 ' + esc(r.gate) + ' ' + r.gatePct.toFixed(1) + '% · 在制 ' + r.wip + ' 件">'
          + '<span class="vrow-main"><b class="vrow-code">' + esc(s.code) + '</b><strong>' + esc(s.name) + '</strong>'
          + '<em>' + r.takt + 's · ' + load + '%</em></span>'
          + '<i class="vbar"><em style="width:' + load + '%"></em></i>'
          + '<small class="flow-route"><b>' + esc(r.mode) + '</b><span>' + esc(r.leg) + '</span>'
          + '<em>' + (r.transferS > 0 ? '转运 ' + r.transferS + ' s' : '上线') + '</em></small>'
          + '</button>';
      }).join('');
    }

    /* 端到端管线介质清单（hover / click 高亮三维管道） */
    if (els.flowPipes) {
      els.flowPipes.innerHTML = P.map(function (m) {
        var used = A.taps[m.key] || [];
        var dirTxt = m.dir < 0 ? '← 回流' : '→ 供出';
        return '<div class="pipe-row" data-pipe="' + m.key + '" style="--pc:' + m.hex + '"'
          + ' title="' + esc('供给：' + used.map(function (i) { return stations[i].name; }).join('、')) + '">'
          + '<i></i><div class="pipe-copy"><strong>' + esc(m.name) + '</strong><small>' + esc(m.spec) + '</small></div>'
          + '<b>' + used.length + ' 处支路</b><em>' + dirTxt + '</em></div>';
      }).join('');
      bindPipeRows(host, A);
    }
  }

  /* 实时刷新：在制品与今日流转（由内核 updateLiveKPIs 每 3.2 s 调用） */
  function live(root, host) {
    var els = state.els;
    if (!els) return;
    if (els.flowWip) els.flowWip.innerHTML = host.getWipValue() + '<small>件</small>';
    if (els.flowThroughput) els.flowThroughput.innerHTML = host.formatNumber(host.getOutputValue()) + '<small>件</small>';
  }

  function activate(root, host, source) {
    if (source !== 'rail') return;
    host.startTour();
  }

  window.NexusModules.register({
    id: 'flow',
    order: 2,
    tab: '流程',
    railLabel: '流程',
    railAria: '生产流程',
    icon: ICON,
    meta: {
      eyebrow: 'PROCESS FLOW',
      title: '流程分析',
      kicker: 'END-TO-END MATERIAL FLOW',
      heading: '全流程实时追踪',
      subline: '原料入库 <span>→</span> 下料 <span>→</span> 加工 <span>→</span> 热处理 <span>→</span> 磨削 <span>→</span> 总装 <span>→</span> 检测'
    },
    panelHtml: PANEL_HTML,
    mount: function (root) { state.els = cache(root); },
    render: render,
    live: live,
    activate: activate
  });
})();
