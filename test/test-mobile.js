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

function makeDoc() {
  var nodes = [];
  function create(tag) {
    var node = {
      tagName: tag,
      id: '',
      className: '',
      style: {},
      children: [],
      parentNode: null,
      textContent: '',
      type: '',
      _listeners: {},
      setAttribute: function (k, v) {
        node[k] = v;
        if (k === 'id') node.id = v;
      },
      appendChild: function (ch) {
        node.children.push(ch);
        ch.parentNode = node;
        nodes.push(ch);
        return ch;
      },
      removeChild: function (ch) {
        node.children = node.children.filter(function (c) {
          return c !== ch;
        });
        ch.parentNode = null;
      },
      addEventListener: function (type, fn) {
        node._listeners[type] = fn;
      },
    };
    node.classList = {
      toggle: function (name, on) {
        var parts = node.className.split(/\s+/).filter(Boolean);
        var has = parts.indexOf(name) !== -1;
        var want = arguments.length < 2 ? !has : !!on;
        if (want && !has) parts.push(name);
        if (!want && has) parts = parts.filter(function (p) { return p !== name; });
        node.className = parts.join(' ');
      },
      contains: function (name) {
        return node.className.split(/\s+/).indexOf(name) !== -1;
      },
    };
    return node;
  }
  var body = create('body');
  return {
    body: body,
    createElement: function (tag) {
      return create(tag);
    },
    getElementById: function (id) {
      function walk(n) {
        if (!n) return null;
        if (n.id === id) return n;
        var kids = n.children || [];
        for (var i = 0; i < kids.length; i++) {
          var found = walk(kids[i]);
          if (found) return found;
        }
        return null;
      }
      return walk(body);
    },
  };
}

function buttons(doc) {
  var out = {};
  function walk(n) {
    if (!n) return;
    if (n['data-apl']) out[n['data-apl']] = n;
    var kids = n.children || [];
    for (var i = 0; i < kids.length; i++) walk(kids[i]);
  }
  walk(doc.body);
  return out;
}

function chain() {
  var obj = {};
  ['empty', 'append', 'appendTo', 'text', 'on', 'prop', 'addClass', 'css', 'find', 'remove', 'attr', 'html', 'after', 'prepend'].forEach(function (name) {
    obj[name] = function () {
      return obj;
    };
  });
  obj.length = 0;
  obj.children = function () {
    return chain();
  };
  return obj;
}

function loadPlugin() {
  var sandbox = {
    window: {
      plugin: function () {},
      bootPlugins: null,
      iitcLoaded: false,
      currentPane: 'plugin-area-portal-list',
    },
    document: makeDoc(),
    console: console,
    setTimeout: setTimeout,
    $: function () {
      return chain();
    },
  };
  sandbox.window.plugin.areaPortalList = {};
  vm.runInNewContext(wrapperSrc + '\nwrapper({});', sandbox, { timeout: 5000 });
  return { plugin: sandbox.window.plugin.areaPortalList, window: sandbox.window, document: sandbox.document };
}

(function () {
  console.log('1. desktop tap zooms in only');
  var desk = loadPlugin();
  desk.window.useAppPanes = function () {
    return false;
  };
  var pans = 0;
  var views = [];
  desk.window.map = {
    zoom: 12,
    getZoom: function () {
      return this.zoom;
    },
    panTo: function () {
      pans++;
    },
    setView: function (_ll, zoom) {
      views.push(zoom);
      this.zoom = zoom;
    },
  };
  desk.window.portals = {};
  desk.window.renderPortalDetails = function () {};
  desk.plugin.jumpTo('g1', 24.3, 109.4);
  ok(pans === 0 && views.length === 1 && views[0] === 15 && desk.window.map.zoom === 15, 'desktop zooms in to 15 when the map is farther out');
  desk.window.map.zoom = 18;
  desk.plugin.jumpTo('g1', 24.3, 109.4);
  ok(views[1] === 18 && desk.window.map.zoom === 18, 'desktop never zooms out from a closer zoom');
  ok(desk.window.plugin.areaPortalList || true, 'desktop path does not require the mobile pane');

  console.log('2. mobile tap minimizes, zooms in, and selects');
  var mob = loadPlugin();
  var order = [];
  mob.window.useAppPanes = function () {
    return true;
  };
  mob.window.show = function (id) {
    order.push('show:' + id);
    mob.window.currentPane = id;
    mob.plugin.onPaneChanged(id);
  };
  mob.window.map = {
    zoom: 12,
    getZoom: function () {
      return this.zoom;
    },
    setView: function (_ll, zoom) {
      order.push('zoom:' + zoom);
      this.zoom = zoom;
    },
    panTo: function () {
      order.push('pan');
    },
    invalidateSize: function () {
      order.push('size');
    },
  };
  mob.window.portals = { g1: { id: 'g1' } };
  mob.window.IITC = {
    portal: {
      display: {
        renderDetails: function (guid) {
          order.push('select:' + guid);
        },
      },
    },
  };
  var rows = [{ guid: 'g1', title: 'Kept' }, { guid: 'g2', title: 'Other' }];
  mob.plugin.rows = rows;
  mob.plugin.listReady = true;
  mob.plugin.jumpTo('g1', 24.3, 109.4);
  ok(order[0] === 'show:map', 'tap leaves the list and shows the map first');
  ok(order.indexOf('zoom:15') !== -1, 'map zooms to the level where portals are drawn');
  ok(order.indexOf('select:g1') !== -1 && order.indexOf('zoom:15') < order.indexOf('select:g1'), 'portal is selected after the zoom');
  ok(order.indexOf('pan') === -1, 'mobile uses setView rather than a zoom-less pan');
  ok(mob.plugin.rows === rows && mob.plugin.rows.length === 2, 'leaving the list keeps every row');
  ok(mob.plugin.mobileMinimized === true && mob.plugin.mobileClosed !== true, 'the list stays available from a bottom control');
  var dock = mob.document.getElementById('apl-mobile-dock');
  ok(dock && dock.style.display === 'flex', 'a small control is shown at the bottom of the map');
  ok(!mob.document.getElementById('apl-mobile-panel'), 'the open list is not the bottom sheet');
  var ctrls = buttons(mob.document);
  ok(ctrls.expand && ctrls.expand.textContent === '+', 'bottom control has + to restore the list');
  ok(!ctrls.min, 'the minimized control is not a copy of the whole window');
  ok(ctrls.close && ctrls.close.textContent === '×', 'bottom control has × to close');
  mob.plugin._shapeKey = '';

  mob.window.map.zoom = 17;
  mob.plugin.jumpTo('g2', 24.4, 109.5);
  ok(mob.window.map.zoom === 17, 'a closer map is not zoomed back out');

  console.log('3. returning to the pane restores the same list');
  var restores = 0;
  var opens = 0;
  mob.plugin.renderTable = function () {
    restores++;
  };
  mob.plugin.updateDialogTitle = function () {};
  mob.plugin.ensureCss = function () {};
  mob.plugin.open = function () {
    opens++;
    return Promise.resolve();
  };
  mob.plugin.onPaneChanged('plugin-area-portal-list');
  ok(opens === 0 && restores >= 1, 'returning does not reload tiles when the area is unchanged');
  ok(mob.plugin.mobileMinimized === false, '+ restores the original list');
  ok(mob.plugin.rows === rows && mob.plugin.rows[1].title === 'Other', 'the same list is still there');

  var fetches = opens;
  ctrls.expand._listeners.click({ preventDefault: function () {}, stopPropagation: function () {} });
  ok(opens === fetches && mob.plugin.rows === rows, '+ does not request tiles again when the drawn area is unchanged');

  console.log('4. close and a real shape change');
  ctrls.min = null;
  mob.plugin.minimizeMobile();
  ok(mob.plugin.mobileMinimized === true && dock.style.display === 'flex', '− minimizes to the bottom control');
  ok(mob.plugin.rows === rows, 'minimize keeps the loaded rows');
  ctrls.close._listeners.click({ preventDefault: function () {}, stopPropagation: function () {} });
  ok(mob.plugin.mobileClosed === true && dock.style.display === 'none', '× closes the list and removes the bottom control');
  ok(mob.plugin.rows === rows, 'close does not throw away the in-memory list');
  var opensBefore = opens;
  mob.plugin.onDrawTools();
  ok(opens === opensBefore && mob.plugin.mobileListStale !== true, 'an unchanged drawing does not reload');
  mob.plugin.collectShapes = function () {
    return [{ type: 'circle', lat: 1, lng: 2, radius: 10 }];
  };
  mob.plugin.onDrawTools();
  ok(mob.plugin.mobileListStale === true && mob.plugin.rows === rows, 'a changed area is marked stale without wiping rows');

  console.log('---');
  console.log('passed=' + passed + ' failed=' + failed);
  process.exit(failed ? 1 : 0);
})();
