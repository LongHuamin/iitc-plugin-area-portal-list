/**
 * Portal history bit decoding (matches IITC.portal.decode).
 */
'use strict';

function decodeHistory(bitarray) {
  var raw = bitarray == null ? 0 : Number(bitarray) || 0;
  return {
    _raw: raw,
    visited: !!(raw & 1),
    captured: !!(raw & 2),
    scoutControlled: !!(raw & 4),
  };
}

module.exports = { decodeHistory: decodeHistory };
