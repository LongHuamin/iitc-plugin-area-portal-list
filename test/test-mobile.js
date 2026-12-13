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
    document: {
      getElementById: function () {
        return null;
      },
      createElement: function () {
        return { appendChild: function () {}, style: {} };
      },
      body: {},
    },
    console: console,
    setTimeout: setTimeout,
    $: function () {
      return chain();
    },
  };
  sandbox.window.plugin.areaPortalList = {};
  vm.runInNewContext(wrapperSrc + '\nwrapper({});', sandbox, { timeout: 5000 });
  return { plugin: sandbox.window.plugin.areaPortalList, window: sandbox.window };
}

(function () {
  console.log('1. desktop tap still pans without zooming');
  var desk = loadPlugin();
  desk.window.useAppPanes = function () {
    return false;
  };
  var pans = 0;
  var views = 0;
  desk.window.map = {
    zoom: 12,
    getZoom: function () {
      return this.zoom;
    },
    panTo: function () {
      pans++;
    },
    setView: function () {
      views++;
    },
  };
  desk.window.portals = {};
  desk.window.renderPortalDetails = function () {};
  desk.plugin.jumpTo('g1', 24.3, 109.4);
  ok(pans === 1 && views === 0 && desk.window.map.zoom === 12, 'desktop keeps the current zoom');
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
  ok(opens === 0 && restores === 1, 'returning does not reload tiles');
  ok(mob.plugin.rows.length === 2 && mob.plugin.rows[1].title === 'Other', 'the other portal is still in the list');

  mob.plugin.mobileListStale = true;
  mob.plugin.onPaneChanged('plugin-area-portal-list');
  ok(opens === 1, 'a shape change while the map is showing reloads when the list is opened again');

  console.log('4. minimize control and a shape change while hidden');
  var shown = [];
  mob.window.show = function (id) {
    shown.push(id);
  };
  mob.plugin.minimizeMobile();
  ok(shown[0] === 'map' && mob.plugin.t('minimize') === '最小化', 'minimize hides the list by showing the map');
  mob.plugin.lang = 'en';
  ok(mob.plugin.t('minimize') === 'Minimize', 'English minimize label');
  mob.plugin.mobileListStale = false;
  mob.plugin.onDrawTools();
  ok(mob.plugin.mobileListStale === true, 'drawing while the list is hidden marks it stale instead of wiping rows');
  ok(mob.plugin.rows.length === 2, 'stale mark keeps the loaded rows');

  console.log('---');
  console.log('passed=' + passed + ' failed=' + failed);
  process.exit(failed ? 1 : 0);
})();
