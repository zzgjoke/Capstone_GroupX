/* ============================================================
   NEXUS GEARWORKS · 模块内核 (Module Registry)
   ------------------------------------------------------------
   · 五个业务模块（overview / flow / equipment / quality / energy）
     通过 window.NexusModules.register({...}) 自注册
   · 合并模式：根目录 index.html 加载全部模块，动态生成左侧导航、
     顶部标签与右侧面板，并按注册顺序挂载
   · 拆分模式：modules/<id>/index.html 仅加载单个模块脚本，
     内核只生成该模块的导航与面板，共享场景与设计器仍可用

   模块划分三原则（前端侧）：
   1. 单一职责：每个 modules/<id>/module.js 只负责一个业务面板，
      通过 register() 提供 panelHtml + 生命周期钩子（mount/render/live/activate）。
   2. 松耦合：模块之间不互相引用，只通过内核传入的 host API 读写
      共享场景/数据/动作；内核本身不依赖任何具体模块实现。
   3. 可测试：createRegistry() 返回相互隔离的内核实例，validate()
      是纯函数，可在 tests/modules-test.html 中离线自测。
   ============================================================ */
(function () {
  'use strict';

  var VERSION = '1.1.0';
  var REQUIRED_META = ['eyebrow', 'title', 'kicker', 'heading', 'subline'];
  var OPTIONAL_HOOKS = ['mount', 'render', 'live', 'activate'];

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* 纯函数：校验模块注册元数据（及可选的 manifest.json 内容）是否完整一致 */
  function validate(mod, manifest) {
    var errors = [];
    if (!mod || typeof mod !== 'object') return ['module must be an object'];
    if (!mod.id || typeof mod.id !== 'string') errors.push('id required');
    if (typeof mod.order !== 'number' || !isFinite(mod.order) || mod.order <= 0) {
      errors.push('order must be a positive number');
    }
    if (!mod.tab || typeof mod.tab !== 'string') errors.push('tab required');
    if (typeof mod.icon !== 'string' || !mod.icon.trim()) errors.push('icon required');
    if (typeof mod.panelHtml !== 'string' || !mod.panelHtml.trim()) errors.push('panelHtml required');
    var meta = mod.meta;
    if (!meta || typeof meta !== 'object') {
      errors.push('meta required');
    } else {
      REQUIRED_META.forEach(function (key) {
        if (!meta[key] || typeof meta[key] !== 'string') errors.push('meta.' + key + ' required');
      });
    }
    OPTIONAL_HOOKS.forEach(function (hook) {
      if (mod[hook] != null && typeof mod[hook] !== 'function') {
        errors.push(hook + ' must be a function');
      }
    });
    if (manifest) {
      var id = manifest.id || (mod && mod.id);
      if (manifest.id !== mod.id) errors.push('manifest.id mismatch');
      if (manifest.order !== mod.order) errors.push('manifest.order mismatch');
      if (manifest.tab && manifest.tab !== mod.tab) errors.push('manifest.tab mismatch');
      if (id) {
        if (manifest.entry && manifest.entry !== 'modules/' + id + '/index.html') errors.push('manifest.entry mismatch');
        if (manifest.script && manifest.script !== 'modules/' + id + '/module.js') errors.push('manifest.script mismatch');
        if (manifest.style && manifest.style !== 'modules/' + id + '/module.css') errors.push('manifest.style mismatch');
      }
      if (manifest.kernel && manifest.kernel !== 'core/nexus-modules.js') errors.push('manifest.kernel mismatch');
      if (manifest.standalone !== true) errors.push('manifest.standalone must be true');
      if (manifest.dependencies) {
        ['styles.css', 'core/nexus-modules.js', 'app.js'].forEach(function (dep) {
          if (manifest.dependencies.indexOf(dep) < 0) errors.push('manifest.dependencies missing ' + dep);
        });
      }
    }
    return errors;
  }

  /* 工厂：每次调用返回一个相互隔离的注册表，便于单元测试与多实例挂载 */
  function createRegistry() {
    var items = [];
    var byId = Object.create(null);
    var mounted = false;

    function sorted() {
      return items.slice().sort(function (a, b) { return (a.order || 99) - (b.order || 99); });
    }

    function register(mod) {
      if (!mod || !mod.id) throw new Error('[NexusModules] module id required');
      if (byId[mod.id]) throw new Error('[NexusModules] duplicate module: ' + mod.id);
      byId[mod.id] = mod;
      items.push(mod);
      return mod;
    }

    function get(id) {
      return byId[id] || null;
    }

    function buildDom() {
      if (typeof document === 'undefined') return;
      var list = sorted();

      var railRoot = document.getElementById('railViews');
      if (railRoot) {
        railRoot.innerHTML = list.map(function (m) {
          return '<button type="button" class="rail-btn" data-view="' + esc(m.id) + '"'
            + ' aria-label="' + esc(m.railAria || m.railLabel || m.tab || m.id) + '"'
            + ' title="' + esc(m.railAria || m.railLabel || m.tab || m.id) + '">'
            + (m.icon || '') + '<span>' + esc(m.railLabel || m.tab || m.id) + '</span></button>';
        }).join('');
      }

      var tabRoot = document.getElementById('viewTabs');
      if (tabRoot) {
        tabRoot.innerHTML = list.map(function (m) {
          return '<button type="button" role="tab" data-view-tab="' + esc(m.id) + '"'
            + ' aria-selected="false">' + esc(m.tab || m.id) + '</button>';
        }).join('');
        tabRoot.hidden = list.length <= 1;
      }

      var paneRoot = document.getElementById('viewPanes');
      if (paneRoot) {
        list.forEach(function (m) {
          var pane = paneRoot.querySelector('[data-pane="' + m.id + '"]');
          if (!pane) {
            pane = document.createElement('div');
            pane.className = 'view-pane';
            pane.dataset.pane = m.id;
            pane.setAttribute('role', 'tabpanel');
            pane.hidden = true;
            paneRoot.appendChild(pane);
          }
          pane.innerHTML = m.panelHtml || '';
          m._root = pane;
        });
      } else {
        list.forEach(function (m) { m._root = null; });
      }
    }

    function mountAll(host) {
      if (mounted) return;
      mounted = true;
      var list = sorted();
      buildDom();
      list.forEach(function (m) {
        if (typeof m.mount === 'function') m.mount(m._root, host);
      });
    }

    function call(hook, host) {
      var extra = Array.prototype.slice.call(arguments, 2);
      sorted().forEach(function (m) {
        if (typeof m[hook] === 'function') {
          m[hook].apply(m, [m._root, host].concat(extra));
        }
      });
    }

    function invoke(id, hook, host) {
      var m = byId[id];
      if (!m || typeof m[hook] !== 'function') return undefined;
      var extra = Array.prototype.slice.call(arguments, 3);
      return m[hook].apply(m, [m._root, host].concat(extra));
    }

    function rootOf(id) {
      var m = byId[id];
      return m ? m._root : null;
    }

    return {
      register: register,
      get: get,
      list: sorted,
      ids: function () { return sorted().map(function (m) { return m.id; }); },
      size: function () { return items.length; },
      has: function (id) { return !!byId[id]; },
      mountAll: mountAll,
      call: call,
      invoke: invoke,
      rootOf: rootOf,
      validate: validate,
      version: VERSION
    };
  }

  var kernel = createRegistry();
  kernel.createRegistry = createRegistry;
  kernel.validate = validate;
  kernel.VERSION = VERSION;
  window.NexusModules = kernel;
})();
