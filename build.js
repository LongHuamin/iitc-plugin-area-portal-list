#!/usr/bin/env node
'use strict';

var fs = require('fs');
var path = require('path');

var root = __dirname;
var version = '1.0.10';
var outName = 'iitc-plugin-area-portal-list.user.js';
var metaName = 'iitc-plugin-area-portal-list.meta.js';
var updateURL = 'https://raw.githubusercontent.com/LongHuamin/iitc-plugin-area-portal-list/main/iitc-plugin-area-portal-list.meta.js';
var downloadURL = 'https://raw.githubusercontent.com/LongHuamin/iitc-plugin-area-portal-list/main/iitc-plugin-area-portal-list.user.js';

function readSrc(name) {
  return fs.readFileSync(path.join(root, 'src', name), 'utf8');
}

function cjsBundle(source) {
  return (
    '(function(){\n' +
    'var module = { exports: {} };\n' +
    'var exports = module.exports;\n' +
    source +
    '\nreturn module.exports;\n})()'
  );
}

var geoSrc = readSrc('geo.js');
var historySrc = readSrc('history.js');
var csvSrc = readSrc('csv.js');
var portalDataSrc = readSrc('portal-data.js');
var pluginBody = readSrc('plugin.js');

var meta = [
  '// ==UserScript==',
  '// @id             iitc-plugin-area-portal-list@longhuamin',
  '// @name           IITC plugin: area-portal-list',
  '// @category       Info',
  '// @version        ' + version,
  '// @namespace      https://github.com/LongHuamin',
  '// @description    用 Draw Tools 圈选区域后，统计并列出圈内 portal（阵营、visited/captured/scout、钥匙），支持强制加载未显示的 portal 与 CSV 导出。兼容桌面端与 IITC Mobile。',
  '// @include        https://intel.ingress.com/*',
  '// @include        http://intel.ingress.com/*',
  '// @include        https://*.ingress.com/intel*',
  '// @include        http://*.ingress.com/intel*',
  '// @match          https://intel.ingress.com/*',
  '// @match          https://intel.ingress.com/*/*',
  '// @match          https://*.ingress.com/intel*',
  '// @match          http://*.ingress.com/intel*',
  '// @updateURL ' + updateURL,
  '// @downloadURL ' + downloadURL,
  '// @grant          none',
  '// ==/UserScript==',
  '',
].join('\n');

var license = [
  '/*',
  ' * ISC License',
  ' *',
  ' * Copyright © 2026 area-portal-list',
  ' *',
  ' * Portions adapted from IITC-CE (Portals list, utils, portal decode patterns):',
  ' * Copyright © 2018-2020 Ingress Intel Total Conversion - Community Edition ("IITC-CE")',
  ' * Copyright © 2013-2018 Ingress Intel Total Conversion ("IITC")',
  ' * Copyright © 2013 Stefan Breunig',
  ' *',
  ' * Permission to use, copy, modify, and/or distribute this software for any',
  ' * purpose with or without fee is hereby granted, provided that the above',
  ' * copyright notice and this permission notice appear in all copies.',
  ' *',
  ' * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES',
  ' * WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF',
  ' * MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR',
  ' * ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES',
  ' * WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN',
  ' * ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF',
  ' * OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.',
  ' */',
  '',
].join('\n');

var header = meta + '\n' + license;

var wrapper = [
  'function wrapper(plugin_info) {',
  "  'use strict';",
  '',
  "  if (typeof window.plugin !== 'function') window.plugin = function () {};",
  '',
  '  var geo = ' + cjsBundle(geoSrc) + ';',
  '  var historyMod = ' + cjsBundle(historySrc) + ';',
  '  var csv = ' + cjsBundle(csvSrc) + ';',
  '  var portalData = (function () {',
  '    var module = { exports: {} };',
  '    var exports = module.exports;',
  '    var require = function (name) {',
  "      if (name === './history') return historyMod;",
  "      if (name === './geo') return geo;",
  '      throw new Error(name);',
  '    };',
  portalDataSrc,
  '    return module.exports;',
  '  })();',
  '',
  '  window.plugin.areaPortalList = window.plugin.areaPortalList || {};',
  '  window.plugin.areaPortalList.libs = { geo: geo, history: historyMod, csv: csv, portalData: portalData };',
  '',
  pluginBody,
  '',
  '  function setup() {',
  '    window.plugin.areaPortalList.setup();',
  '  }',
  '  setup.info = plugin_info;',
  '  if (!window.bootPlugins) window.bootPlugins = [];',
  '  window.bootPlugins.push(setup);',
  "  if (window.iitcLoaded && typeof setup === 'function') setup();",
  '}',
  '',
].join('\n');

var boot = [
  '',
  "var script = document.createElement('script');",
  'var info = {};',
  "if (typeof GM_info !== 'undefined' && GM_info && GM_info.script) {",
  '  info.script = {',
  '    version: GM_info.script.version,',
  '    name: GM_info.script.name,',
  '    description: GM_info.script.description',
  '  };',
  '}',
  "script.appendChild(document.createTextNode('(' + wrapper + ')(' + JSON.stringify(info) + ');'));",
  '(document.body || document.head || document.documentElement).appendChild(script);',
  '',
].join('\n');

var out = header + wrapper + boot;
fs.writeFileSync(path.join(root, outName), out);
fs.writeFileSync(path.join(root, metaName), meta);
console.log('Wrote', outName, '(' + out.length + ' bytes)');
console.log('Wrote', metaName, '(' + meta.length + ' bytes)');
