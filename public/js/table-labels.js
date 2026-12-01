// public/js/table-labels.js
// Copies each column heading onto its cells (data-label) so the CSS can
// show them when a table turns into stacked cards on phones. Harmless on
// desktop: the attribute is not used by any desktop rule.
(function () {
  var tables = document.querySelectorAll('table.admin-table, table.profile-report-table, table.data-table');
  Array.prototype.forEach.call(tables, function (table) {
    var heads = Array.prototype.map.call(
      table.querySelectorAll('thead th'),
      function (th) { return th.textContent.replace(/\s+/g, ' ').trim(); }
    );
    if (!heads.length) return;
    Array.prototype.forEach.call(table.querySelectorAll('tbody tr'), function (row) {
      Array.prototype.forEach.call(row.children, function (cell, i) {
        if (cell.tagName === 'TD' && heads[i] && !cell.hasAttribute('data-label')) {
          cell.setAttribute('data-label', heads[i]);
        }
      });
    });
  });
}());