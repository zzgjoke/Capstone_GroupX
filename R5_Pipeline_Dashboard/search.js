/* ══════════════════════════════════════════════════════════════════════════
 * NEXUS GEARWORKS · 图纸全局搜索 (Gearbox + Fastener Drawings)
 * --------------------------------------------------------------------------
 * 置顶搜索栏：统一检索 齿轮箱工程图（4 张图纸 × 预设/材料方案）与
 * 紧固件工程图（6 类标准件 × 规格配置）。
 *
 * 搜索模式优化要点：
 *   1. 精确代码命中优先：完整图号 (GBX-2407-ZZ-01 / FST-HB-M12X50) > 图号片段
 *   2. 多关键词 AND：空格分词，中英混排自动拆词 (M12螺栓 / 8.8级螺栓 / 齿轮箱图纸)
 *   3. 规格/参数直查：M12、M12×50、i=2、z1=24、m=2.5、d=16、L=120、finish=镀锌
 *   4. 领域词典 + 同义词：螺栓/螺钉/螺母/垫圈/螺柱/地脚/减速器/GB/T 号/英文别名
 *   5. 拼音别名：luomu / luoshuan / chilunxiang / canshubiao ...
 *   6. 容错兜底：严格匹配为空时启用编辑距离/子序列模糊匹配（拼写/漏字）
 *   7. 键盘优先：Ctrl+K 或 “/” 聚焦，↑↓ 选择，Enter 打开图纸，Alt+Enter 三维模型
 *   8. 分类筛选（全部 / 齿轮箱 / 紧固件）+ 最近搜索本地记忆 + 无结果建议
 *   9. 高亮命中片段，结果直接进入对应图纸视图
 * ══════════════════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  const doc = global.document;
  const root = doc.getElementById('gsearch');
  if (!root) return;

  const els = {
    root,
    box: doc.getElementById('gsearchBox'),
    input: doc.getElementById('gsearchInput'),
    clear: doc.getElementById('gsearchClear'),
    panel: doc.getElementById('gsearchPanel'),
    body: doc.getElementById('gsearchBody'),
    list: doc.getElementById('gsearchList'),
    summary: doc.getElementById('gsearchSummary')
  };
  const tabs = Array.prototype.slice.call(root.querySelectorAll('[data-gs-filter]'));
  if (!els.input || !els.panel || !els.list) return;

  const RECENT_KEY = 'nexus.gsearch.recent.v1';
  const FILTER_KEY = 'nexus.gsearch.filter.v1';
  const RECENT_MAX = 5;
  const FILTERS = ['all', 'gearbox', 'fastener'];
  const MOBILE_QUERY = '(max-width: 860px)';

  const ICON_GEAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.1"/><circle cx="12" cy="12" r="6.4"/><path d="M12 2.4v3.2M12 18.4v3.2M2.4 12h3.2M18.4 12h3.2M5.2 5.2l2.3 2.3M16.5 16.5l2.3 2.3M18.8 5.2l-2.3 2.3M7.5 16.5l-2.3 2.3"/></svg>';
  const ICON_BOLT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 3h7.6l1.7 3.2H6.5L8.2 3Z"/><path d="M9.8 6.2v3.6H8.2V21h7.6V9.8h-1.6V6.2"/><path d="M9.8 12.6h4.6M9.8 15.4h4.6M9.8 18.2h4.6"/></svg>';
  const ICON_SEARCH = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>';
  const ICON_ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg>';

  /* ── text helpers ───────────────────────────── */
  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC_MAP[c]);
  }
  function escapeReg(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  function norm(s) {
    let v = String(s == null ? '' : s);
    try { v = v.normalize('NFKC'); } catch (e) {}
    return v.toLowerCase()
      .replace(/[×✕]/g, 'x')
      .replace(/[，、；;]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function compact(s) {
    return norm(s).replace(/[\s\-_\/·.,]/g, '');
  }
  function isMobile() {
    return !!(global.matchMedia && global.matchMedia(MOBILE_QUERY).matches);
  }
  function isModalOpen() {
    return doc.body.classList.contains('designer-open');
  }
  function isTypingTarget(el) {
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
  }

  /* ── domain dictionary / aliases ────────────── */
  const CJK_WORDS = [
    '内六角圆柱头', '内六角圆柱头螺钉', '六角头螺栓', '内六角螺钉', '双头螺柱', '双头螺栓', '地脚螺栓',
    '预埋螺栓', '基础螺栓', '锁紧螺母', '薄螺母', '平垫圈', '弹簧垫圈', '内六角', '圆柱头', '六角头',
    '六角螺母', '六角螺栓', '六角', '螺栓', '螺钉', '螺母', '螺帽', '垫圈', '平垫', '垫片', '弹垫',
    '双头', '螺柱', '地脚', '预埋', '锚栓', '弯钩', '齿轮箱', '减速器', '变速箱', '齿轮副', '齿轮',
    '齿圈', '主动齿轮', '从动齿轮', '主动轮', '从动轮', '小齿轮', '大齿轮', '主动', '从动', '总装图',
    '总装', '装配图', '装配', '总成', '零件图', '零件', '参数表', '明细表', '明细栏', '明细', '工程图',
    '图纸', '图号', '设计图', '模数', '齿数', '齿宽', '齿顶', '分度圆', '分度', '压力角', '传动比',
    '中心距', '功率', '转速', '精度', '材料', '校核', '参数', '默认设计', '默认', '标准配置', '标准件',
    '紧固件', '全螺纹', '粗牙', '细牙', '螺纹', '性能等级', '等级', '表面处理', '镀锌', '发黑', '达克罗',
    '不锈钢', '渗碳', '淬火', '调质', '合金钢', '碳钢', '经济型', '经济', '大扭矩', '重载', '高扭矩',
    '高速比', '大传动比', '大速比', '减速比', '紧凑型', '紧凑', '小型', '轻量', '轻量化', '通用',
    '重型', '轻型', '支架', '设备', '锁紧', '防松', '薄型', '机械', '工业', '型号', '规格', '尺寸',
    '长度', '直径', '厚度', '质量', '标准', '设计', '产品', '二维图', '零件', '中碳钢', '高强度'
  ];
  const CJK_DICT = new Set(CJK_WORDS);
  let CJK_MAX = 1;
  CJK_WORDS.forEach((w) => { if (w.length > CJK_MAX) CJK_MAX = w.length; });

  const STOP_WORDS = new Set([
    '的', '了', '和', '与', '及', '或', '找', '查', '搜', '搜索', '查看', '一下', '请', '帮我', '我要',
    '需要', '我要找', '图纸', '工程图', '图'
  ]);
  const UNIT_WORDS = new Set(['级', '毫米', '度', '个', '件', '套', '号', '倍', '片', '米', '公斤']);

  const PINYIN = {
    luomu: '螺母', luoshuan: '螺栓', luoding: '螺钉', luozhu: '螺柱', dianquan: '垫圈',
    pingdianquan: '平垫圈', dijiao: '地脚', shuangtou: '双头', neiliujiao: '内六角',
    liujiaotou: '六角头', liujiao: '六角', chilun: '齿轮', chilunxiang: '齿轮箱',
    chilunfu: '齿轮副', jiansuqi: '减速器', zongzhuang: '总装', zongzhuangtu: '总装图',
    canshubiao: '参数表', jingji: '经济', daniuju: '大扭矩', jinmi: '精密',
    biaozhun: '标准', luowen: '螺纹', jinggujian: '紧固件', chibian: '齿宽', moshu: '模数'
  };

  /* ── index ──────────────────────────────────── */
  const SHEET_TEXT = {
    assembly: { name: '齿轮箱总装图', keys: '总装 装配 总成 装配图 外形 安装尺寸 明细栏 技术要求 assembly' },
    gear1: { name: '主动齿轮零件图', keys: '主动 主动轮 小齿轮 高速轴 高速级 零件图 齿坯 轴孔 键槽 gear1 pinion' },
    gear2: { name: '从动齿轮零件图', keys: '从动 从动轮 大齿轮 低速轴 低速级 零件图 齿坯 轴孔 键槽 gear2 wheel' },
    schedule: { name: '齿轮副参数表', keys: '参数表 参数 明细表 明细 设计参数 齿轮副参数 校核 检验 汇总 schedule table' }
  };
  const SHEET_ALIASES = {
    assembly: ['GBX-2407-ZZ-01', 'ZZ-01'],
    gear1: ['GBX-2407-02', 'GBX-2407-G1-02', 'G1-02'],
    gear2: ['GBX-2407-03', 'GBX-2407-G2-03', 'G2-03'],
    schedule: ['GBX-2407-00', 'GBX-2407-PS-00', 'PS-00']
  };
  const DZ_PRESET_TEXT = {
    economy: { label: '经济型', keys: '经济 经济型 量产 降本 低成本 economy' },
    torque: { label: '大扭矩', keys: '大扭矩 大扭矩型 重载 高扭矩 强力 承载 高承载 torque heavy' },
    ratio: { label: '高速比', keys: '高速比 高速比型 大传动比 大速比 减速比 ratio high' },
    compact: { label: '紧凑型', keys: '紧凑 紧凑型 小型 轻量 轻量化 mini compact' }
  };
  const FASTENER_KEYS = {
    bolt: { cn: '六角头螺栓 六角螺栓 外六角 外六角螺栓 螺栓 紧固件 标准件 螺纹 粗牙', en: 'bolt hex bolt hexagon head bolt fastener', extra: 'GB/T 5782 GB/T 5783 部分螺纹 半螺纹 六角头' },
    socket: { cn: '内六角圆柱头螺钉 内六角螺钉 内六角 圆柱头 螺钉 螺栓 紧固件 标准件 螺纹 粗牙', en: 'socket cap screw socket head screw screw fastener', extra: 'GB/T 70.1 全螺纹 内六角孔 杯头' },
    nut: { cn: '六角螺母 螺母 螺帽 六角 紧固件 标准件', en: 'nut hex nut fastener', extra: 'GB/T 6170 GB/T 6172.1 GB/T 889.1 六角螺母 薄型 锁紧 尼龙圈' },
    washer: { cn: '平垫圈 垫圈 垫片 平垫 紧固件 标准件', en: 'washer flat washer shim gasket fastener', extra: 'GB/T 97.1 平垫片 200HV 300HV' },
    stud: { cn: '双头螺柱 双头螺栓 双头 螺柱 紧固件 标准件 旋入端 螺母端', en: 'stud double end stud threaded rod fastener', extra: 'GB/T 897 GB/T 898 GB/T 899 GB/T 900 等长双头螺柱' },
    anchor: { cn: '地脚螺栓 地脚 锚栓 预埋 预埋螺栓 基础螺栓 弯钩 紧固件 标准件', en: 'anchor anchor bolt foundation bolt j-bolt fastener', extra: 'GB/T 799 设备基础 预埋件 弯钩' }
  };
  const FINISH_KEYS = {
    zinc: '镀锌 白锌 彩锌 锌钝化 zinc galvanized',
    black: '发黑 氧化 发蓝 black oxide',
    dacromet: '达克罗 锌铬涂层 dacromet',
    stainless: '不锈钢 本色 不锈钢本色 stainless'
  };
  const FINISH_KV = {
    zinc: 'zinc', black: 'black', dacromet: 'dacromet', stainless: 'stainless',
    '镀锌': 'zinc', '白锌': 'zinc', '彩锌': 'zinc', '发黑': 'black', '氧化': 'black',
    '达克罗': 'dacromet', '不锈钢': 'stainless'
  };
  const HAS_LENGTH = { bolt: true, socket: true, nut: false, washer: false, stud: true, anchor: true };
  const FASTENER_FEATURED = { bolt: /M12×50/, socket: /M12×40/, nut: /M12 锁紧/, anchor: /M12×250/ };
  const SUGGESTIONS = ['总装图', '参数表', 'M12 螺栓', '内六角螺钉', '地脚螺栓', 'GBX-2407'];
  const NUT_STYLE_TEXT = {
    standard: '标准型 标准 standard GB/T 6170',
    thin: '薄型 薄螺母 thin GB/T 6172.1',
    lock: '锁紧 锁紧螺母 防松 lock GB/T 889.1'
  };

  let INDEX = null;

  function makeEntry(base, rawFields) {
    const fields = {
      code: norm(rawFields.code),
      codeCompact: compact(rawFields.code),
      name: norm(rawFields.name),
      variant: norm(rawFields.variant),
      sub: norm(rawFields.sub),
      kw: norm(rawFields.kw)
    };
    const blob = [fields.code, fields.name, fields.variant, fields.sub, fields.kw].join(' ')
      .replace(/\s+/g, ' ').trim();
    base.fields = fields;
    base.blob = blob;
    base.tight = blob.replace(/\s+/g, '');
    const wordSet = new Set();
    const re = /[a-z0-9][a-z0-9._\-\/]*/g;
    let wm;
    while ((wm = re.exec(blob))) {
      const w = compact(wm[0]);
      if (w.length >= 3) wordSet.add(w);
    }
    base.words = Array.from(wordSet);
    return base;
  }

  function buildGearboxEntries(entries, orderRef) {
    const api = global.__digitalTwin && global.__digitalTwin.drawing;
    if (!api || !global.GearDrawing) return;
    const sheets = api.sheets || [];
    const defaults = api.defaults || {};
    const presets = api.presets || {};
    const materials = api.materials || {};

    const variants = [{
      id: 'default', label: '默认设计',
      keys: '默认 默认设计 标准 标准配置 基准 常规 标准型 20CrMnTi 渗碳淬火 standard default baseline',
      values: null, boost: 6
    }];
    Object.keys(presets).forEach((k) => {
      const meta = DZ_PRESET_TEXT[k] || { label: k, keys: k };
      variants.push({ id: k, label: meta.label, keys: meta.keys + ' ' + meta.label, values: presets[k], boost: 0 });
    });
    ['42CrMo', '40Cr'].forEach((mat) => {
      if (!materials[mat]) return;
      const heat = materials[mat].heat || '调质';
      variants.push({
        id: 'mat-' + mat, label: mat + ' ' + heat,
        keys: mat + ' ' + heat + ' 材料 合金钢 中碳合金钢 高强钢 material',
        values: { material: mat }, boost: 0
      });
    });

    variants.forEach((v) => {
      const p = Object.assign({}, defaults, v.values || {});
      const m = api.compute(p);
      const matInfo = materials[p.material] || {};
      const summary = '模数 ' + p.module + ' · 齿数 ' + p.z1 + '/' + p.z2 + ' · 齿宽 ' + p.width + ' mm · ' + p.power + ' kW';
      sheets.forEach((sheetId) => {
        const meta = global.GearDrawing.getSheetMeta(sheetId);
        const info = SHEET_TEXT[sheetId] || { name: meta.name, keys: meta.name };
        const code = 'GBX-2407-' + meta.code;
        const aliases = SHEET_ALIASES[sheetId] || [code];
        const variant = v.label;
        const kw = [
          meta.name, meta.code, aliases.join(' '), info.keys,
          '齿轮箱 减速器 变速箱 齿轮 齿轮副 图纸 工程图 零件图 二维图 设计图 标准件 机械制图',
          'gearbox gear drawing engineering blueprint',
          v.keys, v.label, v.label + '型',
          p.material, matInfo.heat || '', matInfo.hardness || '', '合金钢 渗碳淬火 调质',
          '模数 ' + p.module, '齿数 ' + p.z1 + ' ' + p.z2, '齿宽 ' + p.width, '压力角 ' + p.alpha,
          '功率 ' + p.power + ' kW', '转速 ' + p.speed + ' rpm', '精度 ' + p.precision + ' 级',
          '传动比 ' + m.ratio.toFixed(2), 'i=' + m.ratio.toFixed(2),
          '中心距 ' + m.a.toFixed(1), '分度圆 ' + m.d1.toFixed(1) + ' ' + m.d2.toFixed(1),
          '校核 几何 参数 设计 明细', summary
        ];
        entries.push(makeEntry({
          key: 'gbx|' + v.id + '|' + sheetId,
          group: 'gearbox',
          kind: 'gearbox',
          sheet: sheetId,
          params: p,
          altCompacts: aliases.map((a) => compact(a)),
          code,
          name: info.name,
          variant,
          sub: summary + ' · ' + p.material,
          sideTop: 'i = ' + m.ratio.toFixed(2),
          sideSub: m.a.toFixed(1) + ' mm 中心距',
          featured: v.id === 'default',
          boost: v.boost,
          order: orderRef.n++,
          metrics: {
            ratio: m.ratio, module: p.module, z1: p.z1, z2: p.z2, width: p.width,
            alpha: p.alpha, power: p.power, speed: p.speed, precision: p.precision,
            a: m.a, d1: m.d1, d2: m.d2, contact: m.contact
          }
        }, { code, name: info.name, variant, sub: summary + ' · ' + p.material, kw: kw.join(' ') }));
      });
    });
  }

  function fastenerIdentity(type, p) {
    const hasL = HAS_LENGTH[type];
    return [
      type, p.d, hasL ? p.L : '', p.grade, p.finish,
      type === 'nut' ? p.nutStyle : '',
      type === 'washer' ? [p.d1, p.d2, p.h].join('/') : '',
      type === 'socket' ? [p.dk, p.k, p.s].join('/') : '',
      type === 'stud' ? [p.b1, p.b2].join('/') : ''
    ].join('|');
  }

  function buildFastenerEntries(entries, orderRef) {
    const Core = global.FastenerCore;
    if (!Core || !Core.TYPES || !Core.freshParams || !Core.normalizeFastener || !Core.computeFastener) return;
    const types = Core.TYPES;
    const typeKeys = Core.TYPE_KEYS || Object.keys(types);

    typeKeys.forEach((typeKey) => {
      const meta = types[typeKey];
      if (!meta) return;
      const specs = (meta.presets || []).map((pr) => ({
        variant: pr.name,
        params: Core.normalizeFastener(Object.assign({}, Core.TYPE_DEFAULTS[typeKey], pr.values, { type: typeKey }), typeKey)
      }));
      const seenIdent = new Set(specs.map((s) => fastenerIdentity(typeKey, s.params)));
      const defParams = Core.normalizeFastener(Core.freshParams(typeKey, {}), typeKey);
      if (!seenIdent.has(fastenerIdentity(typeKey, defParams))) {
        specs.unshift({ variant: '标准配置', params: defParams });
      }
      const keys = FASTENER_KEYS[typeKey] || { cn: '', en: '', extra: '' };
      const hasL = HAS_LENGTH[typeKey];
      const featuredRe = FASTENER_FEATURED[typeKey];

      specs.forEach((spec) => {
        const p = spec.params;
        const m = Core.computeFastener(p);
        const sizeLabel = 'M' + p.d + (hasL ? '×' + p.L : '');
        const name = meta.name + ' ' + sizeLabel;
        const code = m.code;
        const cards = m.cards || [];
        const c2 = cards[2] || null;
        const c3 = cards[3] || null;
        const unit2 = c2 ? unitOf(c2) : '';
        const unit3 = c3 ? unitOf(c3) : '';
        const sideTop = c2 ? (c2.label + ' ' + c2.value + (unit2 ? ' ' + unit2 : '')) : '';
        const sideSub = c3 ? (c3.label + ' ' + c3.value + (unit3 ? ' ' + unit3 : '')) : '';
        const sub = meta.std + ' · ' + m.gradeLabel + ' · ' + m.finishLabel;
        const styleWords = typeKey === 'nut' ? (NUT_STYLE_TEXT[p.nutStyle] || '') : '';
        const fullWords = typeKey === 'socket'
          ? '全螺纹 全牙'
          : (typeKey === 'bolt' && p.b != null && p.L != null ? (p.b >= p.L - 0.01 ? '全螺纹 全牙' : '半螺纹 部分螺纹') : '');
        const kw = [
          meta.name, meta.short, keys.cn, keys.en, keys.extra,
          meta.std, m.std || '', '标准件 紧固件 图纸 工程图 零件图 二维图 产品图 规格 尺寸 选型 校核',
          spec.variant, spec.variant + '型',
          'M' + p.d, sizeLabel, 'M' + p.d + 'x' + (hasL ? p.L : p.d), code,
          String(p.grade), m.gradeLabel, '性能等级 硬度等级',
          m.finishLabel, FINISH_KEYS[p.finish] || '', '表面处理',
          m.materialLabel || '', styleWords, fullWords,
          '预紧力 ' + p.load + ' kN', sideTop, sideSub
        ];
        const featured = !!(featuredRe && featuredRe.test(spec.variant));
        entries.push(makeEntry({
          key: 'fst|' + typeKey + '|' + orderRef.n,
          group: 'fastener',
          kind: 'fastener',
          type: typeKey,
          params: p,
          code,
          name,
          variant: spec.variant,
          sub,
          sideTop,
          sideSub,
          featured,
          boost: 0,
          order: orderRef.n++,
          metrics: { d: p.d, L: p.L, load: p.load, torque: m.torque, grade: p.grade, finish: p.finish }
        }, { code, name, variant: spec.variant, sub, kw: kw.filter(Boolean).join(' ') }));
      });
    });
  }

  function unitOf(card) {
    if (!card || !card.code) return '';
    const parts = String(card.code).split('/');
    return parts.length > 1 ? parts[parts.length - 1].trim() : '';
  }

  function buildIndex() {
    const entries = [];
    const orderRef = { n: 0 };
    buildGearboxEntries(entries, orderRef);
    buildFastenerEntries(entries, orderRef);
    return entries;
  }

  function ensureIndex() {
    if (!INDEX) INDEX = buildIndex();
    return INDEX;
  }

  /* ── query parsing ──────────────────────────── */
  function normalizeQuery(raw) {
    let s = String(raw == null ? '' : raw);
    try { s = s.normalize('NFKC'); } catch (e) {}
    return s.toLowerCase()
      .replace(/\s*([=:])\s*/g, '$1')
      .replace(/(\d)\s*[x×✕*]\s*(\d)/g, '$1x$2')
      .replace(/[，、；;]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function makeText(text) {
    return { kind: 'text', text };
  }

  function asciiToken(text) {
    const t = String(text).replace(/^[.\-_]+|[.,;:!?]+$/g, '');
    if (!t) return null;
    if (PINYIN[t]) return makeText(PINYIN[t]);
    const dim = /^m(\d+(?:\.\d+)?)(?:x(\d+(?:\.\d+)?))?$/.exec(t);
    if (dim) {
      return { kind: 'dim', d: parseFloat(dim[1]), L: dim[2] != null ? parseFloat(dim[2]) : null, text: t };
    }
    return makeText(t);
  }

  function splitCJK(run) {
    const out = [];
    let buf = '';
    let i = 0;
    while (i < run.length) {
      let hit = '';
      for (let n = Math.min(CJK_MAX, run.length - i); n >= 1; n--) {
        const seg = run.substr(i, n);
        if (CJK_DICT.has(seg)) { hit = seg; break; }
      }
      if (hit) {
        if (buf) { out.push(buf); buf = ''; }
        out.push(hit);
        i += hit.length;
      } else {
        buf += run[i];
        i += 1;
      }
    }
    if (buf) out.push(buf);
    return out;
  }

  function pushCJK(out, words, allowMergeUnit) {
    words.forEach((w, wi) => {
      if (wi === 0 && allowMergeUnit && UNIT_WORDS.has(w) && out.length) {
        const prev = out[out.length - 1];
        if (prev.kind === 'text' && /^[\x21-\x7e]+$/.test(prev.text)) {
          prev.text += w;
          return;
        }
      }
      if (STOP_WORDS.has(w) || UNIT_WORDS.has(w)) return;
      out.push(makeText(w));
    });
  }

  function expandChunk(chunk, out) {
    if (!chunk) return;
    const kv = /^([a-z][a-z0-9_]*)[:=](.+)$/.exec(chunk);
    if (kv) {
      const rawVal = kv[2];
      const nm = /^(-?\d+(?:\.\d+)?)/.exec(rawVal);
      out.push({
        kind: 'kv', key: kv[1], raw: rawVal, str: norm(rawVal),
        num: nm ? parseFloat(nm[1]) : NaN, text: chunk
      });
      return;
    }
    if (/^[\x21-\x7e]+$/.test(chunk)) {
      const t = asciiToken(chunk);
      if (t) out.push(t);
      return;
    }
    let i = 0;
    while (i < chunk.length) {
      const rest = chunk.slice(i);
      const cjk = /^[\u3400-\u9fff]+/.exec(rest);
      if (cjk) {
        pushCJK(out, splitCJK(cjk[0]), true);
        i += cjk[0].length;
        continue;
      }
      const asc = /^[a-z0-9][a-z0-9.\-_/=]*/.exec(rest);
      if (asc) {
        const raw = asc[0];
        i += raw.length;
        const t = asciiToken(raw);
        if (t) out.push(t);
        continue;
      }
      i += 1;
    }
  }

  function parseQuery(raw) {
    const q = normalizeQuery(raw);
    const out = [];
    if (!q) return out;
    q.split(' ').forEach((chunk) => expandChunk(chunk, out));
    const seenText = new Set();
    return out.filter((t) => {
      if (t.kind !== 'text') return true;
      if (seenText.has(t.text)) return false;
      seenText.add(t.text);
      return true;
    });
  }

  /* ── matching / ranking ─────────────────────── */
  function sameNum(a, b) {
    return typeof a === 'number' && typeof b === 'number' && isFinite(a) && isFinite(b) && Math.abs(a - b) < 0.0051;
  }
  function isSubsequence(needle, haystack) {
    if (!needle) return false;
    let i = 0;
    for (let j = 0; j < haystack.length && i < needle.length; j++) {
      if (haystack[j] === needle[i]) i++;
    }
    return i === needle.length;
  }

  function matchKV(entry, kv) {
    const key = kv.key, num = kv.num, str = kv.str, p = entry.params;
    if (entry.kind === 'gearbox') {
      const m = entry.metrics;
      switch (key) {
        case 'i': case 'ratio': case 'u': return sameNum(m.ratio, num) ? 62 : 0;
        case 'z1': return sameNum(p.z1, num) ? 62 : 0;
        case 'z2': return sameNum(p.z2, num) ? 62 : 0;
        case 'z': return (sameNum(p.z1, num) || sameNum(p.z2, num)) ? 56 : 0;
        case 'm': case 'mn': case 'module': return sameNum(p.module, num) ? 62 : 0;
        case 'b': case 'width': return sameNum(p.width, num) ? 62 : 0;
        case 'alpha': return sameNum(p.alpha, num) ? 62 : 0;
        case 'p': case 'power': return sameNum(p.power, num) ? 62 : 0;
        case 'n': case 'speed': case 'rpm': return sameNum(p.speed, num) ? 62 : 0;
        case 'a': case 'center': return sameNum(m.a, num) ? 62 : 0;
        case 'precision': case 'grade': return sameNum(p.precision, num) ? 62 : 0;
        case 'd1': return sameNum(m.d1, num) ? 62 : 0;
        case 'd2': return sameNum(m.d2, num) ? 62 : 0;
        case 'material': return String(p.material).toLowerCase() === str ? 62 : 0;
        case 'type': case 'group': case 'kind':
          return (str === 'gearbox' || str === '齿轮箱' || str === '齿轮' || str === 'gbx' || str === '减速器') ? 40 : 0;
        default: return 0;
      }
    }
    switch (key) {
      case 'i': case 'ratio': case 'z1': case 'z2': case 'module': case 'mn':
      case 'width': case 'power': case 'speed': case 'precision': case 'alpha':
        return 0;
      case 'load': case 'f': return sameNum(p.load, num) ? 62 : 0;
      case 'd': case 'dia': case 'diameter': return sameNum(p.d, num) ? 62 : 0;
      case 'l': case 'length': return sameNum(p.L, num) ? 62 : 0;
      case 'grade': return String(p.grade).toLowerCase() === str ? 62 : 0;
      case 'finish': {
        const wanted = FINISH_KV[str] || str;
        return String(p.finish).toLowerCase() === wanted ? 62 : 0;
      }
      case 'nutstyle': return String(p.nutStyle || '').toLowerCase() === str ? 62 : 0;
      case 'full': {
        const kind = String(p.type);
        let isFull;
        if (kind === 'socket') isFull = true;
        else if (kind === 'bolt' && p.b != null && p.L != null) isFull = p.b >= p.L - 0.01;
        else return 0;
        const on = str === 'true' || str === '1' || str === '全螺纹' || str === '全牙' || str === 'yes';
        const off = str === 'false' || str === '0' || str === '半螺纹' || str === '部分螺纹' || str === 'no';
        return (isFull && on) || (!isFull && off) ? 62 : 0;
      }
      case 'type': case 'kind': return String(p.type) === str ? 62 : 0;
      case 'group':
        return (str === 'fastener' || str === '紧固件' || str === '标准件' || str === 'fst') ? 40 : 0;
      default:
        if (typeof p[key] === 'number') return sameNum(p[key], num) ? 62 : 0;
        return 0;
    }
  }

  function matchDim(entry, tk) {
    if (entry.kind === 'fastener') {
      const p = entry.params;
      if (Math.abs(p.d - tk.d) > 0.001) return 0;
      if (tk.L != null) {
        if (p.L == null || Math.abs(p.L - tk.L) > 0.001) return 0;
        return 72;
      }
      return 56;
    }
    if (tk.L != null) return 0;
    return Math.abs(entry.params.module - tk.d) < 0.001 ? 52 : 0;
  }

  function textScore(entry, t, fuzzy) {
    if (!t) return 0;
    const f = entry.fields, blob = entry.blob, tight = entry.tight;
    const tt = t.replace(/\s+/g, '');
    const tCompact = tt.replace(/[-_\/]/g, '');
    let score = 0;
    if (tCompact) {
      if (f.codeCompact === tCompact || (entry.altCompacts && entry.altCompacts.indexOf(tCompact) >= 0)) score = Math.max(score, 130);
      else if (tCompact.length >= 3 && f.codeCompact.indexOf(tCompact) >= 0) score = Math.max(score, 78);
    }
    if (f.code.indexOf(t) >= 0) score = Math.max(score, 86);
    const ni = f.name.indexOf(t);
    if (ni >= 0) score = Math.max(score, ni === 0 ? 56 : 46);
    if (f.variant.indexOf(t) >= 0) score = Math.max(score, 40);
    if (tt.length >= 2 && tight.indexOf(tt) >= 0) score = Math.max(score, 34);
    if (blob.indexOf(t) >= 0) score = Math.max(score, 24);
    if (!score && fuzzy) {
      const cjkOnly = /^[\u3400-\u9fff]+$/.test(tt);
      if (cjkOnly) {
        if (tt.length >= 2 && distinctCount(tt) >= 2 && isSubsequence(tt, blob)) score = 11;
      } else if (tt.length >= 4 && /^[a-z0-9._\-\/]+$/.test(tt) && /[a-z]/.test(tt)) {
        const tc = tt.replace(/[-_\/]/g, '');
        const maxDist = tc.length >= 12 ? 2 : 1;
        const words = entry.words || [];
        for (let i = 0; i < words.length; i++) {
          if (fuzzyWordMatch(tc, words[i], maxDist)) { score = 12; break; }
        }
      }
    }
    return score;
  }

  function distinctCount(s) {
    const seen = new Set();
    for (let i = 0; i < s.length; i++) seen.add(s[i]);
    return seen.size;
  }

  function fuzzyWordMatch(tc, w, maxDist) {
    if (!w || w.length + maxDist < tc.length) return false;
    const hi = Math.min(w.length, tc.length + maxDist);
    const lo = Math.max(1, tc.length - maxDist);
    if (lo > hi) return false;
    for (let len = lo; len <= hi; len++) {
      if (editDistanceAtMost(tc, w.slice(0, len), maxDist)) return true;
    }
    return false;
  }

  function editDistanceAtMost(a, b, max) {
    const n = a.length, m = b.length;
    if (Math.abs(n - m) > max) return false;
    let prev = new Array(m + 1), cur = new Array(m + 1);
    for (let j = 0; j <= m; j++) prev[j] = j;
    for (let i = 1; i <= n; i++) {
      cur[0] = i;
      let rowMin = cur[0];
      const lo = Math.max(1, i - max), hi = Math.min(m, i + max);
      for (let j = 1; j <= m; j++) {
        if (j < lo || j > hi) { cur[j] = max + 1; continue; }
        const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
        const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        cur[j] = v;
        if (v < rowMin) rowMin = v;
      }
      if (rowMin > max) return false;
      const tmp = prev; prev = cur; cur = tmp;
    }
    return prev[m] <= max;
  }

  function tokenScore(entry, tk, fuzzy) {
    if (tk.kind === 'kv') return matchKV(entry, tk);
    if (tk.kind === 'dim') return matchDim(entry, tk);
    return textScore(entry, tk.text, fuzzy);
  }

  function searchEntries(tokens) {
    const list = INDEX || [];
    const collect = (fuzzy) => {
      const out = [];
      for (let i = 0; i < list.length; i++) {
        const en = list[i];
        let total = 0, ok = true;
        for (let k = 0; k < tokens.length; k++) {
          const s = tokenScore(en, tokens[k], fuzzy);
          if (!s) { ok = false; break; }
          total += s;
        }
        if (ok) out.push({ entry: en, score: total });
      }
      return out;
    };
    let res = collect(false);
    if (!res.length) res = collect(true);
    if (tokens.length > 1) {
      const phrase = tokens.map((t) => t.text).join(' ');
      const compactPhrase = compact(phrase);
      res.forEach((r) => {
        const en = r.entry;
        if (en.fields.name.indexOf(phrase) >= 0 || en.fields.kw.indexOf(phrase) >= 0) r.score += 24;
        if (compactPhrase && en.fields.codeCompact === compactPhrase) r.score += 40;
      });
    }
    res.forEach((r) => { r.score += r.entry.boost || 0; });
    res.sort((a, b) => b.score - a.score || a.entry.order - b.entry.order);
    return res;
  }

  /* ── state / recents ─────────────────────────── */
  function loadFilter() {
    try {
      const f = global.localStorage.getItem(FILTER_KEY);
      if (FILTERS.indexOf(f) >= 0) return f;
    } catch (e) {}
    return 'all';
  }
  function saveFilter(f) {
    try { global.localStorage.setItem(FILTER_KEY, f); } catch (e) {}
  }

  const state = {
    open: false, query: '', tokens: [], filter: loadFilter(),
    counts: { all: 0, gearbox: 0, fastener: 0 },
    visible: [], active: 0, recents: []
  };

  function loadRecents() {
    try {
      const raw = JSON.parse(global.localStorage.getItem(RECENT_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      return raw.filter((x) => typeof x === 'string' && x.trim()).slice(0, RECENT_MAX);
    } catch (e) { return []; }
  }
  function saveRecents() {
    try { global.localStorage.setItem(RECENT_KEY, JSON.stringify(state.recents)); } catch (e) {}
  }
  function addRecent(text) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t) return;
    state.recents = [t].concat(state.recents.filter((x) => x.toLowerCase() !== t.toLowerCase())).slice(0, RECENT_MAX);
    saveRecents();
  }
  function clearRecents() {
    state.recents = [];
    saveRecents();
  }

  /* ── rendering ──────────────────────────────── */
  function mark(raw, tokens) {
    const text = String(raw == null ? '' : raw);
    if (!tokens || !tokens.length) return esc(text);
    const pats = [];
    tokens.forEach((tk) => {
      if (!tk) return;
      if (tk.kind === 'dim') {
        pats.push('m' + escapeReg(String(tk.d)) + (tk.L != null ? '[x×]' + escapeReg(String(tk.L)) : ''));
      } else if (tk.kind === 'text' && tk.text && tk.text.length) {
        pats.push(escapeReg(tk.text));
      }
    });
    if (!pats.length) return esc(text);
    const uniq = Array.from(new Set(pats)).sort((a, b) => b.length - a.length);
    let re;
    try { re = new RegExp('(' + uniq.join('|') + ')', 'gi'); } catch (e) { return esc(text); }
    let out = '', last = 0, m, guard = 0;
    while ((m = re.exec(text)) && guard++ < 300) {
      if (!m[0].length) { re.lastIndex++; continue; }
      out += esc(text.slice(last, m.index)) + '<mark>' + esc(m[0]) + '</mark>';
      last = m.index + m[0].length;
    }
    return out + esc(text.slice(last));
  }

  function entryHTML(entry, idx) {
    const g = entry.group;
    const isGear = g === 'gearbox';
    const active = idx === state.active;
    return '<button type="button" class="gsr ' + g + (active ? ' active' : '') + '" role="option" id="gs-opt-' + idx + '"'
      + ' data-gs-idx="' + idx + '" aria-selected="' + (active ? 'true' : 'false') + '" tabindex="-1">'
      + '<span class="gsr-ico ' + (isGear ? 'is-gear' : 'is-bolt') + '" aria-hidden="true">' + (isGear ? ICON_GEAR : ICON_BOLT) + '</span>'
      + '<span class="gsr-copy">'
      + '<span class="gsr-head"><code class="gsr-code">' + mark(entry.code, state.tokens) + '</code>'
      + '<i class="gsr-var">' + mark(entry.variant, state.tokens) + '</i></span>'
      + '<strong class="gsr-title"><span class="gsr-name">' + mark(entry.name, state.tokens) + '</span><em>' + mark(entry.sub, state.tokens) + '</em></strong>'
      + '</span>'
      + '<span class="gsr-side"><b>' + esc(entry.sideTop) + '</b><small>' + esc(entry.sideSub) + '</small></span>'
      + '<span class="gsr-go" aria-hidden="true">' + ICON_ARROW + '</span>'
      + '</button>';
  }

  function recentHTML() {
    return '<div class="gs-recent">'
      + '<span class="gs-recent-label">最近搜索</span>'
      + state.recents.map((t) => '<button type="button" class="gs-chip gs-chip-recent" data-gs-recent="' + esc(t) + '" tabindex="-1">' + esc(t) + '</button>').join('')
      + '<button type="button" class="gs-recent-clear" data-gs-recent-clear tabindex="-1">清除</button>'
      + '</div>';
  }

  function emptyHTML(hasQuery) {
    const counts = state.counts || {};
    let extra = '';
    if (state.filter !== 'all') {
      const other = state.filter === 'gearbox' ? 'fastener' : 'gearbox';
      if ((counts[other] || 0) > 0) {
        extra = '<button type="button" class="gs-chip gs-chip-switch" data-gs-switch="all" tabindex="-1">在全部类别查看 ' + counts.all + ' 条结果</button>';
      }
    }
    const title = hasQuery ? ('未找到“' + esc(state.query.trim()) + '”相关图纸') : '当前分类暂无推荐图纸';
    const tips = hasQuery
      ? '可输入图号（GBX-2407-ZZ-01 / FST-HB-M12X50）、规格（M12×50）、标准（GB/T 5782）、参数（i=2 / d=12）或材料与表面处理关键词。'
      : '切换“全部”查看常用图纸，或直接输入关键词搜索。';
    const chips = extra + SUGGESTIONS.map((s) => '<button type="button" class="gs-chip" data-gs-suggest="' + esc(s) + '" tabindex="-1">' + esc(s) + '</button>').join('');
    return '<div class="gs-empty">'
      + '<span class="gs-empty-ico" aria-hidden="true">' + ICON_SEARCH + '</span>'
      + '<strong>' + title + '</strong>'
      + '<p>' + tips + '</p>'
      + '<div class="gs-chips">' + chips + '</div>'
      + '</div>';
  }

  function render() {
    const now = () => ((global.performance && global.performance.now) ? global.performance.now() : Date.now());
    const started = now();
    const index = ensureIndex();
    if (!index) return;
    state.tokens = parseQuery(state.query);
    const hasQuery = state.tokens.length > 0;
    const counts = { all: 0, gearbox: 0, fastener: 0 };
    let pool;
    if (hasQuery) {
      pool = searchEntries(state.tokens).map((r) => r.entry);
      pool.forEach((en) => { counts.all++; counts[en.group]++; });
    } else {
      index.forEach((en) => { counts.all++; counts[en.group]++; });
      pool = index.filter((en) => en.featured);
    }
    state.counts = counts;

    const filtered = state.filter === 'all' ? pool : pool.filter((en) => en.group === state.filter);
    const visible = filtered.filter((en) => en.group === 'gearbox').concat(filtered.filter((en) => en.group === 'fastener'));
    state.visible = visible;
    state.active = 0;

    tabs.forEach((tab) => {
      const f = tab.getAttribute('data-gs-filter');
      const on = f === state.filter;
      tab.classList.toggle('active', on);
      tab.setAttribute('aria-pressed', on ? 'true' : 'false');
      const b = tab.querySelector('b');
      if (b) b.textContent = String(counts[f] || 0);
    });

    if (els.summary) {
      const elapsed = Math.max(0.1, now() - started);
      if (!hasQuery) {
        const rawQ = String(state.query || '').trim();
        els.summary.textContent = rawQ
          ? ('已忽略停用词 · 可检索 ' + counts.all + ' 张')
          : ('共 ' + counts.all + ' 张可检索图纸');
      } else {
        els.summary.textContent = '匹配 ' + visible.length + ' 张' + (state.filter !== 'all' ? ' / 全局 ' + counts.all : '') + ' · ' + elapsed.toFixed(1) + ' ms';
      }
    }

    let html = '';
    if (!hasQuery && state.recents.length) html += recentHTML();
    if (visible.length) {
      let idx = 0;
      ['gearbox', 'fastener'].forEach((g) => {
        const groupEntries = visible.filter((en) => en.group === g);
        if (!groupEntries.length) return;
        html += '<div class="gs-head" role="presentation">' + (g === 'gearbox' ? '齿轮箱图纸' : '紧固件图纸')
          + '<i>' + (hasQuery ? '匹配 ' : '') + groupEntries.length + ' 张</i></div>';
        groupEntries.forEach((en) => { html += entryHTML(en, idx); idx++; });
      });
    } else {
      html += emptyHTML(hasQuery);
    }
    els.list.innerHTML = html;
    els.root.classList.toggle('has-query', els.input.value.length > 0);
    const first = els.list.querySelector('.gsr[data-gs-idx="0"]');
    if (first) els.input.setAttribute('aria-activedescendant', first.id);
    else els.input.removeAttribute('aria-activedescendant');
    els.body.scrollTop = 0;
  }

  function setActive(idx, scroll) {
    const len = state.visible.length;
    if (!len) return;
    idx = ((idx % len) + len) % len;
    state.active = idx;
    const rows = els.list.querySelectorAll('.gsr');
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const on = Number(row.getAttribute('data-gs-idx')) === idx;
      row.classList.toggle('active', on);
      row.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on) {
        els.input.setAttribute('aria-activedescendant', row.id);
        if (scroll && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  /* ── open / close / actions ─────────────────── */
  function openPanel(opts) {
    opts = opts || {};
    ensureIndex();
    if (!state.open) {
      state.open = true;
      els.panel.hidden = false;
      els.root.classList.add('is-open', 'is-focus');
      els.input.setAttribute('aria-expanded', 'true');
      render();
    } else if (opts.refresh) {
      render();
    }
    if (opts.focus) els.input.focus({ preventScroll: true });
    if (opts.select) els.input.select();
  }

  function closePanel(blur) {
    const was = state.open;
    state.open = false;
    els.panel.hidden = true;
    els.root.classList.remove('is-focus', 'is-open');
    els.input.setAttribute('aria-expanded', 'false');
    els.input.removeAttribute('aria-activedescendant');
    if (blur && doc.activeElement === els.input) els.input.blur();
    return was;
  }

  function focusSearch(select) {
    if (state.open) {
      els.root.classList.add('is-open');
      els.input.focus({ preventScroll: true });
      if (select) els.input.select();
      return;
    }
    openPanel({ focus: true, select: !!select });
  }

  function handleInput() {
    state.query = els.input.value;
    els.root.classList.toggle('has-query', els.input.value.length > 0);
    if (!state.open) {
      state.open = true;
      els.panel.hidden = false;
      els.root.classList.add('is-open', 'is-focus');
      els.input.setAttribute('aria-expanded', 'true');
    }
    render();
  }

  function setQuery(text) {
    els.input.value = text == null ? '' : String(text);
    handleInput();
    focusSearch(false);
  }

  function setFilter(f) {
    if (FILTERS.indexOf(f) < 0) return;
    state.filter = f;
    saveFilter(f);
    if (state.open) render();
  }

  function openResult(entry, opts) {
    if (!entry) return;
    const model = !!(opts && opts.model);
    const rawQuery = state.query.trim();
    if (rawQuery) addRecent(rawQuery);
    closePanel(true);
    const suffix = model ? ' · 三维模型' : ' · 工程图';
    if (entry.group === 'gearbox') {
      const api = global.__digitalTwin;
      if (!api || typeof api.openDesigner !== 'function') return;
      api.openDesigner({
        params: Object.assign({}, entry.params),
        sheet: entry.sheet,
        mode: model ? 'model' : 'drawing'
      });
      if (api.showToast) api.showToast('已打开图纸 · ' + entry.code + ' ' + entry.name + suffix, 2400);
    } else {
      const fd = global.FastenerDesigner;
      if (!fd || typeof fd.open !== 'function') return;
      fd.open({
        params: Object.assign({}, entry.params),
        type: entry.params.type,
        mode: model ? 'model' : 'drawing'
      });
      const api = global.__digitalTwin;
      if (api && api.showToast) api.showToast('已打开图纸 · ' + entry.code + ' ' + entry.name + suffix, 2400);
    }
  }

  /* ── DOM events ─────────────────────────────── */
  function bindEvents() {
    els.input.addEventListener('focus', () => {
      els.root.classList.add('is-open');
      if (!state.open) openPanel({ focus: false });
    });
    els.input.addEventListener('input', handleInput);
    els.input.addEventListener('click', () => {
      if (!state.open) {
        els.root.classList.add('is-open');
        openPanel({ focus: false });
      }
    });

    els.box.addEventListener('pointerdown', (e) => {
      if (isMobile() && !els.root.classList.contains('is-open')) {
        e.preventDefault();
        focusSearch(false);
      }
    });
    els.box.addEventListener('click', (e) => {
      if (els.clear && (e.target === els.clear || els.clear.contains(e.target))) return;
      if (!state.open) {
        e.preventDefault();
        focusSearch(false);
      }
    });

    els.clear.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      els.input.value = '';
      handleInput();
      focusSearch(false);
    });

    tabs.forEach((tab) => {
      tab.addEventListener('click', (e) => {
        e.preventDefault();
        setFilter(tab.getAttribute('data-gs-filter'));
        focusSearch(false);
      });
    });

    els.panel.addEventListener('mousedown', (e) => {
      if (e.target && e.target.closest && e.target.closest('button')) e.preventDefault();
    });

    els.list.addEventListener('mousemove', (e) => {
      const row = e.target && e.target.closest ? e.target.closest('.gsr') : null;
      if (!row) return;
      const idx = Number(row.getAttribute('data-gs-idx'));
      if (idx !== state.active) setActive(idx, false);
    });

    els.list.addEventListener('click', (e) => {
      const t = e.target;
      if (!t || !t.closest) return;
      const row = t.closest('.gsr');
      if (row) {
        const idx = Number(row.getAttribute('data-gs-idx'));
        const entry = state.visible[idx];
        if (entry) openResult(entry, { model: !!e.altKey });
        return;
      }
      const recent = t.closest('[data-gs-recent]');
      if (recent) { setQuery(recent.getAttribute('data-gs-recent')); return; }
      if (t.closest('[data-gs-recent-clear]')) { clearRecents(); render(); focusSearch(false); return; }
      const sug = t.closest('[data-gs-suggest]');
      if (sug) { setQuery(sug.getAttribute('data-gs-suggest')); return; }
      const sw = t.closest('[data-gs-switch]');
      if (sw) { setFilter(sw.getAttribute('data-gs-switch')); focusSearch(false); }
    });

    doc.addEventListener('pointerdown', (e) => {
      if (!state.open) return;
      if (els.root.contains(e.target)) return;
      closePanel(true);
    }, true);

    els.root.addEventListener('focusout', () => {
      global.setTimeout(() => {
        if (!state.open) return;
        const active = doc.activeElement;
        if (active && els.root.contains(active)) return;
        closePanel(false);
      }, 0);
    });

    doc.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      const key = e.key;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === 'k' || key === 'K')) {
        e.preventDefault();
        if (isModalOpen()) return;
        focusSearch(true);
        return;
      }
      if (key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTypingTarget(e.target) && !isModalOpen()) {
        e.preventDefault();
        focusSearch(true);
        return;
      }
      if (!state.open) return;
      const active = doc.activeElement;
      const inRoot = active === els.input || (active && els.root.contains(active));
      if (key === 'Escape' && inRoot) {
        e.preventDefault();
        e.stopPropagation();
        closePanel(true);
        return;
      }
      if (active !== els.input) return;
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        if (state.visible.length) setActive(state.active + (key === 'ArrowDown' ? 1 : -1), true);
      } else if (key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        const entry = state.visible[state.active];
        if (entry) openResult(entry, { model: !!e.altKey });
      }
    }, true);
  }

  /* ── boot / public API ──────────────────────── */
  function init() {
    state.recents = loadRecents();
    state.query = els.input.value || '';
    bindEvents();
    ensureIndex();
    els.root.classList.toggle('has-query', els.input.value.length > 0);
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
  else init();

  global.GlobalSearch = {
    focus: () => focusSearch(true),
    open: () => focusSearch(false),
    close: () => closePanel(true),
    isOpen: () => state.open,
    query: (q) => setQuery(q),
    setFilter,
    openResult,
    recents: () => state.recents.slice(),
    state,
    index: () => (ensureIndex() || []).map((en) => ({
      key: en.key, group: en.group, code: en.code, name: en.name,
      variant: en.variant, featured: !!en.featured
    })),
    search: (q) => {
      ensureIndex();
      const tokens = parseQuery(q);
      if (!tokens.length) return [];
      return searchEntries(tokens).map((r) => ({
        key: r.entry.key, group: r.entry.group, code: r.entry.code,
        name: r.entry.name, variant: r.entry.variant, score: Math.round(r.score)
      }));
    }
  };
})(typeof window !== 'undefined' ? window : this);
