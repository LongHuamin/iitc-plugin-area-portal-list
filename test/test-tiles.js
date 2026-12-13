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

function loadPlugin() {
  var sandbox = {
    window: {
      plugin: function () {},
      bootPlugins: null,
      iitcLoaded: false,
    },
    document: {
      createElement: function () {
        return { appendChild: function () {}, style: {} };
      },
    },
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

function countKeys(calls, id) {
  var n = 0;
  for (var i = 0; i < calls.length; i++) {
    if (calls[i].indexOf(id) !== -1) n++;
  }
  return n;
}

function hasMarker(buckets, marker) {
  return buckets.some(function (bucket) {
    return bucket.indexOf(marker) !== -1;
  });
}

function portalArray(title, latE6, lngE6) {
  return ['p', 'E', latE6, lngE6, 5, 85, 8, 'img', title, [], false, false, null, 123];
}

(async function () {
  console.log('1. automatic retry keeps successful tiles');
  var plugin = loadPlugin();
  var calls = [];
  var attempts = Object.create(null);
  plugin.postAjaxPromise = function (_action, data) {
    var keys = data.tileKeys.slice();
    calls.push(keys);
    var map = {};
    keys.forEach(function (id) {
      attempts[id] = (attempts[id] || 0) + 1;
      if (id === 'good') map[id] = { gameEntities: ['good-portal'] };
      else if (id === 'empty') map[id] = { gameEntities: [] };
      else if (id === 'flaky') {
        // First pass uses 6 tries (the request plus MAX_RETRY). The next try is the automatic pass.
        if (attempts[id] <= 6) map[id] = { error: 'RETRY' };
        else map[id] = { gameEntities: ['flaky-portal'] };
      } else map[id] = { error: 'NO' };
    });
    return Promise.resolve({ result: { map: map } });
  };

  var result = await plugin.loadTiles(['good', 'empty', 'flaky', 'bad']);
  ok(countKeys(calls, 'good') === 1, 'successful tile is requested once');
  ok(countKeys(calls, 'empty') === 1, 'empty successful tile is not requested again');
  ok(attempts.flaky === 7, 'failed tile is retried on a later automatic pass: ' + attempts.flaky);
  ok(attempts.bad === 12, 'a tile that keeps failing stops after the bounded retry: ' + attempts.bad);
  ok(result.failed.indexOf('bad') !== -1 && result.failed.indexOf('good') === -1, 'only the still-failed tile is reported');
  ok(result.cancelled === false, 'a finished retry is not marked cancelled');
  ok(hasMarker(result.entitiesBuckets, 'good-portal'), 'portals from the successful tile are kept');
  ok(hasMarker(result.entitiesBuckets, 'flaky-portal'), 'portals from the retried tile are added');

  console.log('2. cancel stops further retries');
  var plugin2 = loadPlugin();
  var calls2 = [];
  plugin2.postAjaxPromise = function (_action, data) {
    var keys = data.tileKeys.slice();
    calls2.push(keys);
    if (keys.indexOf('bad') !== -1) plugin2.cancelFlag = true;
    var map = {};
    keys.forEach(function (id) {
      if (id === 'good') map[id] = { gameEntities: ['good-portal'] };
      else map[id] = { error: 'NO' };
    });
    return Promise.resolve({ result: { map: map } });
  };
  var cancelled = await plugin2.loadTiles(['good', 'bad']);
  ok(cancelled.cancelled === true, 'cancel is reported');
  ok(countKeys(calls2, 'good') === 1, 'cancel does not request the loaded tile again');
  ok(countKeys(calls2, 'bad') === 1, 'cancel does not keep retrying the failed tile');
  ok(hasMarker(cancelled.entitiesBuckets, 'good-portal'), 'cancel keeps portals already loaded');
  ok(cancelled.failed.indexOf('bad') !== -1, 'the tile that did not load is still incomplete');

  console.log('3. buildRows keeps data across the automatic retry');
  var plugin3 = loadPlugin();
  var calls3 = [];
  var attempts3 = Object.create(null);
  plugin3.libs.geo.tileIdsForBounds = function () {
    return ['good', 'flaky'];
  };
  plugin3.collectShapes = function () {
    return [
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
  };
  plugin3.collectFromMap = function () {
    return [];
  };
  plugin3.postAjaxPromise = function (_action, data) {
    var keys = data.tileKeys.slice();
    calls3.push(keys);
    var map = {};
    keys.forEach(function (id) {
      attempts3[id] = (attempts3[id] || 0) + 1;
      if (id === 'good') map[id] = { gameEntities: [['g-kept', null, portalArray('Kept Portal', 24300000, 109400000)]] };
      else if (attempts3[id] <= 6) map[id] = { error: 'RETRY' };
      else map[id] = { gameEntities: [['g-retry', null, portalArray('Retried Portal', 24310000, 109500000)]] };
    });
    return Promise.resolve({ result: { map: map } });
  };
  var built = await plugin3.buildRows();
  var titles = built.rows.map(function (r) {
    return r.title;
  });
  ok(attempts3.good === 1, 'buildRows does not request the successful tile again');
  ok(attempts3.flaky === 7, 'buildRows automatically retries the failed tile');
  ok(titles.indexOf('Kept Portal') !== -1, 'portal from the successful tile stays in the list');
  ok(titles.indexOf('Retried Portal') !== -1, 'portal from the retried tile is included');
  ok(!built.fetchResult.cancelled && built.fetchResult.failed.length === 0, 'both tiles succeeded, so the list is complete');

  console.log('---');
  console.log('passed=' + passed + ' failed=' + failed);
  process.exit(failed ? 1 : 0);
})().catch(function (e) {
  console.error(e.stack || e);
  process.exit(1);
});
