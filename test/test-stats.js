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
    window: { plugin: function () {}, bootPlugins: null, iitcLoaded: false },
    document: {
      createElement: function () {
        return { appendChild: function () {}, style: {} };
      },
      getElementById: function () {
        return null;
      },
    },
    console: console,
  };
  sandbox.window.plugin.areaPortalList = {};
  vm.runInNewContext(wrapperSrc + '\nwrapper({});', sandbox, { timeout: 5000 });
  return sandbox.window.plugin.areaPortalList;
}

function rowsOf(spec) {
  var rows = [];
  Object.keys(spec).forEach(function (team) {
    for (var i = 0; i < spec[team]; i++) rows.push({ teamId: Number(team) });
  });
  return rows;
}

var plugin = loadPlugin();

console.log('1. labels');
ok(plugin.t('exportCsv') === '导出', 'Chinese export label is 导出');
ok(plugin.t('stats') === '统计', 'Chinese stats label is 统计');
plugin.lang = 'en';
ok(plugin.t('exportCsv') === 'Export', 'English export label is Export');
ok(plugin.t('stats') === 'Stats', 'English stats label is Stats');
plugin.lang = 'zh';

console.log('2. empty pie');
var empty = plugin.factionStats([]);
var emptySvg = plugin.pieSvg(empty);
var emptyHtml = plugin.statsHtml([]);
ok(empty.total === 0, 'empty stats total is 0');
ok(emptySvg.indexOf('<circle') !== -1 && emptySvg.indexOf('fill="none"') !== -1, '0 portals draws an empty ring');
ok(emptySvg.indexOf('<path') === -1, '0 portals does not draw a collapsed arc');
ok(emptyHtml.indexOf('总计 0') !== -1 && emptyHtml.indexOf('暂无 portal') !== -1, 'empty stats shows the total and empty message');

console.log('3. one faction is a full circle');
var onlyRed = plugin.factionStats(rowsOf({ 3: 5 }));
var redSvg = plugin.pieSvg(onlyRed);
ok(onlyRed.total === 5 && onlyRed.slices[0].count === 5 && onlyRed.slices[0].pct === 100, 'Machina-only stats are 5 and 100%');
ok(redSvg.indexOf('<circle') !== -1 && redSvg.indexOf('fill="#FF0028"') !== -1, '100% Machina is drawn as a red circle');
ok(redSvg.indexOf('<path') === -1, '100% slice is not drawn as a 360 degree arc');

console.log('4. four factions');
var mixedRows = rowsOf({ 3: 2, 2: 3, 1: 4, 0: 1 });
var mixed = plugin.factionStats(mixedRows);
var mixedSvg = plugin.pieSvg(mixed);
var mixedHtml = plugin.statsHtml(mixedRows);
ok(mixed.total === 10, 'mixed total is 10');
ok(mixed.slices[0].label === '红' && mixed.slices[0].count === 2 && mixed.slices[0].pct === 20 && mixed.slices[0].color === '#FF0028', 'red Machina count and percent');
ok(mixed.slices[1].label === '绿' && mixed.slices[1].count === 3 && mixed.slices[1].pct === 30 && mixed.slices[1].color === '#03DC03', 'green Enlightened count and percent');
ok(mixed.slices[2].label === '蓝' && mixed.slices[2].count === 4 && mixed.slices[2].pct === 40 && mixed.slices[2].color === '#0088FF', 'blue Resistance count and percent');
ok(mixed.slices[3].label === '白' && mixed.slices[3].count === 1 && mixed.slices[3].pct === 10 && mixed.slices[3].color === '#9E9E9E', 'white Neutral count and percent');
ok(mixedSvg.indexOf('#FF0028') !== -1 && mixedSvg.indexOf('#03DC03') !== -1 && mixedSvg.indexOf('#0088FF') !== -1 && mixedSvg.indexOf('#9E9E9E') !== -1, 'pie slices use the four faction colors');
ok((mixedSvg.match(/<path /g) || []).length === 4, 'four factions draw four pie slices');
ok(mixedHtml.indexOf('总计 10') !== -1, 'stats view shows the total');
ok(mixedHtml.indexOf('2 (20%)') !== -1 && mixedHtml.indexOf('3 (30%)') !== -1 && mixedHtml.indexOf('4 (40%)') !== -1 && mixedHtml.indexOf('1 (10%)') !== -1, 'legend shows each count and percentage');

console.log('5. stats follow the loaded rows');
plugin.rows = mixedRows;
ok(plugin.statsHtml(plugin.rows).indexOf('总计 10') !== -1, 'stats use the currently loaded portals');
plugin.rows = rowsOf({ 2: 7 });
ok(plugin.factionStats(plugin.rows).total === 7 && plugin.pieSvg(plugin.factionStats(plugin.rows)).indexOf('fill="#03DC03"') !== -1, 'stats update when the loaded portals change');

console.log('---');
console.log('passed=' + passed + ' failed=' + failed);
process.exit(failed ? 1 : 0);
