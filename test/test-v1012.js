#!/usr/bin/env node
'use strict';

var fs = require('fs');
var path = require('path');
var vm = require('vm');

var s = fs.readFileSync(path.join(__dirname, '../iitc-plugin-area-portal-list.user.js'), 'utf8');
s = s.replace(/\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==\s*/, '');
var start = s.indexOf('function wrapper(plugin_info)');
var end = s.indexOf('\nvar script = document.createElement');
var wrapperSrc = s.slice(start, end);

var passed = 0;
var failed = 0;
function ok(cond, msg) {
  if (cond) {
    passed++;
    console.log('  ok  ' + msg);
  } else {
    failed++;
    console.log('  FAIL  ' + msg);
  }
}

function fakeQuery(nodes) {
  nodes = nodes || [];
  var api = {
    length: nodes.length,
    0: nodes[0],
    jquery: true,
    nodes: nodes,
    empty: function () {
      nodes.forEach(function (n) {
        n.children = [];
        n.textContent = '';
      });
      return api;
    },
    append: function (child) {
      var kids = child && child.nodes ? child.nodes : [child];
      nodes.forEach(function (n) {
        kids.forEach(function (k) {
          if (k) n.children.push(k);
        });
      });
      return api;
    },
    text: function (value) {
      if (arguments.length === 0) return nodes[0] ? nodes[0].textContent : '';
      nodes.forEach(function (n) {
        n.textContent = value == null ? '' : String(value);
      });
      return api;
    },
    on: function () {
      return api;
    },
    prop: function () {
      return api;
    },
    addClass: function (name) {
      nodes.forEach(function (n) {
        n.className = (n.className ? n.className + ' ' : '') + name;
      });
      return api;
    },
    css: function () {
      return api;
    },
    find: function (sel) {
      var found = [];
      function walk(n) {
        (n.children || []).forEach(function (ch) {
          if (matches(ch, sel)) found.push(ch);
          walk(ch);
        });
      }
      nodes.forEach(walk);
      return fakeQuery(found);
    },
    children: function (sel) {
      var found = [];
      nodes.forEach(function (n) {
        (n.children || []).forEach(function (ch) {
          if (!sel || matches(ch, sel)) found.push(ch);
        });
      });
      return fakeQuery(found);
    },
    first: function () {
      return fakeQuery(nodes.slice(0, 1));
    },
    remove: function () {
      return api;
    },
    attr: function () {
      return api;
    },
  };
  return api;
}

function matches(node, sel) {
  if (!node || !sel) return false;
  if (sel.charAt(0) === '.') return (' ' + (node.className || '') + ' ').indexOf(' ' + sel.slice(1) + ' ') !== -1;
  if (sel.charAt(0) === '#') return node.id === sel.slice(1);
  return node.tagName === sel;
}

function makeNode(tag) {
  return { tagName: tag, className: '', id: '', children: [], textContent: '', scrollTop: 0, style: {} };
}

function installDom(sandbox) {
  sandbox.document.createElement = function (tag) {
    return makeNode(tag);
  };
  sandbox.$ = function (input) {
    if (typeof input === 'string') {
      var node = makeNode(input.replace(/[<>]/g, '') || 'div');
      var cls = /class="([^"]+)"/.exec(input);
      if (cls) node.className = cls[1];
      var id = /id="([^"]+)"/.exec(input);
      if (id) node.id = id[1];
      if (input.charAt(0) !== '<') return fakeQuery([]);
      return fakeQuery([node]);
    }
    if (input && input.nodes) return input;
    if (input && input.tagName) return fakeQuery([input]);
    return fakeQuery([]);
  };
}

function loadPlugin(mobile) {
  var sandbox = {
    window: {
      plugin: function () {},
      bootPlugins: null,
      iitcLoaded: false,
      useAppPanes: function () {
        return !!mobile;
      },
    },
    document: {
      createElement: function () {
        return makeNode('div');
      },
      getElementById: function () {
        return null;
      },
    },
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
  };
  installDom(sandbox);
  sandbox.window.plugin.areaPortalList = {};
  vm.runInNewContext(wrapperSrc + '\nwrapper({});', sandbox, { timeout: 5000 });
  return { plugin: sandbox.window.plugin.areaPortalList, sandbox: sandbox };
}

function texts(node, out) {
  out = out || [];
  if (!node) return out;
  if (node.textContent) out.push(node.textContent);
  (node.children || []).forEach(function (ch) {
    texts(ch, out);
  });
  return out;
}

function findClass(node, cls, out) {
  out = out || [];
  if (!node) return out;
  if ((' ' + (node.className || '') + ' ').indexOf(' ' + cls + ' ') !== -1) out.push(node);
  (node.children || []).forEach(function (ch) {
    findClass(ch, cls, out);
  });
  return out;
}

function portalArray(title, latE6, lngE6) {
  return ['p', 'E', latE6, lngE6, 5, 85, 8, 'img', title, [], false, false, null, 123];
}

var shapes = [
  {
    type: 'polygon',
    latLngs: [
      { lat: 24, lng: 109 },
      { lat: 24, lng: 110 },
      { lat: 25, lng: 110 },
      { lat: 25, lng: 109 },
    ],
  },
];

(async function () {
  console.log('1. toolbar holds progress and failure actions');
  var ui = loadPlugin(false);
  var host = makeNode('div');
  host.id = 'areaportallist';
  ui.plugin.rows = [{ guid: 'g1', title: 'Kept', level: 1, teamId: 0, health: null, resCount: 0, links: 0, fields: 0, ap: 0, lat: 24.3, lng: 109.4 }];
  ui.plugin.loadState = { loading: true, done: 3, total: 12, failed: 0, cancelled: false };
  ui.plugin.renderTable(host);
  var toolbar = findClass(host, 'apl-toolbar')[0];
  var left = findClass(host, 'apl-toolbar-left')[0];
  var right = findClass(host, 'apl-toolbar-right')[0];
  ok(toolbar && left && right, 'toolbar has a left group and a right group');
  ok(texts(left).indexOf('刷新') !== -1 && texts(left).indexOf('导出') !== -1 && texts(left).indexOf('统计') !== -1, 'refresh, export, and stats stay on the left');
  ok(texts(left).indexOf('导出 CSV') === -1, 'export button is no longer labeled 导出 CSV');
  ok(texts(right).join(' ').indexOf('加载瓦片 3/12') !== -1, 'loading progress is on the right of the toolbar');
  ok(texts(right).indexOf('取消') !== -1, 'cancel sits with the loading progress');
  ok(findClass(host, 'apl-status').length === 1 && findClass(host, 'apl-status')[0] !== host.children[1], 'progress is not a separate banner under the toolbar');
  ok(texts(host).indexOf('重载') === -1 && findClass(host, 'apl-reload').length === 0, 'the 重载 button is gone');

  ui.plugin.loadState = { loading: false, done: 12, total: 12, failed: 12, cancelled: false };
  ui.plugin.failedTileIds = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'];
  ui.plugin.renderTable(host);
  right = findClass(host, 'apl-toolbar-right')[0];
  var rightText = texts(right).join(' ');
  ok(rightText.indexOf('有 12 个瓦片加载失败，列表可能不完整。') !== -1, 'failure notice is on the right of the toolbar');
  ok(texts(right).indexOf('继续加载') !== -1, '继续加载 follows the failure notice');
  ok(findClass(host, 'apl-warn').length === 1 && host.children.length > 1 && findClass(host.children[1], 'apl-warn').length === 0, 'failure notice is not a separate banner row');
  ui.plugin.lang = 'en';
  ui.plugin.loadState = { loading: true, done: 3, total: 12, failed: 0, cancelled: false };
  ui.plugin.failedTileIds = [];
  ui.plugin.renderTable(host);
  right = findClass(host, 'apl-toolbar-right')[0];
  ok(texts(right).join(' ').indexOf('Loading tiles 3/12') !== -1 && texts(right).indexOf('Cancel') !== -1, 'English progress and Cancel stay on the toolbar');
  ui.plugin.loadState = { loading: false, done: 12, total: 12, failed: 2, cancelled: false };
  ui.plugin.failedTileIds = ['x', 'y'];
  ui.plugin.renderTable(host);
  right = findClass(host, 'apl-toolbar-right')[0];
  ok(texts(right).indexOf('Continue') !== -1, 'English failure action is Continue');

  var mobile = loadPlugin(true);
  var mhost = makeNode('div');
  mobile.plugin.rows = ui.plugin.rows;
  mobile.plugin.loadState = { loading: true, done: 1, total: 4, failed: 0, cancelled: false };
  mobile.plugin.renderTable(mhost);
  var mleft = texts(findClass(mhost, 'apl-toolbar-left')[0]);
  var mwin = texts(findClass(mhost, 'apl-toolbar-win')[0]);
  ok(mleft.indexOf('刷新') !== -1 && mleft.indexOf('EN') !== -1 && mleft.indexOf('−') === -1, 'mobile left group keeps 刷新 and EN without the window buttons');
  ok(mwin.indexOf('−') !== -1 && mwin.indexOf('+') !== -1 && mwin.indexOf('×') !== -1, 'mobile toolbar still has − + ×');
  ok(texts(findClass(mhost, 'apl-toolbar-right')[0]).join(' ').indexOf('加载瓦片 1/4') !== -1, 'mobile progress stays in the status group');

  var scrolled = makeNode('div');
  var oldBox = makeNode('div');
  oldBox.className = 'table-container';
  oldBox.scrollTop = 48;
  scrolled.children.push(oldBox);
  scrolled.scrollTop = 12;
  ui.plugin.lang = 'zh';
  ui.plugin.rows = [{ guid: 'g1', title: 'Kept', level: 1, teamId: 0, health: null, resCount: 0, links: 0, fields: 0, ap: 0, lat: 24.3, lng: 109.4 }];
  ui.plugin.loadState = { loading: true, done: 4, total: 12, failed: 0, cancelled: false };
  ui.plugin.renderTable(scrolled);
  var newBox = findClass(scrolled, 'table-container')[0];
  ok(scrolled.scrollTop === 12 && newBox && newBox.scrollTop === 48, 'redrawing the list keeps the table scroll position');

  console.log('2. portals appear before every tile finishes');
  var plugin = loadPlugin(false).plugin;
  plugin.tileRetryPauseMs = 0;
  plugin.libs.geo.tileIdsForBounds = function () {
    var ids = [];
    for (var i = 0; i < 26; i++) ids.push('t' + i);
    return ids;
  };
  plugin.collectShapes = function () {
    return shapes;
  };
  plugin.collectFromMap = function () {
    return [];
  };
  var release;
  var gate = new Promise(function (resolve) {
    release = resolve;
  });
  plugin.postAjaxPromise = function (_action, data) {
    var map = {};
    var slow = data.tileKeys.indexOf('t25') !== -1;
    data.tileKeys.forEach(function (id) {
      var n = Number(id.slice(1));
      map[id] = { gameEntities: [['g-' + id, null, portalArray('Portal ' + id, 24300000 + n, 109400000)]] };
    });
    if (slow) return gate.then(function () { return { result: { map: map } }; });
    return Promise.resolve({ result: { map: map } });
  };
  var partialCounts = [];
  var builtPromise = plugin.buildRows({
    onPartial: function (partial) {
      partialCounts.push((partial.rows || []).length);
    },
  });
  await new Promise(function (resolve) {
    setTimeout(resolve, 30);
  });
  ok(partialCounts.some(function (n) { return n > 0 && n < 26; }), 'some portals are published before the last tile finishes');
  release();
  var built = await builtPromise;
  ok(built.rows.length === 26, 'the finished list includes portals from every tile');

  console.log('3. dragged dialog is not repositioned after load');
  var desk = loadPlugin(false);
  var positions = [];
  var dialog = {
    options: {},
    dialog: function (cmd, key, value) {
      if (cmd === 'option' && arguments.length >= 3) {
        dialog.options[key] = value;
        if (key === 'position') positions.push(value);
        return dialog;
      }
      if (cmd === 'option') return dialog.options[key];
      if (cmd === 'widget') return { draggable: function () { return this; }, on: function () {} };
      return dialog;
    },
  };
  desk.plugin._dialogDragged = true;
  desk.plugin.fitDesktopDialog(dialog);
  ok(positions.length === 0 && typeof dialog.options.maxHeight === 'number', 'a dragged dialog keeps its place and still gets a max height');
  desk.plugin._dialogDragged = false;
  desk.plugin.fitDesktopDialog(dialog, { keepPosition: true });
  ok(positions.length === 0, 'a mid-load fit does not move the dialog');
  desk.plugin.fitDesktopDialog(dialog);
  ok(positions.length === 1 && positions[0].at === 'center+100 center', 'an undragged dialog is still placed 100px right of center');

  console.log('---');
  console.log('passed=' + passed + ' failed=' + failed);
  process.exit(failed ? 1 : 0);
})().catch(function (e) {
  console.error(e.stack || e);
  process.exit(1);
});
