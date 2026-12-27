/**
 * IITC plugin: area-portal-list
 * Lists portals inside Draw Tools areas (polygon / circle / rectangle),
 * force-loads missing portals via getEntities, exports CSV.
 *
 * ISC License
 * Copyright © 2026 area-portal-list
 * Portions adapted from IITC-CE Portals list / utils (ISC):
 * Copyright © 2018-2020 IITC-CE / Copyright © 2013-2018 IITC / Copyright © 2013 Stefan Breunig
 */
'use strict';

window.plugin.areaPortalList = window.plugin.areaPortalList || {};

(function (self) {
  var VERSION = '1.0.14';
  var libs = self.libs; // injected by build: { geo, history, csv, portalData }

  var LANGS = {
    zh: {
      title: 'Area Portal List',
      toolbox: 'Area Portal List',
      toolboxTitle: '统计 Draw Tools 圈选区域内的 portal',
      noDrawTools: '请先安装并启用 Draw Tools 插件。',
      noShapes: '请先用 Draw Tools 画多边形、圆形或矩形。',
      loading: '正在加载圈内 portal…',
      progress: '加载瓦片 {done}/{total}…',
      cancel: '取消',
      cancelled: '已取消加载。列表可能不完整。',
      tileFail: '有 {n} 个瓦片加载失败，列表可能不完整。',
      exportCsv: '导出',
      stats: '统计',
      statsTitle: '统计',
      statsTotal: '总计',
      statsEmpty: '暂无 portal',
      factionRed: '红',
      factionGreen: '绿',
      factionBlue: '蓝',
      factionWhite: '白',
      refresh: '刷新',
      continueLoad: '继续加载',
      lang: 'EN',
      empty: '圈内没有 portal。',
      portals: '个 portal',
      keysHint: '钥匙列来自 Keys 或 Live Inventory；未安装时留空。',
      clickHint: '点击名称跳转到地图并选中该 portal。',
    },
    en: {
      title: 'Area Portal List',
      toolbox: 'Area Portal List',
      toolboxTitle: 'List portals inside Draw Tools shapes',
      noDrawTools: 'Please install and enable the Draw Tools plugin.',
      noShapes: 'Draw a polygon, circle, or rectangle with Draw Tools first.',
      loading: 'Loading portals in area…',
      progress: 'Loading tiles {done}/{total}…',
      cancel: 'Cancel',
      cancelled: 'Load cancelled. List may be incomplete.',
      tileFail: '{n} tile(s) failed to load; list may be incomplete.',
      exportCsv: 'Export',
      stats: 'Stats',
      statsTitle: 'Stats',
      statsTotal: 'Total',
      statsEmpty: 'No portals',
      factionRed: 'Red',
      factionGreen: 'Green',
      factionBlue: 'Blue',
      factionWhite: 'White',
      refresh: 'Refresh',
      continueLoad: 'Continue',
      lang: '中文',
      empty: 'No portals inside the area.',
      portals: 'portals',
      keysHint: 'Keys column uses Keys or Live Inventory; empty if neither is installed.',
      clickHint: 'Click a name to pan to and select that portal.',
    },
  };

  self.lang = 'zh';
  self.sortBy = 'level';
  self.sortOrder = -1;
  self.cancelFlag = false;
  self.loadState = null; // { done, total, failed, cancelled }
  self.rows = [];
  self.failedTileIds = [];
  self.keptTilePortals = [];
  self._keptLinks = [];
  self._keptFields = [];
  self.lastShapes = [];
  self.listHost = null;
  self.listReady = false;
  self.mobileListStale = false;
  self.mobileMinimized = false;
  self.mobileClosed = true;
  self._loadGen = 0;
  self.factionFilter = null;
  self.linkCounts = Object.create(null);
  self.fieldCounts = Object.create(null);

  self.t = function (key) {
    var pack = LANGS[self.lang] || LANGS.zh;
    return pack[key] || LANGS.en[key] || key;
  };

  self.hasKeyInventory = function () {
    try {
      return !!(window.plugin && (window.plugin.keys || window.plugin.LiveInventory));
    } catch (e) {
      return false;
    }
  };

  self.getOwnedKeys = function (guid) {
    if (!guid || !self.hasKeyInventory()) return null;
    try {
      var li = window.plugin.LiveInventory;
      if (li) {
        if (li.keyGuidCount && Object.prototype.hasOwnProperty.call(li.keyGuidCount, guid)) {
          return li.keyGuidCount[guid] || 0;
        }
        if (li.keyCount && li.keyCount.length) {
          for (var i = 0; i < li.keyCount.length; i++) {
            var obj = li.keyCount[i];
            var g = obj && obj.portalCoupler && obj.portalCoupler.portalGuid;
            if (g === guid) return obj.count || 0;
          }
        }
      }
      if (window.plugin.keys && window.plugin.keys.keys) {
        return window.plugin.keys.keys[guid] || 0;
      }
    } catch (e) {}
    return 0;
  };

  /** Collect area shapes; works even if Drawn Items overlay is hidden. Includes portals on markers' positions (we do not exclude markers). */
  self.collectShapes = function () {
    var shapes = [];
    if (!window.plugin || !window.plugin.drawTools || !window.plugin.drawTools.drawnItems) return shapes;
    var layers = window.plugin.drawTools.drawnItems.getLayers();
    for (var i = 0; i < layers.length; i++) {
      var layer = layers[i];
      if (!layer) continue;
      if (typeof L !== 'undefined') {
        if ((L.GeodesicCircle && layer instanceof L.GeodesicCircle) || (L.Circle && layer instanceof L.Circle)) {
          var c = layer.getLatLng();
          shapes.push({ type: 'circle', lat: c.lat, lng: c.lng, radius: layer.getRadius() });
          continue;
        }
        if (
          (L.GeodesicPolygon && layer instanceof L.GeodesicPolygon) ||
          (L.Polygon && layer instanceof L.Polygon) ||
          (L.Rectangle && layer instanceof L.Rectangle)
        ) {
          // skip pure polylines: Polygon check may match Polyline in some Leaflet builds — require closed area
          if (L.GeodesicPolyline && layer instanceof L.GeodesicPolyline && !(L.GeodesicPolygon && layer instanceof L.GeodesicPolygon)) {
            continue;
          }
          if (L.Polyline && layer instanceof L.Polyline && !(L.Polygon && layer instanceof L.Polygon) && !(L.Rectangle && layer instanceof L.Rectangle)) {
            continue;
          }
          var ll = layer.getLatLngs();
          shapes.push({ type: 'polygon', latLngs: ll });
          continue;
        }
      }
      // fallback without reliable instanceof: circles have getRadius; filled shapes are areas (not polylines)
      if (layer.getRadius && layer.getLatLng) {
        var cc = layer.getLatLng();
        shapes.push({ type: 'circle', lat: cc.lat, lng: cc.lng, radius: layer.getRadius() });
      } else if (layer.getLatLngs && layer.options && layer.options.fill) {
        var lls = layer.getLatLngs();
        if (lls && lls.length) shapes.push({ type: 'polygon', latLngs: lls });
      }
    }
    return shapes;
  };

  self.portalFromMapMarker = function (portal) {
    if (!portal || !portal.options) return null;
    var d = portal.options.data || {};
    if (!('title' in d) || d.title == null) return null; // skip placeholders
    var ll = portal.getLatLng();
    var hist = d.history
      ? {
          _raw: d.history._raw || 0,
          visited: !!d.history.visited,
          captured: !!d.history.captured,
          scoutControlled: !!d.history.scoutControlled,
        }
      : null;
    return {
      guid: portal.options.guid,
      title: d.title,
      team: d.team != null ? d.team : portal.options.team,
      teamId: libs.portalData.teamToId(portal.options.team != null ? portal.options.team : d.team),
      lat: ll.lat,
      lng: ll.lng,
      latE6: Math.round(ll.lat * 1e6),
      lngE6: Math.round(ll.lng * 1e6),
      level: d.level,
      health: d.health,
      resCount: d.resCount,
      history: hist,
      image: d.image,
      source: 'map',
    };
  };

  self.collectFromMap = function (shapes) {
    var list = [];
    if (!window.portals) return list;
    Object.keys(window.portals).forEach(function (guid) {
      var row = self.portalFromMapMarker(window.portals[guid]);
      if (!row) return;
      if (!libs.geo.pointInShapes(shapes, row.lat, row.lng)) return;
      list.push(row);
    });
    return list;
  };

  self.resetGraphCounts = function () {
    self.linkCounts = Object.create(null);
    self.fieldCounts = Object.create(null);
  };

  self.noteLink = function (guidA, guidB) {
    if (!guidA || !guidB) return;
    self.linkCounts[guidA] = (self.linkCounts[guidA] || 0) + 1;
    self.linkCounts[guidB] = (self.linkCounts[guidB] || 0) + 1;
  };

  self.noteField = function (guids) {
    for (var i = 0; i < guids.length; i++) {
      var g = guids[i];
      if (!g) continue;
      self.fieldCounts[g] = (self.fieldCounts[g] || 0) + 1;
    }
  };

  self.ingestEntities = function (entities, intoList) {
    if (!entities || !entities.length) return;
    for (var i = 0; i < entities.length; i++) {
      var ent = entities[i];
      if (!ent || !ent[2]) continue;
      var arr = ent[2];
      var type = arr[0];
      if (type === 'p') {
        var data = libs.portalData.decodePortalArray(arr);
        if (!data || data.title == null || data.title === '') continue;
        data.guid = ent[0];
        data.source = 'tile';
        intoList.push(data);
      } else if (type === 'e') {
        // link: find endpoint guids via lat/lng later; store endpoints E6
        // ['e', team, lat1, lng1, lat2, lng2]
        // We resolve after portals known — stash raw
        if (!self._pendingLinks) self._pendingLinks = [];
        self._pendingLinks.push({
          aE6: [arr[2], arr[3]],
          bE6: [arr[4], arr[5]],
        });
      } else if (type === 'r') {
        // field points are often indices 2.. as lat/lng pairs — stock format varies
        // IITC field: ['r', team, lat1,lng1, lat2,lng2, lat3,lng3]
        if (arr.length >= 8) {
          if (!self._pendingFields) self._pendingFields = [];
          self._pendingFields.push([
            [arr[2], arr[3]],
            [arr[4], arr[5]],
            [arr[6], arr[7]],
          ]);
        }
      }
    }
  };

  self.resolveGraphAgainstPortals = function (portals) {
    var byE6 = Object.create(null);
    function key(latE6, lngE6) {
      return latE6 + ',' + lngE6;
    }
    for (var i = 0; i < portals.length; i++) {
      var p = portals[i];
      var la = p.latE6 != null ? p.latE6 : Math.round(p.lat * 1e6);
      var ln = p.lngE6 != null ? p.lngE6 : Math.round(p.lng * 1e6);
      byE6[key(la, ln)] = p.guid;
    }
    var links = self._pendingLinks || [];
    for (var j = 0; j < links.length; j++) {
      var lk = links[j];
      var ga = byE6[key(lk.aE6[0], lk.aE6[1])];
      var gb = byE6[key(lk.bE6[0], lk.bE6[1])];
      if (ga && gb) self.noteLink(ga, gb);
    }
    var fields = self._pendingFields || [];
    for (var f = 0; f < fields.length; f++) {
      var tri = fields[f];
      var guids = [];
      for (var t = 0; t < tri.length; t++) {
        var g = byE6[key(tri[t][0], tri[t][1])];
        if (g) guids.push(g);
      }
      if (guids.length) self.noteField(guids);
    }
    // also merge live map link/field counts when available
    if (window.IITC && IITC.portal) {
      for (var k = 0; k < portals.length; k++) {
        var guid = portals[k].guid;
        try {
          if (IITC.portal.getLinksCount) {
            var c = IITC.portal.getLinksCount(guid);
            if (typeof c === 'number' && c > (self.linkCounts[guid] || 0)) self.linkCounts[guid] = c;
          } else if (IITC.portal.getLinks) {
            var Lnk = IITC.portal.getLinks(guid);
            var n = (Lnk.in && Lnk.in.length ? Lnk.in.length : 0) + (Lnk.out && Lnk.out.length ? Lnk.out.length : 0);
            if (n > (self.linkCounts[guid] || 0)) self.linkCounts[guid] = n;
          }
          if (IITC.portal.getFieldsCount) {
            var fc = IITC.portal.getFieldsCount(guid);
            if (typeof fc === 'number' && fc > (self.fieldCounts[guid] || 0)) self.fieldCounts[guid] = fc;
          }
        } catch (e) {}
      }
    }
    self._pendingLinks = [];
    self._pendingFields = [];
  };

  self.tileParams = function () {
    var table = libs.geo.DEFAULT_TILES_PER_EDGE;
    var level = 0;
    try {
      if (window.IITC && IITC.map && IITC.map.tiles && IITC.map.tiles.params && IITC.map.tiles.params.TILES_PER_EDGE) {
        table = IITC.map.tiles.params.TILES_PER_EDGE;
      } else if (window.niantic_params && window.niantic_params.TILES_PER_EDGE) {
        table = window.niantic_params.TILES_PER_EDGE;
      }
    } catch (e) {}
    return { zoom: libs.geo.DATA_ZOOM_FULL_PORTALS, level: level, tilesPerEdgeTable: table };
  };

  self.postAjaxPromise = function (action, data) {
    return new Promise(function (resolve, reject) {
      window.postAjax(
        action,
        data,
        function (resp) {
          resolve(resp);
        },
        function () {
          reject(new Error('request failed'));
        }
      );
    });
  };

  self.fetchTiles = async function (tileIds, onProgress, opts) {
    opts = opts || {};
    var MAX_REQ = 5;
    var PER_REQ = 25;
    var MAX_RETRY = 5;
    var failed = [];
    var entitiesBuckets = [];
    // A follow-up pass must not clear 取消 that was pressed during the previous pass.
    if (!opts.continueLoad) self.cancelFlag = false;

    var queue = tileIds.slice();
    var retries = Object.create(null);
    var finished = Object.create(null);
    var total = tileIds.length;

    function markFinished(id, isFail) {
      if (finished[id]) return;
      finished[id] = true;
      if (isFail) failed.push(id);
    }

    var onEntities = opts.onEntities;

    function progress() {
      if (onProgress) {
        onProgress({
          done: Object.keys(finished).length,
          total: total,
          failed: failed.length,
          queued: queue.length,
        });
      }
    }

    function requeueOrFail(id) {
      retries[id] = (retries[id] || 0) + 1;
      if (retries[id] <= MAX_RETRY) queue.push(id);
      else markFinished(id, true);
    }

    async function runOne(batch) {
      if (self.cancelFlag) return { cancelled: true };
      var freshBuckets = [];
      try {
        var resp = await self.postAjaxPromise('getEntities', { tileKeys: batch });
        if (!resp || !resp.result || !resp.result.map) {
          batch.forEach(function (id) {
            requeueOrFail(id);
          });
          progress();
          return;
        }
        var map = resp.result.map;
        for (var i = 0; i < batch.length; i++) {
          var id = batch[i];
          var val = map[id];
          if (!val || val.error) {
            requeueOrFail(id);
            continue;
          }
          if (val.gameEntities && val.gameEntities.length) {
            entitiesBuckets.push(val.gameEntities);
            freshBuckets.push(val.gameEntities);
          }
          markFinished(id, false);
        }
      } catch (e) {
        batch.forEach(function (id) {
          requeueOrFail(id);
        });
      }
      if (onEntities && freshBuckets.length) onEntities(freshBuckets);
      progress();
    }

    while (queue.length && !self.cancelFlag) {
      var batches = [];
      while (queue.length && batches.length < MAX_REQ) {
        batches.push(queue.splice(0, PER_REQ));
      }
      await Promise.all(
        batches.map(function (b) {
          return runOne(b);
        })
      );
      // small yield so UI can paint
      await new Promise(function (r) {
        setTimeout(r, 0);
      });
    }

    if (self.cancelFlag) {
      for (var u = 0; u < queue.length; u++) markFinished(queue[u], true);
    }

    return {
      entitiesBuckets: entitiesBuckets,
      failed: failed,
      cancelled: self.cancelFlag,
      done: Object.keys(finished).length,
      total: total,
    };
  };

  // After the in-request retries are exhausted, start one more pass for tiles
  // that still failed. Tiles that already succeeded are not requested again.
  self.tileAutoRetryRounds = 1;
  self.tileRetryPauseMs = 400;

  self.loadTiles = async function (tileIds, onProgress, opts) {
    opts = opts || {};
    var extraRounds = self.tileAutoRetryRounds;
    if (extraRounds == null || extraRounds < 0) extraRounds = 1;
    var pause = self.tileRetryPauseMs;
    if (pause == null || pause < 0) pause = 400;
    self.cancelFlag = false;
    var buckets = [];
    var pending = tileIds.slice();
    var total = tileIds.length;
    var round = 0;
    var maxRounds = 1 + extraRounds;
    var cancelled = false;

    while (pending.length && round < maxRounds && !self.cancelFlag) {
      if (round > 0) {
        await new Promise(function (resolve) {
          setTimeout(resolve, pause);
        });
        if (self.cancelFlag) {
          cancelled = true;
          break;
        }
      }
      var succeededBefore = total - pending.length;
      var result = await self.fetchTiles(
        pending.slice(),
        function (p) {
          if (!onProgress) return;
          var succeededNow = (p.done || 0) - (p.failed || 0);
          if (succeededNow < 0) succeededNow = 0;
          onProgress({
            done: succeededBefore + succeededNow,
            total: total,
            failed: p.failed || 0,
            queued: p.queued || 0,
          });
        },
        { continueLoad: true, onEntities: opts.onEntities }
      );
      if (result.entitiesBuckets && result.entitiesBuckets.length) {
        buckets = buckets.concat(result.entitiesBuckets);
      }
      pending = (result.failed || []).slice();
      cancelled = !!(result.cancelled || self.cancelFlag);
      round++;
      if (cancelled) break;
    }

    if (self.cancelFlag) cancelled = true;
    return {
      entitiesBuckets: buckets,
      failed: pending,
      cancelled: cancelled,
      done: total - pending.length,
      total: total,
    };
  };

  self.enrichRow = function (p) {
    var links = self.linkCounts[p.guid] || 0;
    var fields = self.fieldCounts[p.guid] || 0;
    var teamId = p.teamId != null ? p.teamId : libs.portalData.teamToId(p.team);
    var ap = libs.portalData.portalApGainMaths(p.resCount || 0, links, fields, teamId);
    var keys = self.getOwnedKeys(p.guid);
    var hist = p.history || null;
    return {
      portal: p,
      guid: p.guid,
      title: p.title || '',
      level: p.level != null ? p.level : 0,
      teamId: teamId,
      health: p.health,
      resCount: p.resCount != null ? p.resCount : 0,
      links: links,
      fields: fields,
      ap: ap.enemyAp,
      history: hist,
      keys: keys,
      lat: p.lat,
      lng: p.lng,
    };
  };

  // Build list rows from portals collected so far. Pending links and fields stay
  // available so a later batch can still resolve counts for portals already shown.
  self.rowsFromLoaded = function (shapes, fromMap, tilePortals) {
    var insideTiles = libs.portalData.filterInsideShapes(tilePortals, shapes);
    var merged = libs.portalData.dedupeByGuid((fromMap || []).concat(insideTiles));
    var links = (self._pendingLinks || []).slice();
    var fields = (self._pendingFields || []).slice();
    self.resetGraphCounts();
    self.resolveGraphAgainstPortals(merged);
    self._pendingLinks = links;
    self._pendingFields = fields;
    return {
      rows: merged.map(function (p) {
        return self.enrichRow(p);
      }),
      insideTiles: insideTiles,
      merged: merged,
    };
  };

  self.buildRows = async function (opts) {
    opts = opts || {};
    var shapes = self.collectShapes();
    if (!shapes.length) {
      return { ok: false, reason: 'noShapes', rows: [], shapes: shapes };
    }

    self.resetGraphCounts();
    self._pendingLinks = [];
    self._pendingFields = [];

    var fromMap = self.collectFromMap(shapes);
    var tilePortals = [];

    var bounds = libs.geo.boundsOfShapes(shapes);
    var tp = self.tileParams();
    var tileIds = libs.geo.tileIdsForBounds(bounds, tp);

    function emitPartial() {
      if (!opts.onPartial) return;
      var partial = self.rowsFromLoaded(shapes, fromMap, tilePortals);
      opts.onPartial({
        shapes: shapes,
        rows: partial.rows,
        tilePortals: partial.insideTiles,
      });
    }

    emitPartial();

    var fetchResult = null;
    if (tileIds.length && !opts.skipFetch) {
      fetchResult = await self.loadTiles(tileIds, opts.onProgress, {
        onEntities: function (buckets) {
          for (var b = 0; b < buckets.length; b++) {
            self.ingestEntities(buckets[b], tilePortals);
          }
          emitPartial();
        },
      });
    }

    var keptLinks = (self._pendingLinks || []).slice();
    var keptFields = (self._pendingFields || []).slice();
    var built = self.rowsFromLoaded(shapes, fromMap, tilePortals);
    self._pendingLinks = [];
    self._pendingFields = [];

    return {
      ok: true,
      rows: built.rows,
      shapes: shapes,
      tileCount: tileIds.length,
      fetchResult: fetchResult,
      tilePortals: built.insideTiles,
      keptLinks: keptLinks,
      keptFields: keptFields,
    };
  };

  self.storeLoad = function (result) {
    var fr = (result && result.fetchResult) || {};
    self.keptTilePortals = (result && result.tilePortals ? result.tilePortals : []).slice();
    self._keptLinks = (result && result.keptLinks ? result.keptLinks : []).slice();
    self._keptFields = (result && result.keptFields ? result.keptFields : []).slice();
    self.lastShapes = (result && result.shapes) || [];
    self.failedTileIds = (fr.failed || []).slice();
  };

  self.reloadFailed = async function () {
    if (self._reloading) return;
    if (self.loadState && self.loadState.loading) return;
    if (!self.failedTileIds || !self.failedTileIds.length) return;
    self._reloading = true;
    var gen = ++self._loadGen;
    var host = self.listHost;
    var ids = self.failedTileIds.slice();
    var shapes = self.lastShapes && self.lastShapes.length ? self.lastShapes : self.collectShapes();
    self._pendingLinks = [];
    self._pendingFields = [];
    self.loadState = {
      loading: true,
      done: 0,
      total: ids.length,
      failed: ids.length,
      cancelled: false,
    };
    self.syncFailChrome(host);
    try {
      var fresh = [];
      var seen = Object.create(null);
      for (var r = 0; r < self.rows.length; r++) {
        if (self.rows[r] && self.rows[r].guid) seen[self.rows[r].guid] = true;
      }
      var added = false;
      function absorb(buckets) {
        for (var i = 0; i < buckets.length; i++) self.ingestEntities(buckets[i], fresh);
        self._keptLinks = (self._keptLinks || []).concat(self._pendingLinks || []);
        self._keptFields = (self._keptFields || []).concat(self._pendingFields || []);
        self._pendingLinks = [];
        self._pendingFields = [];
        var inside = libs.portalData.filterInsideShapes(fresh, shapes);
        var newPortals = [];
        for (var n = 0; n < inside.length; n++) {
          if (inside[n] && inside[n].guid && !seen[inside[n].guid]) {
            newPortals.push(inside[n]);
            seen[inside[n].guid] = true;
          }
        }
        if (!newPortals.length) return;
        added = true;
        self.keptTilePortals = libs.portalData.dedupeByGuid((self.keptTilePortals || []).concat(inside));
        var fromMap = self.collectFromMap(shapes);
        var merged = libs.portalData.dedupeByGuid(fromMap.concat(self.keptTilePortals));
        self._pendingLinks = (self._keptLinks || []).slice();
        self._pendingFields = (self._keptFields || []).slice();
        self.resetGraphCounts();
        self.resolveGraphAgainstPortals(merged);
        self._pendingLinks = [];
        self._pendingFields = [];
        self.rows = merged.map(function (p) {
          return self.enrichRow(p);
        });
        self.scheduleListRender(host, gen);
      }
      var fetchResult = await self.loadTiles(
        ids,
        function (p) {
          if (gen !== self._loadGen) return;
          self.loadState = {
            loading: true,
            done: p.done || 0,
            total: p.total || ids.length,
            failed: p.failed || 0,
            cancelled: false,
          };
          self.syncFailChrome(host);
        },
        {
          onEntities: function (buckets) {
            if (gen !== self._loadGen) return;
            absorb(buckets);
          },
        }
      );
      if (gen !== self._loadGen) return;
      self.keptTilePortals = libs.portalData.dedupeByGuid(
        (self.keptTilePortals || []).concat(libs.portalData.filterInsideShapes(fresh, shapes))
      );
      self._pendingLinks = [];
      self._pendingFields = [];
      self.failedTileIds = (fetchResult.failed || []).slice();
      self.loadState = {
        loading: false,
        done: fetchResult.done || 0,
        total: fetchResult.total || ids.length,
        failed: self.failedTileIds.length,
        cancelled: !!fetchResult.cancelled,
      };
      if (added) {
        self.scheduleListRender(host, gen, true);
      } else {
        self.syncFailChrome(host);
      }
    } finally {
      self._reloading = false;
    }
  };

  self.sortRows = function (rows) {
    var key = self.sortBy;
    var order = self.sortOrder;
    rows = rows.slice();
    rows.sort(function (a, b) {
      var va;
      var vb;
      switch (key) {
        case 'title':
          va = (a.title || '').toLowerCase();
          vb = (b.title || '').toLowerCase();
          break;
        case 'team':
          va = a.teamId;
          vb = b.teamId;
          break;
        case 'health':
          va = a.teamId === 0 ? -1 : a.health || 0;
          vb = b.teamId === 0 ? -1 : b.health || 0;
          break;
        case 'vc':
          va = a.history ? (a.history.captured ? 2 : a.history.visited ? 1 : 0) : -1;
          vb = b.history ? (b.history.captured ? 2 : b.history.visited ? 1 : 0) : -1;
          break;
        case 's':
          va = a.history ? (a.history.scoutControlled ? 1 : 0) : -1;
          vb = b.history ? (b.history.scoutControlled ? 1 : 0) : -1;
          break;
        case 'keys':
          va = a.keys == null ? -1 : a.keys;
          vb = b.keys == null ? -1 : b.keys;
          break;
        default:
          va = a[key];
          vb = b[key];
          if (va == null) va = 0;
          if (vb == null) vb = 0;
      }
      if (va < vb) return -1 * order;
      if (va > vb) return 1 * order;
      return (a.title || '').localeCompare(b.title || '');
    });
    return rows;
  };

  self.counts = function (rows) {
    var c = {
      all: rows.length,
      Neutral: 0,
      Resistance: 0,
      Enlightened: 0,
      __MACHINA__: 0,
      Visited: 0,
      Captured: 0,
      'Scout Controlled': 0,
    };
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (r.teamId === 0) c.Neutral++;
      else if (r.teamId === 1) c.Resistance++;
      else if (r.teamId === 2) c.Enlightened++;
      else if (r.teamId === 3) c.__MACHINA__++;
      if (r.history) {
        if (r.history.visited) c.Visited++;
        if (r.history.captured) c.Captured++;
        if (r.history.scoutControlled) c['Scout Controlled']++;
      }
    }
    return c;
  };

  self.isMobilePane = function () {
    return !!(window.useAppPanes && window.useAppPanes());
  };

  self.showMap = function () {
    if (typeof window.show === 'function') window.show('map');
    else if (window.app && typeof window.app.switchToPane === 'function') window.app.switchToPane('map');
  };

  self.showListPane = function () {
    self._suppressPane = true;
    try {
      if (typeof window.show === 'function') window.show('plugin-area-portal-list');
      else if (window.app && typeof window.app.switchToPane === 'function') window.app.switchToPane('plugin-area-portal-list');
    } finally {
      self._suppressPane = false;
    }
  };

  self.shapeKey = function (shapes) {
    function num(n) {
      return Math.round(Number(n) * 1e6) / 1e6;
    }
    function flat(ll, out) {
      if (!ll) return;
      if (typeof ll.lat === 'number') {
        out.push(num(ll.lat) + ',' + num(ll.lng));
        return;
      }
      if (typeof ll.length === 'number') {
        for (var i = 0; i < ll.length; i++) flat(ll[i], out);
      }
    }
    var parts = [];
    for (var i = 0; i < (shapes || []).length; i++) {
      var s = shapes[i];
      if (!s) continue;
      if (s.type === 'circle') parts.push('c:' + num(s.lat) + ',' + num(s.lng) + ',' + num(s.radius));
      else {
        var pts = [];
        flat(s.latLngs, pts);
        parts.push('p:' + pts.join(';'));
      }
    }
    return parts.join('|');
  };

  self.shapesChanged = function () {
    if (self._shapeKey == null) return true;
    return self.shapeKey(self.collectShapes()) !== self._shapeKey;
  };

  self.hideMobileDock = function () {
    var dock = document.getElementById && document.getElementById('apl-mobile-dock');
    if (dock && dock.style) dock.style.display = 'none';
  };

  self.showMobileDock = function () {
    if (!self.isMobilePane()) return null;
    if (!document || !document.body || typeof document.createElement !== 'function' || typeof document.body.appendChild !== 'function') {
      return null;
    }
    var dock = document.getElementById('apl-mobile-dock');
    if (!dock) {
      dock = document.createElement('div');
      dock.id = 'apl-mobile-dock';
      function dockBtn(action, text) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'apl-dock-btn';
        b.setAttribute('data-apl', action);
        b.textContent = text;
        b.addEventListener('click', function (e) {
          if (e && e.preventDefault) e.preventDefault();
          if (e && e.stopPropagation) e.stopPropagation();
          if (action === 'expand') self.expandMobile();
          else if (action === 'close') self.closeMobile();
        });
        return b;
      }
      dock.appendChild(dockBtn('expand', '+'));
      dock.appendChild(dockBtn('close', '×'));
      document.body.appendChild(dock);
    }
    dock.style.display = 'flex';
    return dock;
  };

  self.restoreFullPane = function () {
    if (!self.isMobilePane()) return;
    self.ensureCss();
    self.mobileMinimized = false;
    self.mobileClosed = false;
    self.hideMobileDock();
    var host = document.getElementById('areaportallist');
    if (host) {
      if (host.style) host.style.display = '';
      host.className = 'mobile';
      if (host.parentNode !== document.body && document.body && document.body.appendChild) document.body.appendChild(host);
      self.listHost = host;
      return;
    }
    if (!document.createElement || !document.body) return;
    host = document.createElement('div');
    host.id = 'areaportallist';
    host.className = 'mobile';
    document.body.appendChild(host);
    self.listHost = host;
    self.renderTable(host);
    self.updateDialogTitle();
  };

  self.minimizeMobile = function () {
    if (!self.isMobilePane()) return;
    var host = document.getElementById && document.getElementById('areaportallist');
    if (host && host.style) host.style.display = 'none';
    self.mobileMinimized = true;
    self.mobileClosed = false;
    self.showMobileDock();
    self.showMap();
  };

  self.expandMobile = function () {
    if (!self.isMobilePane()) return;
    if (!self.listReady || self.shapesChanged()) {
      self.open(true);
      return;
    }
    self.mobileListStale = false;
    self.restoreFullPane();
    self.showListPane();
  };

  self.closeMobile = function () {
    if (!self.isMobilePane()) return;
    self.hideMobileDock();
    var host = document.getElementById && document.getElementById('areaportallist');
    if (host && host.parentNode && host.parentNode.removeChild) host.parentNode.removeChild(host);
    self.mobileMinimized = false;
    self.mobileClosed = true;
    self.listHost = null;
    self.showMap();
  };

  self.mobilePortalZoom = function () {
    var zoom = libs.geo.DATA_ZOOM_FULL_PORTALS;
    if (window.map && typeof window.map.getZoom === 'function') {
      var current = window.map.getZoom();
      if (typeof current === 'number' && current > zoom) zoom = current;
    }
    return zoom;
  };

  self.selectPortal = function (guid) {
    var IITC = window.IITC;
    var drawn = window.portals && window.portals[guid];
    if (drawn && IITC && IITC.portal && IITC.portal.display && typeof IITC.portal.display.renderDetails === 'function') {
      IITC.portal.display.renderDetails(guid);
      return;
    }
    if (drawn && typeof window.renderPortalDetails === 'function') {
      window.renderPortalDetails(guid);
      return;
    }
    if (window.IITC && IITC.portal && typeof IITC.portal.selectWhenLoadedByGuid === 'function') {
      IITC.portal.selectWhenLoadedByGuid(guid);
      return;
    }
    if (typeof window.renderPortalDetails === 'function') window.renderPortalDetails(guid);
  };

  self.jumpTo = function (guid, lat, lng) {
    var latlng = [lat, lng];
    // Zoom in to the portal draw level when the map is farther out. Never zoom out.
    var zoom = self.mobilePortalZoom();
    if (self.isMobilePane()) {
      self.minimizeMobile();
      if (window.map && typeof window.map.invalidateSize === 'function') window.map.invalidateSize();
      if (window.map && typeof window.map.setView === 'function') {
        window.map.setView(latlng, zoom);
      }
      self.selectPortal(guid);
      return;
    }
    if (window.map) {
      if (typeof window.map.setView === 'function') {
        window.map.setView(latlng, zoom);
      } else if (typeof window.map.panTo === 'function') {
        window.map.panTo(latlng);
      }
    }
    self.selectPortal(guid);
  };

  self.exportCsv = function () {
    var headers = ['#', 'Portal Name', 'Level', 'Team', 'Health', 'Res', 'Links', 'Fields', 'AP', 'Visited', 'Captured', 'Scout Controlled', 'Keys', 'Lat', 'Lng', 'GUID'];
    var sorted = self.sortRows(self.rows);
    var rows = sorted.map(function (r, idx) {
      return [
        idx + 1,
        r.title,
        r.level,
        libs.portalData.teamAbbrev(r.teamId),
        r.teamId === 0 ? '' : r.health != null ? r.health : '',
        r.resCount,
        r.links,
        r.fields,
        r.ap,
        r.history ? (r.history.visited ? '1' : '0') : '',
        r.history ? (r.history.captured ? '1' : '0') : '',
        r.history ? (r.history.scoutControlled ? '1' : '0') : '',
        r.keys == null ? '' : r.keys,
        r.lat,
        r.lng,
        r.guid,
      ];
    });
    var text = libs.csv.buildCsv(headers, rows);
    var filename = 'area-portal-list-' + new Date().toISOString().slice(0, 10) + '.csv';
    if (window.IITC && IITC.utils && IITC.utils.exportFile) {
      IITC.utils.exportFile(text, filename, 'text/csv');
    } else {
      var blob = new Blob([text], { type: 'text/csv' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 1000);
    }
  };

  self.historyCellHtml = function (kind, row) {
    if (!row.history) return '';
    var cls = 'unvisited';
    if (kind === 'vc') {
      if (row.history.captured) cls = 'captured';
      else if (row.history.visited) cls = 'visited';
    } else if (kind === 's') {
      if (row.history.scoutControlled) cls = 'scoutControlled';
    }
    return '<td class="history ' + cls + '"><div class="icon"></div></td>';
  };

  self.scrollNode = function (node) {
    if (!node) return null;
    if (node.jquery) return node[0] || null;
    if (node[0] && node[0].nodeType) return node[0];
    return node;
  };

  self.readScroll = function (container) {
    var root = self.scrollNode(container);
    var box = null;
    try {
      if (container && typeof container.find === 'function') {
        var found = container.find('.table-container');
        box = self.scrollNode(found);
      } else if (root && root.querySelector) {
        box = root.querySelector('.table-container');
      }
    } catch (e) {}
    return {
      root: root && typeof root.scrollTop === 'number' ? root.scrollTop : 0,
      table: box && typeof box.scrollTop === 'number' ? box.scrollTop : 0,
    };
  };

  self.writeScroll = function (container, saved) {
    if (!saved) return;
    var root = self.scrollNode(container);
    if (root && typeof root.scrollTop === 'number') root.scrollTop = saved.root || 0;
    try {
      var box = null;
      if (container && typeof container.find === 'function') box = self.scrollNode(container.find('.table-container'));
      else if (root && root.querySelector) box = root.querySelector('.table-container');
      if (box && typeof box.scrollTop === 'number') box.scrollTop = saved.table || 0;
    } catch (e) {}
  };

  self.scheduleListRender = function (host, gen, immediate) {
    var run = function () {
      self._partialTimer = null;
      self._partialAt = Date.now();
      if (gen != null && gen !== self._loadGen) return;
      self.renderTable(host);
      self.updateDialogTitle();
      if (!self.isMobilePane() && self.loadState && self.loadState.loading) {
        self.fitDesktopDialog(self._desktopDlg, { keepPosition: true });
      }
    };
    if (immediate) {
      if (self._partialTimer) {
        clearTimeout(self._partialTimer);
        self._partialTimer = null;
      }
      run();
      return;
    }
    var wait = self._partialRenderMs;
    if (wait == null || wait < 0) wait = 200;
    var since = Date.now() - (self._partialAt || 0);
    if (since >= wait) {
      run();
      return;
    }
    if (!self._partialTimer) self._partialTimer = setTimeout(run, wait - since);
  };

  self.fillToolbarStatus = function (right) {
    if (!right) return;
    right.empty();
    var status = self.loadState;
    if (status && status.loading) {
      right.append(
        $('<span class="apl-status"></span>').text(
          self.t('progress').replace('{done}', status.done || 0).replace('{total}', status.total || 0)
        )
      );
      right.append(
        $('<button type="button" class="apl-btn apl-cancel"></button>')
          .text(self.t('cancel'))
          .on('click', function () {
            self.cancelFlag = true;
          })
      );
      return;
    }
    if (!status) return;
    var failedN = self.failedTileIds && self.failedTileIds.length ? self.failedTileIds.length : 0;
    var msgs = [];
    if (status.cancelled) msgs.push(self.t('cancelled'));
    if (failedN) msgs.push(self.t('tileFail').replace('{n}', failedN));
    if (msgs.length) right.append($('<span class="apl-warn"></span>').text(msgs.join(' ')));
    // On mobile the status row keeps 取消, and 继续加载 sits directly beside it
    // when tiles were cancelled or failed and can be resumed.
    if (self.isMobilePane() && (msgs.length || failedN)) {
      right.append(
        $('<button type="button" class="apl-btn apl-cancel"></button>')
          .text(self.t('cancel'))
          .on('click', function () {
            self.cancelFlag = true;
          })
      );
    }
    if (failedN) {
      right.append(
        $('<button type="button" class="apl-btn apl-continue"></button>')
          .text(self.t('continueLoad'))
          .on('click', function () {
            self.reloadFailed();
          })
      );
    }
  };

  self.factionStats = function (rows) {
    var counts = self.counts(rows || []);
    var total = counts.all || 0;
    function slice(key, teamId, color, labelKey, name) {
      var count = counts[key] || 0;
      return {
        key: key,
        teamId: teamId,
        color: color,
        label: self.t(labelKey),
        name: name,
        count: count,
        pct: total ? Math.round((count / total) * 100) : 0,
      };
    }
    return {
      total: total,
      slices: [
        slice('__MACHINA__', 3, '#FF0028', 'factionRed', '__MACHINA__'),
        slice('Enlightened', 2, '#03DC03', 'factionGreen', 'Enlightened'),
        slice('Resistance', 1, '#0088FF', 'factionBlue', 'Resistance'),
        slice('Neutral', 0, '#9E9E9E', 'factionWhite', 'Neutral'),
      ],
    };
  };

  self.pieSvg = function (stats) {
    stats = stats || self.factionStats([]);
    var cx = 90;
    var cy = 90;
    var r = 72;
    var parts = [
      '<svg class="apl-pie" viewBox="0 0 180 180" width="180" height="180" role="img" aria-label="' +
        self.t('statsTitle') +
        '">',
    ];
    if (!stats.total) {
      parts.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="#9E9E9E" stroke-width="16"></circle>');
      parts.push('</svg>');
      return parts.join('');
    }
    var drawn = stats.slices.filter(function (s) {
      return s.count > 0;
    });
    if (drawn.length === 1) {
      parts.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="' + drawn[0].color + '"></circle>');
      parts.push('</svg>');
      return parts.join('');
    }
    function polar(angle) {
      var rad = ((angle - 90) * Math.PI) / 180;
      return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
    }
    var angle = 0;
    for (var i = 0; i < drawn.length; i++) {
      var sweep = (drawn[i].count / stats.total) * 360;
      var start = angle;
      var end = angle + sweep;
      var p1 = polar(start);
      var p2 = polar(end);
      var large = sweep > 180 ? 1 : 0;
      parts.push(
        '<path d="M ' +
          cx +
          ' ' +
          cy +
          ' L ' +
          p1.x.toFixed(3) +
          ' ' +
          p1.y.toFixed(3) +
          ' A ' +
          r +
          ' ' +
          r +
          ' 0 ' +
          large +
          ' 1 ' +
          p2.x.toFixed(3) +
          ' ' +
          p2.y.toFixed(3) +
          ' Z" fill="' +
          drawn[i].color +
          '"></path>'
      );
      angle = end;
    }
    parts.push('</svg>');
    return parts.join('');
  };

  self.statsHtml = function (rows) {
    var stats = self.factionStats(rows);
    var html = '<div class="apl-stats">';
    html += '<div class="apl-stats-total">' + self.t('statsTotal') + ' ' + stats.total + '</div>';
    html += self.pieSvg(stats);
    if (!stats.total) html += '<div class="apl-stats-empty">' + self.t('statsEmpty') + '</div>';
    html += '<div class="apl-stats-legend">';
    for (var i = 0; i < stats.slices.length; i++) {
      var s = stats.slices[i];
      html +=
        '<div class="apl-stats-row"><span class="apl-stats-swatch" style="background:' +
        s.color +
        '"></span><span class="apl-stats-name">' +
        s.label +
        ' ' +
        s.name +
        '</span><span class="apl-stats-count">' +
        s.count +
        ' (' +
        s.pct +
        '%)</span></div>';
    }
    html += '</div></div>';
    return html;
  };

  self.closeStats = function () {
    self._statsOpen = false;
    var modal = document.getElementById && document.getElementById('apl-stats-modal');
    if (modal && modal.parentNode && modal.parentNode.removeChild) modal.parentNode.removeChild(modal);
    if (self._statsDlg && typeof self._statsDlg.dialog === 'function') {
      try {
        self._statsDlg.dialog('close');
      } catch (e) {}
    }
    self._statsDlg = null;
  };

  self.refreshStats = function () {
    if (!self._statsOpen) return;
    var html = self.statsHtml(self.rows);
    if (self.isMobilePane()) {
      var body = document.getElementById && document.getElementById('apl-stats-body');
      if (body) body.innerHTML = html;
      return;
    }
    if (self._statsBody) self._statsBody.html(html);
  };

  self.openStats = function () {
    self.ensureCss();
    self.closeStats();
    self._statsOpen = true;
    var html = self.statsHtml(self.rows);
    if (self.isMobilePane()) {
      if (!document || !document.body || typeof document.createElement !== 'function') return;
      var modal = document.createElement('div');
      modal.id = 'apl-stats-modal';
      var card = document.createElement('div');
      card.className = 'apl-stats-card';
      var close = document.createElement('button');
      close.type = 'button';
      close.className = 'apl-btn apl-stats-close';
      close.textContent = '×';
      close.addEventListener('click', function () {
        self.closeStats();
      });
      var body = document.createElement('div');
      body.id = 'apl-stats-body';
      body.innerHTML = html;
      card.appendChild(close);
      card.appendChild(body);
      modal.appendChild(card);
      document.body.appendChild(modal);
      return;
    }
    if (typeof window.dialog !== 'function') return;
    var content = $('<div id="apl-stats-body"></div>').html(html);
    self._statsBody = content;
    var dlg = window.dialog({
      html: content,
      dialogClass: 'ui-dialog-areaportallist-stats',
      title: self.t('statsTitle'),
      id: 'area-portal-list-stats',
      width: 320,
      position: { my: 'center', at: 'center', of: window, collision: 'fit' },
    });
    self.disableDialogSnap(dlg);
    self._statsDlg = dlg;
  };

  self.renderTable = function (container) {
    var $root = $(container);
    var savedScroll = self.readScroll($root);
    $root.empty();

    var toolbar = $('<div class="apl-toolbar"></div>');
    var left = $('<div class="apl-toolbar-left"></div>');
    var right = $('<div class="apl-toolbar-right"></div>');
    left.append(
      $('<button type="button" class="apl-btn apl-refresh"></button>')
        .text(self.t('refresh'))
        .on('click', function () {
          self.open(true);
        })
    );
    left.append(
      $('<button type="button" class="apl-btn apl-export"></button>')
        .text(self.t('exportCsv'))
        .prop('disabled', !self.rows.length)
        .on('click', function () {
          self.exportCsv();
        })
    );
    left.append(
      $('<button type="button" class="apl-btn apl-stats-btn"></button>')
        .text(self.t('stats'))
        .on('click', function () {
          self.openStats();
        })
    );
    left.append(
      $('<button type="button" class="apl-btn apl-lang"></button>')
        .text(self.t('lang'))
        .on('click', function () {
          self.lang = self.lang === 'zh' ? 'en' : 'zh';
          try {
            localStorage['plugin-area-portal-list-lang'] = self.lang;
          } catch (e) {}
          self.renderTable(container);
          self.updateDialogTitle();
        })
    );
    var win = null;
    if (self.isMobilePane()) {
      // Keep − + × on the far right of the first mobile row, separate from EN
      // and from the load status that wraps onto the next row.
      win = $('<div class="apl-toolbar-win"></div>');
      win.append(
        $('<button type="button" class="apl-btn apl-min"></button>')
          .text('−')
          .on('click', function () {
            self.minimizeMobile();
          })
      );
      win.append(
        $('<button type="button" class="apl-btn apl-expand"></button>')
          .text('+')
          .on('click', function () {
            self.expandMobile();
          })
      );
      win.append(
        $('<button type="button" class="apl-btn apl-close"></button>')
          .text('×')
          .on('click', function () {
            self.closeMobile();
          })
      );
    }
    self.fillToolbarStatus(right);
    toolbar.append(left);
    if (win) toolbar.append(win);
    toolbar.append(right);
    $root.append(toolbar);

    var status = self.loadState;

    if (!self.rows.length && !(status && status.loading)) {
      $root.append($('<div class="apl-empty"></div>').text(self.t('empty')));
      $root.append($('<div class="apl-disclaimer"></div>').text(self.t('keysHint')));
      self.writeScroll($root, savedScroll);
      self.refreshStats();
      return;
    }

    var counts = self.counts(self.rows);
    var filters = $('<div class="filters"></div>');
    function addFilter(label, nameClass, countKey, faction) {
      var name = $('<div class="name ' + nameClass + '"></div>').text(label + ':');
      var count = $('<div class="count ' + nameClass + '"></div>');
      if (countKey === 'all') {
        count.text(counts.all);
      } else {
        var n = counts[countKey] || 0;
        var pct = counts.all ? Math.round((n / counts.all) * 100) : 0;
        count.text(n + ' (' + pct + '%)');
      }
      if (faction) {
        name.addClass('apl-faction');
        count.addClass('apl-faction');
        if (self.factionFilter === countKey) {
          name.addClass('apl-faction-on');
          count.addClass('apl-faction-on');
        }
        var onClick = function () {
          self.factionFilter = libs.portalData.toggleFactionFilter(self.factionFilter, countKey);
          self.renderTable(container);
        };
        name.on('click', onClick);
        count.on('click', onClick);
      }
      filters.append(name).append(count);
    }
    addFilter('Neutral', 'filterNeu', 'Neutral', true);
    addFilter('Resistance', 'filterRes', 'Resistance', true);
    addFilter('Enlightened', 'filterEnl', 'Enlightened', true);
    addFilter('__MACHINA__', 'filterMac', '__MACHINA__', true);
    addFilter('Visited', 'filterVis', 'Visited', false);
    addFilter('Captured', 'filterCap', 'Captured', false);
    addFilter('Scout Controlled', 'filterSco', 'Scout Controlled', false);
    $root.append(filters);

    var sorted = self.sortRows(libs.portalData.rowsForFaction(self.rows, self.factionFilter));
    var tableDiv = $('<div class="table-container"></div>');
    var table = $('<table class="portals"></table>');
    var thead = $('<thead></thead>');
    var hr = $('<tr></tr>');
    var cols = [
      { id: '#', label: '#', sort: null },
      { id: 'title', label: 'Portal Name', sort: 'title' },
      { id: 'level', label: 'Level', sort: 'level' },
      { id: 'team', label: 'Team', sort: 'team' },
      { id: 'health', label: 'Health', sort: 'health' },
      { id: 'resCount', label: 'Res', sort: 'resCount' },
      { id: 'links', label: 'Links', sort: 'links' },
      { id: 'fields', label: 'Fields', sort: 'fields' },
      { id: 'ap', label: 'AP', sort: 'ap' },
      { id: 'vc', label: 'V/C', sort: 'vc' },
      { id: 's', label: 'S', sort: 's' },
      { id: 'keys', label: 'Keys', sort: 'keys' },
    ];
    cols.forEach(function (col) {
      var th = $('<th></th>').text(col.label);
      if (col.sort) {
        th.addClass('sortable');
        if (self.sortBy === col.sort) th.addClass('sorted');
        th.on('click', function () {
          if (self.sortBy === col.sort) self.sortOrder *= -1;
          else {
            self.sortBy = col.sort;
            self.sortOrder = col.sort === 'title' ? 1 : -1;
          }
          self.renderTable(container);
        });
      }
      hr.append(th);
    });
    thead.append(hr);
    table.append(thead);
    var tbody = $('<tbody></tbody>');
    var COLORS_LVL = window.COLORS_LVL || [];

    sorted.forEach(function (r, idx) {
      var tr = $('<tr></tr>').addClass(libs.portalData.teamCss(r.teamId));
      tr.append($('<td class="alignR"></td>').text(idx + 1));
      var nameTd = $('<td class="portalTitle"></td>');
      var a = $('<a href="#"></a>').text(r.title);
      a.on('click', function (ev) {
        ev.preventDefault();
        self.jumpTo(r.guid, r.lat, r.lng);
        return false;
      });
      nameTd.append(a);
      tr.append(nameTd);
      var lvl = $('<td></td>').text('L' + r.level);
      if (COLORS_LVL[r.level]) lvl.css('background-color', COLORS_LVL[r.level]);
      tr.append(lvl);
      tr.append($('<td></td>').text(libs.portalData.teamAbbrev(r.teamId)));
      tr.append(
        $('<td class="alignR"></td>').text(r.teamId === 0 ? '-' : r.health != null ? r.health + '%' : '-')
      );
      tr.append($('<td class="alignR"></td>').text(r.resCount));
      tr.append($('<td class="alignR"></td>').text(r.links));
      tr.append($('<td class="alignR"></td>').text(r.fields));
      tr.append($('<td class="alignR"></td>').text(r.ap));
      tr.append($(self.historyCellHtml('vc', r)));
      tr.append($(self.historyCellHtml('s', r)));
      tr.append($('<td class="alignR"></td>').text(r.keys == null ? '' : r.keys));
      tbody.append(tr);
    });
    table.append(tbody);
    tableDiv.append(table);
    $root.append(tableDiv);
    $root.append($('<div class="apl-disclaimer"></div>').text(self.t('clickHint') + ' ' + self.t('keysHint')));
    self.writeScroll($root, savedScroll);
    self.refreshStats();
  };

  self.disableDialogSnap = function (dialog) {
    if (!dialog || typeof dialog.dialog !== 'function') return;
    var wrapper;
    try {
      wrapper = dialog.dialog('widget');
    } catch (e) {
      return;
    }
    if (!wrapper || typeof wrapper.draggable !== 'function') return;
    try {
      wrapper.draggable('option', 'snap', false);
      // IITC also sets containment to the window. A dialog that opens short and
      // then grows past the viewport gets clamped on the first drag.
      wrapper.draggable('option', 'containment', false);
    } catch (e2) {}
  };

  self.watchDesktopDrag = function (dialog) {
    self._dialogDragged = false;
    if (!dialog || typeof dialog.dialog !== 'function') return;
    var wrapper;
    try {
      wrapper = dialog.dialog('widget');
    } catch (e) {
      return;
    }
    if (!wrapper) return;
    var mark = function () {
      self._dialogDragged = true;
    };
    try {
      if (typeof wrapper.on === 'function') wrapper.on('dragstart', mark);
    } catch (e2) {}
  };

  self.fitDesktopDialog = function (dialog, opts) {
    if (self.isMobilePane() || !dialog || typeof dialog.dialog !== 'function') return;
    var viewH = window.innerHeight || 800;
    var maxH = Math.max(240, viewH - 32);
    try {
      dialog.dialog('option', 'maxHeight', maxH);
      // A drag during loading must not be undone by a later fit.
      if ((opts && opts.keepPosition) || self._dialogDragged) return;
      dialog.dialog('option', 'position', {
        my: 'center',
        at: 'center+100 center',
        of: window,
        collision: 'fit',
      });
    } catch (e) {}
  };

  self.updateDialogTitle = function () {
    var n = self.rows.length;
    var title = self.t('title') + ': ' + n + ' ' + self.t('portals');
    if (window.useAppPanes && window.useAppPanes()) {
      // pane title is static
    } else {
      var dlg = $('.ui-dialog-areaportallist');
      if (dlg.length) dlg.find('.ui-dialog-title').text(title);
    }
  };

  self.ensureCss = function () {
    if (document.getElementById('area-portal-list-css')) return;
    var css =
      '#areaportallist.mobile{background:transparent;border:0;height:100%;width:100%;max-width:100vw;left:0;top:0;position:absolute;overflow-x:hidden;overflow-y:auto;box-sizing:border-box;}' +
      '#apl-mobile-dock{position:fixed;z-index:5000;left:50%;bottom:max(36px,env(safe-area-inset-bottom,0px));transform:translateX(-50%);display:none;gap:8px;padding:6px 8px;background:#0e2433;border-radius:8px;}' +
      '#apl-mobile-dock .apl-dock-btn{appearance:none;border:0;background:#1b415e;color:#fff;width:40px;height:36px;border-radius:6px;font-size:20px;line-height:36px;padding:0;cursor:pointer;}' +
      '#areaportallist table{margin-top:5px;border-collapse:collapse;empty-cells:show;width:100%;clear:both;}' +
      '#areaportallist table td,#areaportallist table th{background-color:#1b415e;border-bottom:1px solid #0b314e;color:#fff;padding:3px;white-space:nowrap;vertical-align:middle;}' +
      '#areaportallist table th{text-align:center;}' +
      '#areaportallist table .alignR{text-align:right;}' +
      '#areaportallist table th.sortable{cursor:pointer;}' +
      '#areaportallist table .portalTitle{min-width:120px;max-width:240px;overflow:hidden;text-overflow:ellipsis;}' +
      '#areaportallist .sorted{color:#FFCE00;}' +
      '#areaportallist .filters{display:grid;grid-template-columns:1fr auto 1fr auto 1fr auto 1fr auto;grid-gap:1px;}' +
      '#areaportallist .filters div{padding:0.2em 0.3em;overflow:hidden;text-overflow:ellipsis;background-color:#0005;white-space:nowrap;}' +
      '#areaportallist .filters .count{text-align:right;}' +
      '#areaportallist .filters .apl-faction{cursor:pointer;}' +
      '#areaportallist .filters .apl-faction-on{box-shadow:inset 0 0 0 2px #ffce00;}' +
      '#areaportallist .filters .filterNeu{background-color:#666;}' +
      '#areaportallist .filters .filterVis.name:before,#areaportallist .filters .filterCap.name:before,#areaportallist .filters .filterSco.name:before{content:"";display:inline-block;width:11px;height:11px;border-radius:6px;margin:auto;margin-right:0.2em;vertical-align:-8%;}' +
      '#areaportallist .filters .filterVis.name:before{background-color:yellow;}' +
      '#areaportallist .filters .filterCap.name:before{background-color:red;}' +
      '#areaportallist .filters .filterSco.name:before{background-color:purple;}' +
      '#areaportallist .filters .filterNeu,#areaportallist .filters .filterEnl,#areaportallist .filters .filterRes,#areaportallist .filters .filterMac{grid-row:1;}' +
      '#areaportallist .filters .filterVis,#areaportallist .filters .filterCap,#areaportallist .filters .filterSco{grid-row:2;}' +
      '#areaportallist table tr.res td,#areaportallist .filters .filterRes{background-color:#005684;}' +
      '#areaportallist table tr.enl td,#areaportallist .filters .filterEnl{background-color:#017f01;}' +
      '#areaportallist table tr.mac td,#areaportallist .filters .filterMac{background-color:#a00;}' +
      '#areaportallist table tr.none td{background-color:#000;}' +
      '#areaportallist .history .icon{width:11px;height:11px;border-radius:6px;margin:auto;}' +
      '#areaportallist .history.unvisited .icon{background-color:white;}' +
      '#areaportallist .history.visited .icon{background-color:yellow;}' +
      '#areaportallist .history.captured .icon{background-color:red;}' +
      '#areaportallist .history.scoutControlled .icon{background-color:purple;}' +
      '#areaportallist .table-container{overflow:auto;max-height:70vh;}' +
      '#areaportallist.mobile .table-container{overflow-x:auto;max-width:100%;}' +
      '#areaportallist .apl-toolbar{display:flex;gap:6px;flex-wrap:wrap;align-items:center;justify-content:space-between;margin-bottom:6px;}' +
      '#areaportallist .apl-toolbar-left,#areaportallist .apl-toolbar-right{display:flex;gap:6px;flex-wrap:wrap;align-items:center;}' +
      '#areaportallist .apl-toolbar-right{margin-left:auto;justify-content:flex-end;max-width:100%;}' +
      '#areaportallist.mobile .apl-toolbar{width:100%;max-width:100vw;box-sizing:border-box;position:sticky;top:0;z-index:2;}' +
      '#areaportallist.mobile .apl-toolbar-left{order:1;flex-wrap:nowrap;}' +
      '#areaportallist.mobile .apl-toolbar-win{display:flex;gap:4px;align-items:center;margin-left:auto;order:2;flex:0 0 auto;}' +
      '#areaportallist.mobile .apl-toolbar-right{order:3;flex-basis:100%;margin-left:0;justify-content:flex-start;}' +
      '#areaportallist.mobile .apl-toolbar-right:empty{display:none;}' +
      '#areaportallist .apl-btn{cursor:pointer;}' +
      '#areaportallist.mobile .apl-btn{padding:2px 6px;font-size:12px;}' +
      '#apl-stats-modal{position:fixed;inset:0;z-index:6000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box;}' +
      '#apl-stats-modal .apl-stats-card{position:relative;width:100%;max-width:min(360px,100%);max-height:calc(100vh - 24px);overflow:auto;box-sizing:border-box;background:#0e2433;color:#fff;padding:28px 12px 12px;}' +
      '#apl-stats-modal .apl-stats-close{position:absolute;top:4px;right:4px;}' +
      '.apl-stats{color:#fff;}' +
      '.apl-stats-total{font-size:20px;font-weight:bold;text-align:center;margin-bottom:6px;}' +
      '.apl-pie{display:block;margin:0 auto 8px;max-width:100%;height:auto;}' +
      '.apl-stats-empty{text-align:center;margin-bottom:8px;}' +
      '.apl-stats-row{display:flex;align-items:center;gap:8px;margin:4px 0;}' +
      '.apl-stats-swatch{width:12px;height:12px;border-radius:6px;flex:0 0 auto;}' +
      '.apl-stats-name{flex:1 1 auto;}' +
      '.apl-stats-count{flex:0 0 auto;}' +
      '.ui-dialog.ui-dialog-areaportallist-stats{max-width:calc(100vw - 16px);}' +
      '#areaportallist .apl-status,#areaportallist .apl-warn{margin:0;padding:0;background:transparent;}' +
      '#areaportallist .apl-warn{color:#f0c0c0;}' +
      '#areaportallist .apl-disclaimer{margin-top:8px;opacity:0.85;font-size:11px;}' +
      '#areaportallist .apl-empty{padding:12px;}' +
      '.ui-dialog.ui-dialog-areaportallist{max-width:calc(100vw - 2px);}';
    $('<style id="area-portal-list-css">').text(css).appendTo('head');
  };

  self.syncFailChrome = function (container) {
    if (!container || typeof $ !== 'function') return;
    var $root = $(container);
    if (!$root || !$root.length) return;
    var toolbar = $root.children('.apl-toolbar');
    if (!toolbar.length) toolbar = $root.find('.apl-toolbar').first();
    var right = toolbar.find('.apl-toolbar-right');
    if (!right.length) {
      self.renderTable(container);
      return;
    }
    self.fillToolbarStatus(right);
  };

  self.open = async function (forceReload) {
    self.ensureCss();

    if (!window.plugin || !window.plugin.drawTools) {
      alert(self.t('noDrawTools'));
      return;
    }
    var shapes = self.collectShapes();
    if (!shapes.length) {
      alert(self.t('noShapes'));
      return;
    }
    // Baseline for this load, so a marker or polyline added while tiles are
    // still loading is not treated as an area change.
    self._shapeKey = self.shapeKey(shapes);

    var host;
    if (self.isMobilePane()) {
      self.mobileClosed = false;
      self.mobileMinimized = false;
      self.hideMobileDock();
      $('#areaportallist').remove();
      host = $('<div id="areaportallist" class="mobile"></div>').appendTo(document.body);
    } else {
      if ($('#areaportallist').length && !forceReload && self.rows.length) {
        // keep open; still reload below when forceReload
      }
      var dlg = window.dialog({
        html: $('<div id="areaportallist"></div>'),
        dialogClass: 'ui-dialog-areaportallist',
        title: self.t('title'),
        id: 'area-portal-list',
        width: 760,
        // jQuery UI centers the dialog. Shift the default a bit right of that,
        // and fit it so the whole window stays on screen.
        position: {
          my: 'center',
          at: 'center+100 center',
          of: window,
          collision: 'fit',
        },
      });
      // IITC dialog() sets the wrapper's draggable snap option to true.
      // Turn it off only on this dialog, including when the same id is opened again.
      self.disableDialogSnap(dlg);
      self._desktopDlg = dlg;
      self.watchDesktopDrag(dlg);
      self.fitDesktopDialog(dlg);
      host = $('#areaportallist');
    }

    self.listHost = host;
    var gen = ++self._loadGen;
    self.failedTileIds = [];
    self.loadState = { loading: true, done: 0, total: 0, failed: 0, cancelled: false };
    self.rows = [];
    self.renderTable(host);
    self.updateDialogTitle();

    var result = await self.buildRows({
      onProgress: function (p) {
        if (gen !== self._loadGen) return;
        self.loadState = { loading: true, done: p.done, total: p.total, failed: p.failed, cancelled: false };
        self.syncFailChrome(host);
      },
      onPartial: function (partial) {
        if (gen !== self._loadGen) return;
        self.rows = partial.rows || [];
        self.scheduleListRender(host, gen);
      },
    });

    if (gen !== self._loadGen) return;

    if (!result.ok) {
      self.failedTileIds = [];
      self.loadState = null;
      alert(self.t(result.reason === 'noShapes' ? 'noShapes' : 'empty'));
      return;
    }

    self.storeLoad(result);
    self.rows = result.rows;
    var fr = result.fetchResult || {};
    self.loadState = {
      loading: false,
      done: fr.done || 0,
      total: fr.total || 0,
      failed: self.failedTileIds.length,
      cancelled: !!fr.cancelled,
    };
    if (self._partialTimer) {
      clearTimeout(self._partialTimer);
      self._partialTimer = null;
    }
    self.renderTable(host);
    self.updateDialogTitle();
    self.listReady = true;
    self.mobileListStale = false;
    self._shapeKey = self.shapeKey(result.shapes || shapes);
    if (!self.isMobilePane()) self.fitDesktopDialog(self._desktopDlg);
  };

  self.onPaneChanged = function (pane) {
    if (!self.isMobilePane() || self._suppressPane) return;
    if (pane !== 'plugin-area-portal-list') return;
    if (self.listReady && !self.shapesChanged()) {
      self.restoreFullPane();
      return;
    }
    self.open(true);
  };

  self.onDrawTools = function () {
    // Draw Tools fires this for markers and polylines too. Only area shapes
    // (polygons and circles) change the list. Compare against the shape key
    // recorded when the current load started, so a marker placed while tiles
    // are still loading does not restart that load.
    if (!self.shapesChanged()) return;
    if (self.isMobilePane()) {
      self.mobileListStale = true;
      if (!self.mobileMinimized && !self.mobileClosed) self.open(true);
      return;
    }
    if ($('#areaportallist').length) self.open(true);
  };

  self.setup = function () {
    try {
      var saved = localStorage['plugin-area-portal-list-lang'];
      if (saved === 'en' || saved === 'zh') self.lang = saved;
    } catch (e) {}

    self.ensureCss();

    if (window.useAppPanes && window.useAppPanes()) {
      window.app.addPane('plugin-area-portal-list', self.t('toolbox'), 'list');
      if (window.IITC && IITC.hooks) IITC.hooks.on('paneChanged', self.onPaneChanged);
      else window.addHook('paneChanged', self.onPaneChanged);
    } else if (window.IITC && IITC.toolbox && IITC.toolbox.addButton) {
      IITC.toolbox.addButton({
        label: self.t('toolbox'),
        title: self.t('toolboxTitle'),
        action: function () {
          self.open(true);
        },
      });
    } else {
      $('#toolbox').append(
        $('<a href="#"></a>')
          .text(self.t('toolbox'))
          .attr('title', self.t('toolboxTitle'))
          .on('click', function (e) {
            e.preventDefault();
            self.open(true);
          })
      );
    }

    var hookOn = function (name, fn) {
      if (window.IITC && IITC.hooks && IITC.hooks.on) IITC.hooks.on(name, fn);
      else if (window.addHook) window.addHook(name, fn);
    };
    hookOn('pluginDrawTools', self.onDrawTools);
  };
})(window.plugin.areaPortalList);
