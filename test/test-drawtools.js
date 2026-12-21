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

function Marker() {}
function Polyline() {}
function Polygon() {}
Polygon.prototype = Object.create(Polyline.prototype);
function Rectangle() {}
Rectangle.prototype = Object.create(Polygon.prototype);
function Circle() {}

function markerLayer(lat, lng) {
  var layer = Object.create(Marker.prototype);
  layer.getLatLng = function () {
    return { lat: lat, lng: lng };
  };
  layer.options = {};
  return layer;
}

function polylineLayer(points) {
  var layer = Object.create(Polyline.prototype);
  layer.getLatLngs = function () {
    return points;
  };
  layer.options = { fill: false };
  return layer;
}

function polygonLayer(points) {
  var layer = Object.create(Polygon.prototype);
  layer.getLatLngs = function () {
    return points;
  };
  layer.options = { fill: true };
  return layer;
}

function circleLayer(lat, lng, radius) {
  var layer = Object.create(Circle.prototype);
  layer.getLatLng = function () {
    return { lat: lat, lng: lng };
  };
  layer.getRadius = function () {
    return radius;
  };
  layer.options = { fill: true };
  return layer;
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

function loadPlugin(mobile) {
  var layers = [];
  var opens = [];
  var dialogOpen = !mobile;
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
      getElementById: function () {
        return null;
      },
      createElement: function () {
        return { appendChild: function () {}, style: {} };
      },
    },
    console: console,
    L: {
      Marker: Marker,
      Polyline: Polyline,
      Polygon: Polygon,
      Rectangle: Rectangle,
      Circle: Circle,
    },
    $: function (sel) {
      var obj = chain();
      if (sel === '#areaportallist') obj.length = dialogOpen ? 1 : 0;
      return obj;
    },
  };
  sandbox.window.plugin.areaPortalList = {};
  sandbox.window.plugin.drawTools = {
    drawnItems: {
      getLayers: function () {
        return layers.slice();
      },
    },
  };
  vm.runInNewContext(wrapperSrc + '\nwrapper({});', sandbox, { timeout: 5000 });
  var plugin = sandbox.window.plugin.areaPortalList;
  plugin.open = function () {
    opens.push(Array.prototype.slice.call(arguments));
    return Promise.resolve();
  };
  return {
    plugin: plugin,
    layers: layers,
    opens: opens,
    setDialogOpen: function (on) {
      dialogOpen = !!on;
    },
  };
}

function square() {
  return [
    { lat: 24.1, lng: 109.1 },
    { lat: 24.1, lng: 109.2 },
    { lat: 24.2, lng: 109.2 },
    { lat: 24.2, lng: 109.1 },
  ];
}

function ready(session) {
  session.layers.push(polygonLayer(square()));
  session.plugin.listReady = true;
  session.plugin.mobileClosed = false;
  session.plugin.mobileMinimized = false;
  session.plugin.rows = [{ guid: 'g1', title: 'Kept' }];
  session.plugin.loadState = { loading: false, done: 4, total: 4, failed: 0, cancelled: false };
  session.plugin._shapeKey = session.plugin.shapeKey(session.plugin.collectShapes());
  session.plugin._loadGen = 3;
}

console.log('1. collectShapes ignores markers and polylines');
var shapesOnly = loadPlugin(false);
shapesOnly.layers.push(polygonLayer(square()));
shapesOnly.layers.push(markerLayer(24.15, 109.15));
shapesOnly.layers.push(polylineLayer([{ lat: 24.11, lng: 109.11 }, { lat: 24.12, lng: 109.12 }]));
shapesOnly.layers.push(circleLayer(24.3, 109.3, 80));
var collected = shapesOnly.plugin.collectShapes();
ok(collected.length === 2, 'only the polygon and the circle are area shapes');
ok(collected[0].type === 'polygon' && collected[1].type === 'circle', 'marker and polyline are not collected');

console.log('2. desktop marker or polyline does not reload a finished list');
var desk = loadPlugin(false);
ready(desk);
var keptRows = desk.plugin.rows;
desk.layers.push(markerLayer(24.16, 109.16));
desk.plugin.onDrawTools();
ok(desk.opens.length === 0, 'placing a marker does not call open');
ok(desk.plugin.rows === keptRows && desk.plugin.rows.length === 1, 'placing a marker keeps the loaded rows');
ok(desk.plugin.loadState && desk.plugin.loadState.loading === false, 'placing a marker does not restart loading');
desk.layers[1].getLatLng = function () {
  return { lat: 24.18, lng: 109.18 };
};
desk.plugin.onDrawTools();
ok(desk.opens.length === 0, 'moving a marker does not call open');
desk.layers.push(polylineLayer([{ lat: 24.13, lng: 109.13 }, { lat: 24.14, lng: 109.14 }]));
desk.plugin.onDrawTools();
ok(desk.opens.length === 0, 'drawing a polyline does not call open');
desk.layers.splice(1, 2);
desk.plugin.onDrawTools();
ok(desk.opens.length === 0, 'deleting a marker or polyline does not call open');

console.log('3. desktop area change still reloads');
desk.layers[0] = polygonLayer([
  { lat: 24.1, lng: 109.1 },
  { lat: 24.1, lng: 109.25 },
  { lat: 24.25, lng: 109.25 },
  { lat: 24.25, lng: 109.1 },
]);
desk.plugin.onDrawTools();
ok(desk.opens.length === 1 && desk.opens[0][0] === true, 'editing the polygon reloads the list');
desk.opens.length = 0;
desk.plugin._shapeKey = desk.plugin.shapeKey(desk.plugin.collectShapes());
desk.layers.push(circleLayer(24.4, 109.4, 40));
desk.plugin.onDrawTools();
ok(desk.opens.length === 1, 'adding a circle reloads the list');
desk.opens.length = 0;
desk.setDialogOpen(false);
desk.layers.pop();
desk.plugin.onDrawTools();
ok(desk.opens.length === 0, 'a shape change does not open the list when the dialog is closed');

console.log('4. desktop marker during an in-progress load does not restart it');
var loading = loadPlugin(false);
ready(loading);
loading.plugin.listReady = false;
loading.plugin.loadState = { loading: true, done: 405, total: 4095, failed: 0, cancelled: false };
loading.plugin.rows = [];
loading.layers.push(markerLayer(24.17, 109.17));
loading.plugin.onDrawTools();
ok(loading.opens.length === 0, 'a marker placed while tiles are loading does not call open');
ok(loading.plugin._loadGen === 3, 'the in-progress load generation is unchanged');
ok(loading.plugin.loadState.done === 405 && loading.plugin.loadState.total === 4095, 'progress is left at the current tile count');
loading.layers[0] = polygonLayer([
  { lat: 24.0, lng: 109.0 },
  { lat: 24.0, lng: 109.3 },
  { lat: 24.3, lng: 109.3 },
]);
loading.plugin.onDrawTools();
ok(loading.opens.length === 1 && loading.opens[0][0] === true, 'editing the polygon while loading still reloads');

console.log('5. mobile marker or polyline does not reload');
var mob = loadPlugin(true);
ready(mob);
var mobileRows = mob.plugin.rows;
mob.layers.push(markerLayer(24.16, 109.16));
mob.plugin.onDrawTools();
ok(mob.opens.length === 0 && mob.plugin.mobileListStale !== true, 'mobile marker does not reload or mark the list stale');
ok(mob.plugin.rows === mobileRows, 'mobile marker keeps the loaded rows');
mob.layers.push(polylineLayer([{ lat: 24.13, lng: 109.13 }, { lat: 24.19, lng: 109.19 }]));
mob.plugin.onDrawTools();
ok(mob.opens.length === 0, 'mobile polyline does not reload');
mob.plugin.listReady = false;
mob.plugin.loadState = { loading: true, done: 10, total: 40, failed: 0, cancelled: false };
mob.plugin.onDrawTools();
ok(mob.opens.length === 0, 'mobile marker or polyline during loading does not reload');
mob.layers.push(circleLayer(24.5, 109.5, 25));
mob.plugin.onDrawTools();
ok(mob.opens.length === 1 && mob.plugin.mobileListStale === true, 'mobile circle change while loading reloads');

console.log('6. minimized mobile list ignores markers and reloads only on area change');
var mini = loadPlugin(true);
ready(mini);
mini.plugin.mobileMinimized = true;
mini.layers.push(markerLayer(24.2, 109.2));
mini.plugin.onDrawTools();
ok(mini.opens.length === 0 && mini.plugin.mobileListStale !== true, 'minimized list ignores a new marker');
mini.layers[0] = circleLayer(24.2, 109.2, 120);
mini.plugin.onDrawTools();
ok(mini.opens.length === 0 && mini.plugin.mobileListStale === true, 'minimized list marks a real area change stale without opening');

console.log('---');
console.log('passed=' + passed + ' failed=' + failed);
process.exit(failed ? 1 : 0);
