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

// U+FEFF is the UTF-8 BOM once the string is encoded. Excel uses it to choose UTF-8
// instead of the system code page. Numbers ignores it. IITC.utils.exportFile passes
// this string to new Blob([text]), and a DOMString Blob part is always UTF-8, so the
// marker is the bytes EF BB BF in the downloaded file.
var UTF8_BOM = '\uFEFF';

function buildCsv(headers, rows) {
  var lines = [];
  lines.push(headers.map(escapeCsvCell).join(','));
  for (var i = 0; i < rows.length; i++) {
    lines.push(rows[i].map(escapeCsvCell).join(','));
  }
  return UTF8_BOM + lines.join('\r\n') + '\r\n';
}

module.exports = {
  escapeCsvCell: escapeCsvCell,
  buildCsv: buildCsv,
};
