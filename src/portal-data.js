/**
 * Portal entity decoding / merge / AP maths (Node-safe subset).
 * Array layout matches IITC.portal.decode.
 */
'use strict';

var decodeHistory = require('./history').decodeHistory;

var CORE_LEN = 4;
var SUMMARY_LEN = 14;
var DETAILED_LEN = SUMMARY_LEN + 4;
var EXTENDED_LEN = DETAILED_LEN + 1;

var TEAM_NONE = 0;
var TEAM_RES = 1;
var TEAM_ENL = 2;
var TEAM_MAC = 3;

var TEAM_BY_CODE = {
  N: TEAM_NONE,
  NEUTRAL: TEAM_NONE,
  R: TEAM_RES,
  RESISTANCE: TEAM_RES,
  E: TEAM_ENL,
  ENLIGHTENED: TEAM_ENL,
  M: TEAM_MAC,
  MACHINA: TEAM_MAC,
  __MACHINA__: TEAM_MAC,
};

function teamToId(team) {
  if (typeof team === 'number' && team >= 0 && team <= 3) return team;
  if (team == null) return TEAM_NONE;
  var key = String(team).toUpperCase();
  if (Object.prototype.hasOwnProperty.call(TEAM_BY_CODE, key)) return TEAM_BY_CODE[key];
  return TEAM_NONE;
}

function teamAbbrev(teamId) {
  return ['Neu', 'Res', 'Enl', 'Mac'][teamId] || 'Neu';
}

function teamCss(teamId) {
  return ['none', 'res', 'enl', 'mac'][teamId] || 'none';
}

/**
 * Decode network portal array `a` (starts with 'p').
 * Returns null if not a portal / incomplete core.
 */
function decodePortalArray(a) {
  if (!a || a[0] !== 'p' || a.length < CORE_LEN) return null;
  var data = {
    team: a[1],
    teamId: teamToId(a[1]),
    latE6: a[2],
    lngE6: a[3],
    lat: a[2] / 1e6,
    lng: a[3] / 1e6,
  };
  if (a.length >= SUMMARY_LEN) {
    data.level = a[4];
    data.health = a[5];
    data.resCount = a[6];
    data.image = a[7];
    data.title = a[8];
    data.ornaments = a[9];
    data.mission = a[10];
    data.mission50plus = a[11];
    data.timestamp = a[13];
  }
  if (a.length >= EXTENDED_LEN || a.length === SUMMARY_LEN + 1) {
    // extended: history at index DETAILED_LEN when length is EXTENDED
    // or for summary+history some servers send SUMMARY+1 — IITC uses DETAILED_LEN index
  }
  if (a.length >= DETAILED_LEN) {
    data.owner = a[SUMMARY_LEN + 2];
  }
  if (a.length >= EXTENDED_LEN) {
    data.history = decodeHistory(a[DETAILED_LEN] || 0);
  } else if (a.length > DETAILED_LEN) {
    data.history = decodeHistory(a[DETAILED_LEN] || 0);
  } else if (a.length === SUMMARY_LEN) {
    // no history in summary-only payloads
  }
  return data;
}

/**
 * Completeness score for merge preference.
 */
function completeness(p) {
  if (!p) return 0;
  var s = 0;
  if (p.title) s += 4;
  if (p.history) s += 2;
  if (p.level != null) s += 1;
  if (p.resCount != null) s += 1;
  return s;
}

function mergePortal(a, b) {
  if (!a) return b;
  if (!b) return a;
  var prefer = completeness(b) > completeness(a) ? b : a;
  var other = prefer === a ? b : a;
  var out = {};
  var keys = Object.keys(prefer);
  for (var i = 0; i < keys.length; i++) out[keys[i]] = prefer[keys[i]];
  // fill missing from other
  var ok = Object.keys(other);
  for (var j = 0; j < ok.length; j++) {
    var k = ok[j];
    if (out[k] == null || out[k] === '') out[k] = other[k];
  }
  // history: OR bits
  if (a.history || b.history) {
    var raw = ((a.history && a.history._raw) || 0) | ((b.history && b.history._raw) || 0);
    out.history = decodeHistory(raw);
  }
  out.guid = a.guid || b.guid;
  return out;
}

function dedupeByGuid(list) {
  var map = Object.create(null);
  for (var i = 0; i < list.length; i++) {
    var p = list[i];
    if (!p || !p.guid) continue;
    map[p.guid] = mergePortal(map[p.guid], p);
  }
  return Object.keys(map).map(function (g) {
    return map[g];
  });
}

// AP constants (same as IITC core)
var CAPTURE_PORTAL = 500;
var DEPLOY_RESONATOR = 125;
var COMPLETION_BONUS = 250;
var DESTROY_RESONATOR = 75;
var DESTROY_LINK = 187;
var DESTROY_FIELD = 750;
var RECLAIM_PORTAL_FROM_MACHINA = 1000;

function portalApGainMaths(resCount, linkCount, fieldCount, teamId) {
  resCount = resCount || 0;
  linkCount = linkCount || 0;
  fieldCount = fieldCount || 0;
  var deployAp = (8 - resCount) * DEPLOY_RESONATOR;
  if (resCount === 0) deployAp += CAPTURE_PORTAL;
  if (resCount !== 8) deployAp += COMPLETION_BONUS;
  var friendlyAp = deployAp;
  var destroyAp = resCount * DESTROY_RESONATOR + linkCount * DESTROY_LINK + fieldCount * DESTROY_FIELD;
  var captureAp = CAPTURE_PORTAL + 8 * DEPLOY_RESONATOR + COMPLETION_BONUS;
  var reclaimAp = teamId === TEAM_MAC ? RECLAIM_PORTAL_FROM_MACHINA : 0;
  return {
    friendlyAp: friendlyAp,
    enemyAp: destroyAp + captureAp + reclaimAp,
    destroyAp: destroyAp,
    captureAp: captureAp,
    reclaimAp: reclaimAp,
  };
}

var FACTION_FILTERS = {
  Neutral: TEAM_NONE,
  Resistance: TEAM_RES,
  Enlightened: TEAM_ENL,
  __MACHINA__: TEAM_MAC,
};

function toggleFactionFilter(current, faction) {
  if (!Object.prototype.hasOwnProperty.call(FACTION_FILTERS, faction)) return current == null ? null : current;
  if (current === faction) return null;
  return faction;
}

function rowsForFaction(rows, faction) {
  var out = [];
  var i;
  if (!Object.prototype.hasOwnProperty.call(FACTION_FILTERS, faction)) {
    for (i = 0; i < rows.length; i++) out.push(rows[i]);
    return out;
  }
  var teamId = FACTION_FILTERS[faction];
  for (i = 0; i < rows.length; i++) {
    if (rows[i] && rows[i].teamId === teamId) out.push(rows[i]);
  }
  return out;
}

function filterInsideShapes(portals, shapes) {
  var geo = require('./geo');
  var out = [];
  for (var i = 0; i < portals.length; i++) {
    var p = portals[i];
    if (!p) continue;
    var lat = p.lat != null ? p.lat : p.latE6 / 1e6;
    var lng = p.lng != null ? p.lng : p.lngE6 / 1e6;
    if (geo.pointInShapes(shapes, lat, lng)) out.push(p);
  }
  return out;
}

module.exports = {
  TEAM_NONE: TEAM_NONE,
  TEAM_RES: TEAM_RES,
  TEAM_ENL: TEAM_ENL,
  TEAM_MAC: TEAM_MAC,
  teamToId: teamToId,
  teamAbbrev: teamAbbrev,
  teamCss: teamCss,
  decodePortalArray: decodePortalArray,
  completeness: completeness,
  mergePortal: mergePortal,
  dedupeByGuid: dedupeByGuid,
  portalApGainMaths: portalApGainMaths,
  filterInsideShapes: filterInsideShapes,
  toggleFactionFilter: toggleFactionFilter,
  rowsForFaction: rowsForFaction,
  SUMMARY_LEN: SUMMARY_LEN,
  DETAILED_LEN: DETAILED_LEN,
  EXTENDED_LEN: EXTENDED_LEN,
};
