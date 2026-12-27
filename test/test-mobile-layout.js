#!/usr/bin/env node
'use strict';

var fs = require('fs');
var path = require('path');
var vm = require('vm');

var built = fs.readFileSync(path.join(__dirname, '../iitc-plugin-area-portal-list.user.js'), 'utf8');
var s = built.replace(/\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==\s*/, '');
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
  return {
    length: nodes.length,
    0: nodes[0],
    jquery: true,
    nodes: nodes,
    empty: function () {
      nodes.forEach(function (n) {
        n.children = [];
        n.textContent = '';
      });
      return this;
    },
    append: function (child) {
      var kids = child && child.nodes ? child.nodes : [child];
      nodes.forEach(function (n) {
        kids.forEach(function (k) {
          if (k) n.children.push(k);
        });
      });
      return this;
    },
    text: function (value) {
      if (arguments.length === 0) return nodes[0] ? nodes[0].textContent : '';
      nodes.forEach(function (n) {
        n.textContent = value == null ? '' : String(value);
      });
      return this;
    },
    on: function (type, fn) {
      nodes.forEach(function (n) {
        n._listeners = n._listeners || {};
        n._listeners[type] = fn;
      });
      return this;
    },
    prop: function () {
      return this;
    },
    addClass: function () {
      return this;
    },
    css: function () {
      return this;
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
      return this;
    },
    attr: function () {
      return this;
    },
  };
}

function matches(node, sel) {
  if (!node || !sel) return false;
  if (sel.charAt(0) === '.') return (' ' + (node.className || '') + ' ').indexOf(' ' + sel.slice(1) + ' ') !== -1;
  return false;
}

function makeNode(tag) {
  return { tagName: tag, className: '', id: '', children: [], textContent: '', scrollTop: 0, style: {} };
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
      createElement: function (tag) {
        return makeNode(tag);
      },
      getElementById: function () {
        return null;
      },
    },
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    $: function (input) {
      if (typeof input === 'string') {
        if (input.charAt(0) !== '<') return fakeQuery([]);
        var node = makeNode('div');
        var cls = /class="([^"]+)"/.exec(input);
        if (cls) node.className = cls[1];
        return fakeQuery([node]);
      }
      if (input && input.nodes) return input;
      if (input && input.tagName) return fakeQuery([input]);
      return fakeQuery([]);
    },
  };
  sandbox.window.plugin.areaPortalList = {};
  vm.runInNewContext(wrapperSrc + '\nwrapper({});', sandbox, { timeout: 5000 });
  return sandbox.window.plugin.areaPortalList;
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

function childClasses(toolbar) {
  return (toolbar.children || []).map(function (ch) {
    return ch.className;
  });
}

var row = [{ guid: 'g1', title: 'Kept', level: 1, teamId: 0, health: null, resCount: 0, links: 0, fields: 0, ap: 0, lat: 24.3, lng: 109.4 }];

console.log('1. mobile window buttons sit on the far right of row 1');
var mobile = loadPlugin(true);
var host = makeNode('div');
host.className = 'mobile';
mobile.rows = row;
mobile.loadState = { loading: true, done: 22, total: 156, failed: 0, cancelled: false };
mobile.renderTable(host);
var toolbar = findClass(host, 'apl-toolbar')[0];
var left = findClass(host, 'apl-toolbar-left')[0];
var win = findClass(host, 'apl-toolbar-win')[0];
var right = findClass(host, 'apl-toolbar-right')[0];
ok(childClasses(toolbar).join(',') === 'apl-toolbar-left,apl-toolbar-win,apl-toolbar-right', 'mobile toolbar order is actions, window buttons, then status');
ok(texts(left).indexOf('刷新') !== -1 && texts(left).indexOf('导出') !== -1 && texts(left).indexOf('统计') !== -1 && texts(left).indexOf('EN') !== -1, '刷新, 导出, 统计, and EN stay in the left group');
ok(texts(left).indexOf('导出 CSV') === -1, 'mobile export button is labeled 导出');
ok(texts(left).indexOf('−') === -1 && texts(left).indexOf('+') === -1 && texts(left).indexOf('×') === -1, 'window buttons are not beside EN');
ok(texts(win).join('') === '−+×', '− + × are together in the window-button group');
ok(texts(right).join(' ').indexOf('加载瓦片 22/156') !== -1 && texts(right).indexOf('取消') !== -1, 'loading progress stays out of the window-button group');
ok(texts(win).indexOf('取消') === -1 && texts(win).indexOf('加载瓦片 22/156') === -1, 'progress does not sit between EN and − + ×');

mobile.loadState = { loading: false, done: 156, total: 156, failed: 3, cancelled: false };
mobile.failedTileIds = ['a', 'b', 'c'];
mobile.renderTable(host);
toolbar = findClass(host, 'apl-toolbar')[0];
win = findClass(host, 'apl-toolbar-win')[0];
right = findClass(host, 'apl-toolbar-right')[0];
ok(childClasses(toolbar).join(',') === 'apl-toolbar-left,apl-toolbar-win,apl-toolbar-right', 'failure state keeps the same mobile toolbar order');
ok(texts(win).join('') === '−+×', 'failure state leaves − + × in the window-button group');
ok(texts(right).join(' ').indexOf('有 3 个瓦片加载失败') !== -1 && texts(right).indexOf('继续加载') !== -1, 'failure notice and 继续加载 stay in the status group');
ok(texts(host).indexOf('重载') === -1 && findClass(host, 'apl-reload').length === 0, 'mobile toolbar has no 重载 button');
var failKids = (right.children || []).map(function (ch) { return ch.textContent; });
ok(failKids[failKids.length - 2] === '取消' && failKids[failKids.length - 1] === '继续加载', '继续加载 sits directly beside 取消 in the mobile status row');

mobile.loadState = { loading: false, done: 40, total: 156, failed: 8, cancelled: true };
mobile.failedTileIds = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
mobile.renderTable(host);
right = findClass(host, 'apl-toolbar-right')[0];
var cancelKids = (right.children || []).map(function (ch) { return ch.textContent; });
ok(texts(right).join(' ').indexOf('已取消加载') !== -1, 'a cancelled mobile load keeps the cancelled notice in the status row');
ok(cancelKids[cancelKids.length - 2] === '取消' && cancelKids[cancelKids.length - 1] === '继续加载', 'after cancel, 继续加载 stays beside 取消');
ok(texts(host).indexOf('重载') === -1, 'cancelled mobile status still has no 重载 button');
var resumed = 0;
mobile.reloadFailed = function () {
  resumed++;
};
var continueBtn = findClass(right, 'apl-continue')[0];
if (continueBtn && continueBtn._listeners && continueBtn._listeners.click) continueBtn._listeners.click();
ok(resumed === 1, '继续加载 resumes the failed or cancelled tiles');

mobile.loadState = null;
mobile.failedTileIds = [];
mobile.renderTable(host);
right = findClass(host, 'apl-toolbar-right')[0];
ok(right && right.children.length === 0, 'idle mobile status group is empty so it can stay off row 1');
ok(texts(findClass(host, 'apl-toolbar-win')[0]).join('') === '−+×', 'idle mobile toolbar still has − + ×');

console.log('2. mobile CSS pins the buttons and wraps status');
ok(built.indexOf('#areaportallist.mobile .apl-toolbar{width:100%;max-width:100vw;box-sizing:border-box;position:sticky;top:0;z-index:2;}') !== -1, 'mobile toolbar stays locked to the viewport width');
ok(built.indexOf('#areaportallist.mobile .apl-btn{padding:2px 6px;font-size:12px;}') !== -1, 'mobile toolbar buttons stay compact');
ok(built.indexOf('#areaportallist.mobile .table-container{overflow-x:auto;max-width:100%;}') !== -1, 'the wide portal table scrolls inside its own wrapper');
ok(built.indexOf('#areaportallist.mobile .apl-toolbar-win{display:flex;gap:4px;align-items:center;margin-left:auto;order:2;flex:0 0 auto;}') !== -1, 'mobile window buttons use margin-left auto on row 1');
ok(built.indexOf('#areaportallist.mobile .apl-toolbar-right{order:3;flex-basis:100%;margin-left:0;justify-content:flex-start;}') !== -1, 'mobile status wraps onto the next row');
ok(built.indexOf('#areaportallist.mobile .apl-toolbar-right:empty{display:none;}') !== -1, 'an empty mobile status group does not take a second row');
ok(built.indexOf('#areaportallist .apl-toolbar{display:flex;gap:6px;flex-wrap:wrap;align-items:center;justify-content:space-between;margin-bottom:6px;}') !== -1, 'desktop toolbar flex rule is unchanged');
ok(built.indexOf('#areaportallist .apl-toolbar-right{margin-left:auto;justify-content:flex-end;max-width:100%;}') !== -1, 'desktop status stays right-aligned on the toolbar');

console.log('3. desktop toolbar has no mobile window-button group');
var desk = loadPlugin(false);
var dhost = makeNode('div');
desk.rows = row;
desk.loadState = { loading: true, done: 3, total: 12, failed: 0, cancelled: false };
desk.renderTable(dhost);
ok(findClass(dhost, 'apl-toolbar-win').length === 0, 'desktop does not add the mobile window-button group');
ok(childClasses(findClass(dhost, 'apl-toolbar')[0]).join(',') === 'apl-toolbar-left,apl-toolbar-right', 'desktop toolbar stays left actions plus right status');
ok(texts(findClass(dhost, 'apl-toolbar-right')[0]).join(' ').indexOf('加载瓦片 3/12') !== -1, 'desktop progress stays on the right of the toolbar');
ok(texts(findClass(dhost, 'apl-toolbar-left')[0]).indexOf('−') === -1, 'desktop toolbar still has no − + ×');
desk.loadState = { loading: false, done: 12, total: 12, failed: 2, cancelled: false };
desk.failedTileIds = ['x', 'y'];
desk.renderTable(dhost);
var deskRight = texts(findClass(dhost, 'apl-toolbar-right')[0]);
ok(deskRight.indexOf('继续加载') !== -1 && deskRight.indexOf('取消') === -1, 'desktop failure row keeps 继续加载 and does not add 取消');

console.log('---');
console.log('passed=' + passed + ' failed=' + failed);
process.exit(failed ? 1 : 0);
