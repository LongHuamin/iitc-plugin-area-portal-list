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

function chain() {
  var obj = {};
  var methods = ['empty', 'append', 'appendTo', 'text', 'on', 'prop', 'addClass', 'css', 'find', 'remove', 'attr', 'html'];
  methods.forEach(function (name) {
    obj[name] = function () {
      return obj;
    };
  });
  obj.length = 0;
  return obj;
}

function loadPlugin() {
  var opens = [];
  var sandbox = {
    window: {
      plugin: function () {},
      bootPlugins: null,
      iitcLoaded: false,
      innerHeight: 800,
      useAppPanes: function () {
        return false;
      },
    },
    document: {
      getElementById: function () {
        return null;
      },
      createElement: function () {
        return { appendChild: function () {}, style: {} };
      },
    },
    console: console,
    $: function () {
      return chain();
    },
  };
  sandbox.window.plugin.areaPortalList = {};
  // IITC core dialog.js does this on every non-modal dialog, including a reopen
  // of the same id (the previous dialog is destroyed and a new one is created):
  //   $wrapper.draggable('option', 'snap', true);
  sandbox.window.dialog = function (requested) {
    var options = { snap: false, scroll: false, containment: 'window' };
    var calls = [];
    var wrapper = {
      draggable: function (method, key, value) {
        calls.push({ method: method, key: key, value: value, argc: arguments.length });
        if (method !== 'option') return wrapper;
        if (arguments.length >= 3) {
          options[key] = value;
          return wrapper;
        }
        return options[key];
      },
    };
    wrapper.draggable('option', 'snap', true);
    wrapper.draggable('option', 'scroll', false);
    wrapper.draggable('option', 'containment', 'window');
    var dialog = {
      options: {},
      dialog: function (cmd, key, value) {
        if (cmd === 'widget') return wrapper;
        if (cmd === 'option' && arguments.length >= 3) {
          dialog.options[key] = value;
          return dialog;
        }
        if (cmd === 'option') return dialog.options[key];
        return dialog;
      },
    };
    opens.push({ options: options, calls: calls, wrapper: wrapper, requested: requested, dialog: dialog });
    return dialog;
  };
  vm.runInNewContext(wrapperSrc + '\nwrapper({});', sandbox, { timeout: 5000 });
  var plugin = sandbox.window.plugin.areaPortalList;
  plugin.collectShapes = function () {
    return [{ type: 'polygon', latLngs: [] }];
  };
  plugin.buildRows = function () {
    return Promise.resolve({ ok: true, rows: [], fetchResult: { done: 0, total: 0, failed: [] } });
  };
  sandbox.window.plugin.drawTools = {};
  return { plugin: plugin, opens: opens, sandbox: sandbox };
}

function snapOf(opened) {
  return opened.wrapper.draggable('option', 'snap');
}

var failed = 0;
var passed = 0;
function ok(cond, msg) {
  if (cond) {
    passed++;
    console.log('  ok  ' + msg);
  } else {
    failed++;
    console.log('  FAIL  ' + msg);
  }
}

var session = loadPlugin();
var first = session.plugin.open(true);
ok(session.opens.length === 1, 'desktop open creates one dialog');
var pos = session.opens[0].requested && session.opens[0].requested.position;
ok(pos && pos.my === 'center' && pos.at === 'center+100 center', 'default position is 100px right of center');
ok(pos && pos.collision === 'fit', 'default position keeps the dialog on screen');
ok(pos && pos.at.indexOf('right') !== 0, 'default position is not flush to the right edge');
ok(snapOf(session.opens[0]) === false, 'snap is false after the dialog opens');
ok(session.opens[0].options.scroll === false, 'scroll option left as IITC set it');
ok(session.opens[0].options.containment === false, 'window containment is off so the first drag does not clamp');
var snapSets = session.opens[0].calls.filter(function (c) {
  return c.method === 'option' && c.key === 'snap' && c.argc >= 3;
});
ok(snapSets.length >= 2 && snapSets[0].value === true && snapSets[snapSets.length - 1].value === false, 'plugin sets snap false after IITC sets it true');
ok(
  session.opens[0].calls.every(function (c) {
    return c.method !== 'disable' && c.key !== 'disabled';
  }),
  'dialog stays draggable'
);

var second = session.plugin.open(true);
ok(session.opens.length === 2, 'reopen creates a new dialog');
ok(session.opens[1].requested.position.at === 'center+100 center', 'reopen uses the same default position');
ok(session.opens[0].wrapper !== session.opens[1].wrapper, 'reopen is a different dialog widget');
ok(snapOf(session.opens[1]) === false, 'snap is false after the dialog is reopened');
ok(session.opens[0].options.snap === false, 'the first dialog was also left with snap false');

Promise.all([first, second])
  .then(function () {
    var mobile = loadPlugin();
    mobile.sandbox.window.useAppPanes = function () {
      return true;
    };
    return mobile.plugin.open(true).then(function () {
      ok(mobile.opens.length === 0, 'mobile pane does not open a draggable dialog');
      var fitted = session.opens[0].dialogOptions || session.opens[0].dialog && session.opens[0].dialog.options;
      ok(fitted && typeof fitted.maxHeight === 'number' && fitted.maxHeight <= 800 && fitted.maxHeight >= 240, 'dialog height is capped to the viewport after load');
      ok(fitted && fitted.position && fitted.position.at === 'center+100 center' && fitted.position.collision === 'fit', 'loaded dialog stays 100px right of center and fitted');
      console.log('---');
      console.log('passed=' + passed + ' failed=' + failed);
      process.exit(failed ? 1 : 0);
    });
  })
  .catch(function (e) {
    console.error(e.stack || e);
    process.exit(1);
  });
