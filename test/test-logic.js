#!/usr/bin/env node
'use strict';

var geo = require('../src/geo');
var history = require('../src/history');
var csv = require('../src/csv');
var portalData = require('../src/portal-data');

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

console.log('1. point-in-polygon');
var square = [
  { lat: 0, lng: 0 },
  { lat: 0, lng: 2 },
  { lat: 2, lng: 2 },
  { lat: 2, lng: 0 },
];
ok(geo.pointInLatLngPolygon(square, 1, 1), 'center inside square');
ok(!geo.pointInLatLngPolygon(square, 3, 1), 'outside square');
ok(geo.pointInLatLngPolygon(square, 0.001, 0.001), 'near corner inside');

// nested ring form (Leaflet polygon getLatLngs)
ok(geo.pointInLatLngPolygon([square], 1, 1), 'nested ring form inside');

console.log('2. circle');
ok(geo.pointInCircle(24.3, 109.4, 100, 24.3, 109.4), 'center of circle');
ok(geo.pointInCircle(24.3, 109.4, 100, 24.3005, 109.4), 'point ~55m north inside 100m');
ok(!geo.pointInCircle(24.3, 109.4, 50, 24.302, 109.4), 'point ~220m north outside 50m');

console.log('3. rectangle as polygon + union shapes');
var rect = [
  { lat: 10, lng: 10 },
  { lat: 10, lng: 12 },
  { lat: 12, lng: 12 },
  { lat: 12, lng: 10 },
];
var shapes = [
  { type: 'polygon', latLngs: rect },
  { type: 'circle', lat: 20, lng: 20, radius: 500 },
];
ok(geo.pointInShapes(shapes, 11, 11), 'inside rectangle part of union');
ok(geo.pointInShapes(shapes, 20, 20), 'inside circle part of union');
ok(!geo.pointInShapes(shapes, 15, 15), 'outside both shapes');

console.log('4. tile coverage');
var bounds = geo.boundsOfShapes([{ type: 'polygon', latLngs: square.map(function (p) {
  return { lat: 24 + p.lat * 0.01, lng: 109 + p.lng * 0.01 };
}) }]);
ok(bounds.south < bounds.north && bounds.west < bounds.east, 'bounds ordered');
var tiles = geo.tileIdsForBounds(bounds);
ok(tiles.length >= 1, 'at least one tile');
ok(tiles.every(function (id) { return /^15_\d+_\d+_0_8_100$/.test(id); }), 'tile ids at zoom 15 level 0');
var tiny = geo.tileIdsForBounds({ south: 24.3, north: 24.3001, west: 109.4, east: 109.4001 });
ok(tiny.length >= 1 && tiny.length <= 4, 'tiny bounds few tiles: ' + tiny.length);

// known tile math
var tpe = geo.tilesPerEdgeForZoom(15);
ok(tpe === 32000, 'tilesPerEdge at z15 is 32000');

console.log('5. history bits');
var h0 = history.decodeHistory(0);
ok(!h0.visited && !h0.captured && !h0.scoutControlled, '0 = none');
var h1 = history.decodeHistory(1);
ok(h1.visited && !h1.captured && !h1.scoutControlled, '1 = visited');
var h3 = history.decodeHistory(3);
ok(h3.visited && h3.captured && !h3.scoutControlled, '3 = visited+captured');
var h7 = history.decodeHistory(7);
ok(h7.visited && h7.captured && h7.scoutControlled, '7 = all');
var h4 = history.decodeHistory(4);
ok(!h4.visited && !h4.captured && h4.scoutControlled, '4 = scout only');

console.log('6. portal decode + dedupe');
var summary = ['p', 'E', 24300000, 109400000, 5, 85, 8, 'img', 'Test Portal', [], false, false, null, 123];
var d = portalData.decodePortalArray(summary);
ok(d && d.title === 'Test Portal' && d.teamId === portalData.TEAM_ENL, 'summary decode');
ok(d.lat === 24.3 && d.lng === 109.4, 'lat/lng from E6');

var extended = summary.slice();
while (extended.length < portalData.DETAILED_LEN) extended.push(null);
extended.push(7); // history at index DETAILED_LEN
ok(extended.length === portalData.EXTENDED_LEN, 'extended length ' + extended.length);
var d2 = portalData.decodePortalArray(extended);
ok(d2.history && d2.history.visited && d2.history.captured && d2.history.scoutControlled, 'extended history 7');

var a = { guid: 'g1', title: 'A', lat: 1, lng: 1, history: history.decodeHistory(1) };
var b = { guid: 'g1', title: 'A', lat: 1, lng: 1, level: 4, history: history.decodeHistory(4) };
var merged = portalData.dedupeByGuid([a, b]);
ok(merged.length === 1, 'dedupe to one');
ok(merged[0].history.visited && merged[0].history.scoutControlled, 'history bits OR on merge');
ok(merged[0].level === 4, 'keeps level from richer record');

var filtered = portalData.filterInsideShapes(
  [
    { guid: 'in', title: 'in', lat: 11, lng: 11 },
    { guid: 'out', title: 'out', lat: 0, lng: 0 },
  ],
  [{ type: 'polygon', latLngs: rect }]
);
ok(filtered.length === 1 && filtered[0].guid === 'in', 'filterInsideShapes');

console.log('7. CSV escaping');
ok(csv.escapeCsvCell('plain') === 'plain', 'plain');
ok(csv.escapeCsvCell('a,b') === '"a,b"', 'comma');
ok(csv.escapeCsvCell('say "hi"') === '"say ""hi"""', 'quotes');
ok(csv.escapeCsvCell('a\nb') === '"a\nb"', 'newline');
var built = csv.buildCsv(['A', 'B'], [[1, 'x,y']]);
ok(built.indexOf('"x,y"') !== -1, 'buildCsv quotes cell');
ok(/\r\n$/.test(built), 'csv ends with CRLF');

console.log('8. team + AP');
ok(portalData.teamToId('R') === portalData.TEAM_RES, 'R');
ok(portalData.teamToId('MACHINA') === portalData.TEAM_MAC, 'MACHINA');
ok(portalData.teamAbbrev(2) === 'Enl', 'Enl abbrev');
var ap = portalData.portalApGainMaths(8, 2, 1, portalData.TEAM_ENL);
ok(ap.enemyAp > 0 && ap.destroyAp === 8 * 75 + 2 * 187 + 750, 'AP maths');

console.log('9. faction filter toggle');
var toggle = portalData.toggleFactionFilter;
ok(toggle(null, 'Enlightened') === 'Enlightened', 'click Enlightened filters to that faction');
ok(toggle('Enlightened', 'Enlightened') === null, 'clicking the same faction clears the filter');
ok(toggle('Enlightened', 'Resistance') === 'Resistance', 'clicking another faction switches the filter');
ok(toggle('Neutral', 'Neutral') === null, 'clicking Neutral again shows all');
ok(toggle(null, 'Neutral') === 'Neutral', 'click Neutral');
ok(toggle('Resistance', '__MACHINA__') === '__MACHINA__', 'switch to MACHINA');
ok(toggle('Enlightened', 'Visited') === 'Enlightened', 'Visited is not a faction filter');
ok(toggle('Enlightened', 'Captured') === 'Enlightened', 'Captured is not a faction filter');
ok(toggle('Enlightened', 'Scout Controlled') === 'Enlightened', 'Scout Controlled is not a faction filter');
var sample = [
  { teamId: 0, title: 'n' },
  { teamId: 2, title: 'e1' },
  { teamId: 2, title: 'e2' },
  { teamId: 1, title: 'r' },
  { teamId: 3, title: 'm' },
];
var onlyEnl = portalData.rowsForFaction(sample, 'Enlightened');
ok(onlyEnl.length === 2 && onlyEnl[0].title === 'e1' && onlyEnl[1].title === 'e2', 'list shows only Enlightened');
ok(sample.length === 5, 'source list stays the whole area');
ok(portalData.rowsForFaction(sample, null).length === 5, 'cleared filter shows every faction');
ok(portalData.rowsForFaction(sample, 'Visited').length === 5, 'history key does not filter rows');
var numbers = onlyEnl.map(function (_row, i) { return i + 1; });
ok(numbers.join(',') === '1,2', 'visible row numbers are sequential');
var onlyMac = portalData.rowsForFaction(sample, '__MACHINA__');
ok(onlyMac.length === 1 && onlyMac[0].title === 'm', 'MACHINA filter');

console.log('10. Excel UTF-8 BOM');
var zhName = '柳州民族宾馆牌坊';
var zhCsv = csv.buildCsv(['Portal Name'], [[zhName]]);
ok(zhCsv.charCodeAt(0) === 0xFEFF, 'csv string starts with U+FEFF');
ok(zhCsv.indexOf(zhName) > 0, 'chinese portal name is in the csv text');
// IITC.utils.exportFile → saveAs → new Blob([text], { type }).
// A DOMString Blob part is encoded as UTF-8. The MIME type is not stored in the file.
var bytes = Buffer.from(zhCsv, 'utf8');
ok(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf, 'download bytes start with EF BB BF');
ok(bytes.slice(3).toString('utf8').indexOf(zhName) !== -1, 'bytes after the BOM are UTF-8');
var bare = Buffer.from(zhCsv.slice(1), 'utf8');
var gbk = new TextDecoder('gbk').decode(bare);
ok(gbk.indexOf(zhName) === -1, 'without a BOM, GBK decoding is not the portal name');
ok(new TextDecoder('utf-8').decode(bytes).indexOf(zhName) !== -1, 'UTF-8 decoding keeps the portal name');

console.log('---');
console.log('passed=' + passed + ' failed=' + failed);
process.exit(failed ? 1 : 0);
