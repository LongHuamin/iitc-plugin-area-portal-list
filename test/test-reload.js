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
var failedN = 0;
function ok(cond, msg) {
  if (cond) {
    passed++;
    console.log('  ok  ' + msg);
  } else {
    failedN++;
    console.log('  FAIL  ' + msg);
  }
}

function loadPlugin() {
  var sandbox = {
    window: { plugin: function () {}, bootPlugins: null, iitcLoaded: false },
    document: { createElement: function () { return { appendChild: function () {}, style: {} }; } },
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
  };
  sandbox.window.plugin.areaPortalList = {};
  vm.runInNewContext(wrapperSrc + '\nwrapper({});', sandbox, { timeout: 5000 });
  var plugin = sandbox.window.plugin.areaPortalList;
  plugin.tileRetryPauseMs = 0;
  return plugin;
}

function portalArray(title, latE6, lngE6) {
  return ['p', 'E', latE6, lngE6, 5, 85, 8, 'img', title, [], false, false, null, 123];
}

function entity(guid, title, latE6, lngE6) {
  return [guid, null, portalArray(title, latE6, lngE6)];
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

function countId(calls, id) {
  var n = 0;
  for (var i = 0; i < calls.length; i++) if (calls[i].indexOf(id) !== -1) n++;
  return n;
}

(async function () {
  console.log('1. normal load requests every bounds tile');
  var plugin = loadPlugin();
  var calls = [];
  plugin.libs.geo.tileIdsForBounds = function () {
    return ['corner', 'center'];
  };
  plugin.collectShapes = function () {
    return shapes;
  };
  plugin.collectFromMap = function () {
    return [];
  };
  plugin.postAjaxPromise = function (_action, data) {
    calls.push(data.tileKeys.slice());
    var map = {};
    data.tileKeys.forEach(function (id) {
      map[id] = { gameEntities: [entity('g-' + id, id, 24300000, 109400000)] };
    });
    return Promise.resolve({ result: { map: map } });
  };
  var built = await plugin.buildRows();
  plugin.storeLoad(built);
  ok(countId(calls, 'corner') >= 1 && countId(calls, 'center') >= 1, 'refresh loads every tile in the bounding rectangle');
  ok(plugin.t('continueLoad') === '继续加载', 'button label is 继续加载');
  plugin.lang = 'en';
  ok(plugin.t('continueLoad') === 'Continue', 'English pack labels the button Continue');
  ok(plugin.t('reloadFailed') !== '重载', 'the old 重载 label is gone');

  console.log('2. 重载 merges a new portal and leaves successful tiles alone');
  var plugin2 = loadPlugin();
  plugin2.tileAutoRetryRounds = 1;
  var calls2 = [];
  var attempts2 = Object.create(null);
  var renders = 0;
  var originalRows = [{ guid: 'g-kept', title: 'Kept Portal', links: 4 }];
  plugin2.rows = originalRows;
  plugin2.keptTilePortals = [{ guid: 'g-kept', title: 'Kept Portal', lat: 24.3, lng: 109.4, latE6: 24300000, lngE6: 109400000, teamId: 2 }];
  plugin2.failedTileIds = ['miss'];
  plugin2.lastShapes = shapes;
  plugin2.loadState = { loading: false, failed: 1, cancelled: false };
  plugin2.collectFromMap = function () { return []; };
  plugin2.renderTable = function () { renders++; };
  plugin2.syncFailChrome = function () {};
  plugin2.updateDialogTitle = function () {};
  plugin2.postAjaxPromise = function (_action, data) {
    calls2.push(data.tileKeys.slice());
    var map = {};
    data.tileKeys.forEach(function (id) {
      attempts2[id] = (attempts2[id] || 0) + 1;
      if (id !== 'miss') map[id] = { gameEntities: [entity('g-other', 'Other', 24300000, 109400000)] };
      else if (attempts2[id] <= 6) map[id] = { error: 'RETRY' };
      else map[id] = { gameEntities: [entity('g-new', 'New Portal', 24310000, 109500000)] };
    });
    return Promise.resolve({ result: { map: map } });
  };
  await plugin2.reloadFailed();
  var titles = plugin2.rows.map(function (r) { return r.title; });
  ok(countId(calls2, 'miss') === 7, 'failed tile is loaded again, including the automatic retry');
  ok(calls2.every(function (keys) { return keys.length === 1 && keys[0] === 'miss'; }), 'successful tiles are not requested');
  ok(renders >= 1, 'the portal list is redrawn when a new portal arrives');
  ok(titles.indexOf('Kept Portal') !== -1 && titles.indexOf('New Portal') !== -1, 'new portal is merged and the old one stays');
  ok(plugin2.failedTileIds.length === 0, 'no failures remain, so 继续加载 would be hidden');

  console.log('3. no new portals leaves the list, but the warning follows the failures');
  var plugin3 = loadPlugin();
  plugin3.tileAutoRetryRounds = 1;
  var calls3 = [];
  var renders3 = 0;
  var syncs3 = 0;
  var kept = [{ guid: 'g-kept', title: 'Kept Portal', links: 4 }];
  plugin3.rows = kept;
  plugin3.keptTilePortals = [{ guid: 'g-kept', title: 'Kept Portal', lat: 24.3, lng: 109.4, latE6: 24300000, lngE6: 109400000, teamId: 2 }];
  plugin3.failedTileIds = ['miss', 'still'];
  plugin3.lastShapes = shapes;
  plugin3.loadState = { loading: false, failed: 2, cancelled: false };
  plugin3.collectFromMap = function () { return []; };
  plugin3.renderTable = function () { renders3++; };
  plugin3.syncFailChrome = function () { syncs3++; };
  plugin3.updateDialogTitle = function () {};
  plugin3.postAjaxPromise = function (_action, data) {
    calls3.push(data.tileKeys.slice());
    var map = {};
    data.tileKeys.forEach(function (id) {
      if (id === 'miss') map[id] = { gameEntities: [] };
      else map[id] = { error: 'NO' };
    });
    return Promise.resolve({ result: { map: map } });
  };
  await plugin3.reloadFailed();
  ok(renders3 === 0, 'portal list is not redrawn when no new portal was found');
  ok(plugin3.rows === kept && plugin3.rows[0].links === 4, 'already loaded portal row stays as it was');
  ok(syncs3 > 0, 'failure chrome is updated without redrawing the list');
  ok(plugin3.failedTileIds.length === 1 && plugin3.failedTileIds[0] === 'still', 'warning count is the remaining failed tile');
  ok(plugin3.loadState.loading === false && plugin3.loadState.failed === 1, 'finished state still reports the remaining failure');
  ok(countId(calls3, 'miss') >= 1 && countId(calls3, 'still') >= 1, 'both failed tiles were requested');
  var sawKept = calls3.some(function (keys) { return keys.indexOf('g-kept') !== -1 || keys.indexOf('corner') !== -1; });
  ok(!sawKept, 'already successful tiles are not in the reload requests');

  console.log('---');
  console.log('passed=' + passed + ' failed=' + failedN);
  process.exit(failedN ? 1 : 0);
})().catch(function (e) {
  console.error(e.stack || e);
  process.exit(1);
});
