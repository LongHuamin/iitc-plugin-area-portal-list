/**
 * Geometry helpers for area-portal-list (pure Node-safe).
 * ISC License — Copyright © 2018-2020 IITC-CE / Copyright © 2013-2018 IITC
 * (isPointInPolygon adapted from IITC.utils.isPointInPolygon)
 */
'use strict';

var DEFAULT_TILES_PER_EDGE = [1, 1, 1, 40, 40, 80, 80, 320, 1000, 2000, 2000, 4000, 8000, 16000, 16000, 32000];
var DATA_ZOOM_FULL_PORTALS = 15;
var EARTH_RADIUS_M = 6378137;

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function isPointInPolygon(polygon, point) {
  var inside = 0;
  for (var i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    inside ^=
      polygon[i].y > point.y !== polygon[j].y > point.y &&
      point.x - polygon[i].x < ((polygon[j].x - polygon[i].x) * (point.y - polygon[i].y)) / (polygon[j].y - polygon[i].y);
  }
  return !!inside;
}

/** Ray-cast in lng/lat space (x=lng, y=lat). Fine for city-scale shapes. */
function pointInLatLngPolygon(latlngs, lat, lng) {
  if (!latlngs || !latlngs.length) return false;
  // Leaflet Polygon.getLatLngs() may return [ring] or [ring, hole, ...]
  var first = latlngs[0];
  if (Array.isArray(first) && first.length && typeof first[0] === 'object') {
    return pointInLatLngPolygon(first, lat, lng);
  }
  if (latlngs.length < 3) return false;
  var ring = [];
  for (var i = 0; i < latlngs.length; i++) {
    var p = latlngs[i];
    var latV = typeof p.lat === 'number' ? p.lat : Number(p[0]);
    var lngV = typeof p.lng === 'number' ? p.lng : Number(p[1]);
    ring.push({ x: lngV, y: latV });
  }
  return isPointInPolygon(ring, { x: lng, y: lat });
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  var toRad = Math.PI / 180;
  var dLat = (lat2 - lat1) * toRad;
  var dLng = (lng2 - lng1) * toRad;
  var a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function pointInCircle(centerLat, centerLng, radiusM, lat, lng) {
  if (!(radiusM > 0)) return false;
  return haversineMeters(centerLat, centerLng, lat, lng) <= radiusM;
}

/**
 * Shape descriptors (plain data):
 *  { type: 'polygon', latLngs: [{lat,lng}, ...] }
 *  { type: 'circle', lat: number, lng: number, radius: number }
 */
function pointInShapes(shapes, lat, lng) {
  if (!shapes || !shapes.length) return false;
  for (var i = 0; i < shapes.length; i++) {
    var s = shapes[i];
    if (!s) continue;
    if (s.type === 'circle') {
      if (pointInCircle(s.lat, s.lng, s.radius, lat, lng)) return true;
    } else if (s.type === 'polygon') {
      if (pointInLatLngPolygon(s.latLngs, lat, lng)) return true;
    }
  }
  return false;
}

function boundsOfLatLngs(latLngs, bounds) {
  bounds = bounds || { south: Infinity, west: Infinity, north: -Infinity, east: -Infinity };
  for (var i = 0; i < latLngs.length; i++) {
    var p = latLngs[i];
    if (Array.isArray(p) && p.length && typeof p[0] === 'object') {
      boundsOfLatLngs(p, bounds);
      continue;
    }
    var lat = typeof p.lat === 'number' ? p.lat : p[0];
    var lng = typeof p.lng === 'number' ? p.lng : p[1];
    if (lat < bounds.south) bounds.south = lat;
    if (lat > bounds.north) bounds.north = lat;
    if (lng < bounds.west) bounds.west = lng;
    if (lng > bounds.east) bounds.east = lng;
  }
  return bounds;
}

function boundsOfShapes(shapes) {
  var bounds = null;
  for (var i = 0; i < shapes.length; i++) {
    var s = shapes[i];
    if (!s) continue;
    if (s.type === 'polygon') {
      bounds = boundsOfLatLngs(s.latLngs, bounds || undefined);
    } else if (s.type === 'circle') {
      // approximate degree delta from meters
      var dLat = (s.radius / EARTH_RADIUS_M) * (180 / Math.PI);
      var cosLat = Math.cos((s.lat * Math.PI) / 180);
      var dLng = cosLat > 1e-6 ? dLat / cosLat : 180;
      var b = {
        south: s.lat - dLat,
        north: s.lat + dLat,
        west: s.lng - dLng,
        east: s.lng + dLng,
      };
      if (!bounds) {
        bounds = b;
      } else {
        if (b.south < bounds.south) bounds.south = b.south;
        if (b.north > bounds.north) bounds.north = b.north;
        if (b.west < bounds.west) bounds.west = b.west;
        if (b.east > bounds.east) bounds.east = b.east;
      }
    }
  }
  return bounds;
}

function tilesPerEdgeForZoom(zoom, tilesPerEdgeTable) {
  var table = tilesPerEdgeTable || DEFAULT_TILES_PER_EDGE;
  if (zoom < 0) zoom = 0;
  if (zoom >= table.length) return table[table.length - 1];
  return table[zoom] || table[table.length - 1];
}

function lngToTile(lng, tilesPerEdge) {
  return Math.floor(((lng + 180) / 360) * tilesPerEdge);
}

function latToTile(lat, tilesPerEdge) {
  return Math.floor(((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * tilesPerEdge);
}

function tileToLng(x, tilesPerEdge) {
  return (x / tilesPerEdge) * 360 - 180;
}

function tileToLat(y, tilesPerEdge) {
  var n = Math.PI - (2 * Math.PI * y) / tilesPerEdge;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

/**
 * Tile ids covering bounds at full-portal data zoom (default 15).
 * level in tile id is 0 at zoom>=15 (unclaimed included).
 */
function tileIdsForBounds(bounds, opts) {
  opts = opts || {};
  if (!bounds) return [];
  var zoom = opts.zoom != null ? opts.zoom : DATA_ZOOM_FULL_PORTALS;
  var tilesPerEdge = tilesPerEdgeForZoom(zoom, opts.tilesPerEdgeTable);
  var level = opts.level != null ? opts.level : 0;
  var x1 = lngToTile(bounds.west, tilesPerEdge);
  var x2 = lngToTile(bounds.east, tilesPerEdge);
  var y1 = Math.max(latToTile(bounds.north, tilesPerEdge), 0);
  var y2 = Math.min(latToTile(bounds.south, tilesPerEdge), tilesPerEdge - 1);
  if (x2 < x1) {
    var tmp = x1;
    x1 = x2;
    x2 = tmp;
  }
  if (y2 < y1) {
    var tmpY = y1;
    y1 = y2;
    y2 = tmpY;
  }
  var ids = [];
  var seen = Object.create(null);
  // single world copy span; wrap x into [0, tilesPerEdge)
  var xLast = Math.min(x2, x1 + tilesPerEdge - 1);
  for (var y = y1; y <= y2; y++) {
    for (var x = x1; x <= xLast; x++) {
      var xx = ((x % tilesPerEdge) + tilesPerEdge) % tilesPerEdge;
      var id = zoom + '_' + xx + '_' + y + '_' + level + '_8_100';
      if (!seen[id]) {
        seen[id] = true;
        ids.push(id);
      }
    }
  }
  return ids;
}

module.exports = {
  DEFAULT_TILES_PER_EDGE: DEFAULT_TILES_PER_EDGE,
  DATA_ZOOM_FULL_PORTALS: DATA_ZOOM_FULL_PORTALS,
  isPointInPolygon: isPointInPolygon,
  pointInLatLngPolygon: pointInLatLngPolygon,
  haversineMeters: haversineMeters,
  pointInCircle: pointInCircle,
  pointInShapes: pointInShapes,
  boundsOfShapes: boundsOfShapes,
  tilesPerEdgeForZoom: tilesPerEdgeForZoom,
  lngToTile: lngToTile,
  latToTile: latToTile,
  tileToLng: tileToLng,
  tileToLat: tileToLat,
  tileIdsForBounds: tileIdsForBounds,
  clamp: clamp,
};
