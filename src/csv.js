/**
 * CSV helpers.
 */
'use strict';

function escapeCsvCell(val) {
  var s = val == null ? '' : String(val);
  if (/[",\r\n]/.test(s)) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

function buildCsv(headers, rows) {
  var lines = [];
  lines.push(headers.map(escapeCsvCell).join(','));
  for (var i = 0; i < rows.length; i++) {
    lines.push(rows[i].map(escapeCsvCell).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

module.exports = {
  escapeCsvCell: escapeCsvCell,
  buildCsv: buildCsv,
};
