#!/usr/bin/env node
'use strict';
var fs = require('fs');
var path = require('path');
var s = fs.readFileSync(path.join(__dirname, '../iitc-plugin-area-portal-list.user.js'), 'utf8');
// drop userscript header
s = s.replace(/\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==\s*/, '');
// The boot section references wrapper as a function object — in the real page it works
// because wrapper is a function declaration. Check that 'function wrapper' exists and
// that the wrapped body is balanced enough by extracting the wrapper source.
if (s.indexOf('function wrapper(plugin_info)') < 0) {
  console.error('missing wrapper');
  process.exit(1);
}
if (s.indexOf('window.plugin.areaPortalList.setup') < 0) {
  console.error('missing setup call');
  process.exit(1);
}
if (s.indexOf('getEntities') < 0) {
  console.error('missing getEntities');
  process.exit(1);
}
if (s.indexOf('panTo') < 0) {
  console.error('missing panTo');
  process.exit(1);
}
if (s.indexOf('renderDetails') < 0 && s.indexOf('renderPortalDetails') < 0) {
  console.error('missing portal select');
  process.exit(1);
}
if (s.indexOf('zoomToAndShow') >= 0 || s.indexOf('DEFAULT_ZOOM') >= 0) {
  console.error('list click still changes zoom');
  process.exit(1);
}
// Evaluate wrapper declaration in a sandbox with stubs
var vm = require('vm');
var start = s.indexOf('function wrapper(plugin_info)');
var end = s.indexOf('\nvar script = document.createElement');
var wrapperSrc = s.slice(start, end);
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
};
sandbox.window.plugin.areaPortalList = {};
try {
  vm.runInNewContext(wrapperSrc + '\nwrapper({});', sandbox, { timeout: 5000 });
  console.log('wrapper evaluates: ok');
  console.log('setup registered:', Array.isArray(sandbox.window.bootPlugins) && sandbox.window.bootPlugins.length === 1);
} catch (e) {
  console.error('wrapper eval failed:', e.stack || e);
  process.exit(1);
}
