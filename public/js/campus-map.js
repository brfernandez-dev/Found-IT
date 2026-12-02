// public/js/campus-map.js
// Leaflet campus map. Pins come from /map/data and refresh every 30 s.
// Text is always added with textContent, never innerHTML.
(function () {
  var el = document.getElementById('campus-map');
  var placesDetails = document.getElementById('places-details');
  if (placesDetails && window.matchMedia && window.matchMedia('(max-width: 820px)').matches) {
    placesDetails.open = false;
  }
  if (!el || typeof L === 'undefined') return;

  // Place coordinates use the tall reference layout; the website image is rotated clockwise.
  var SOURCE_W = 830;
  var SOURCE_H = 2201;
  var IMG_W = 1632;
  var IMG_H = 616;
  var BOUNDS = [[0, 0], [IMG_H, IMG_W]];
  function toLatLng(x, y) {
    var mapX = (SOURCE_H - y) * IMG_W / SOURCE_H;
    var mapY = x * IMG_H / SOURCE_W;
    return [IMG_H - mapY, mapX];
  }

  var map = L.map(el, {
    crs: L.CRS.Simple,
    minZoom: -4,
    maxZoom: 1.5,
    zoomSnap: 0.05,
    zoomDelta: 0.25,
    zoomControl: true,
    scrollWheelZoom: false,
    attributionControl: true,
    maxBoundsViscosity: 0.8,
    tap: true
  });
  L.imageOverlay('/images/campus-map.jpg', BOUNDS, {
    attribution: 'Campus imagery © Google, Maxar'
  }).addTo(map);
  // Fit the whole wide image and start in its center.
  function fitMap() {
    if (!el.clientWidth || !el.clientHeight) return;
    var widthZoom = Math.log(el.clientWidth / IMG_W) / Math.LN2;
    var heightZoom = Math.log(el.clientHeight / IMG_H) / Math.LN2;
    var z = Math.floor(Math.min(widthZoom, heightZoom, 1) * 20) / 20;
    map.setMinZoom(z);
    map.setView([IMG_H / 2, IMG_W / 2], z, { animate: false });
  }
  fitMap();
  map.setMaxBounds([[-150, -200], [IMG_H + 150, IMG_W + 200]]);
  window.addEventListener('resize', function () {
    map.invalidateSize({ pan: false });
    fitMap();
  });

  // Tap/click twice or use the buttons to zoom; scroll wheel only after focusing the map
  el.addEventListener('focus', function () { map.scrollWheelZoom.enable(); });
  el.addEventListener('blur', function () { map.scrollWheelZoom.disable(); });

  var markers = {};
  var placeData = {};

  function stateOf(p) { return p.lost ? 'lost' : (p.found ? 'found' : 'none'); }

  function makeIcon(p) {
    var count = p.lost + p.found;
    var span = document.createElement('span');
    span.className = 'pin pin-' + stateOf(p);
    if (count) {
      var label = document.createElement('span');
      label.className = 'pin-count';
      label.textContent = String(count);
      span.appendChild(label);
    }
    return L.divIcon({ html: span, className: 'pin-wrap', iconSize: [34, 40], iconAnchor: [17, 38] });
  }

  function popupFor(p) {
    var box = document.createElement('div');
    box.className = 'pin-popup';
    var h = document.createElement('strong');
    h.textContent = p.name;
    box.appendChild(h);
    if (!p.items.length) {
      var none = document.createElement('p');
      none.textContent = 'No open reports here.';
      box.appendChild(none);
      return box;
    }
    var ul = document.createElement('ul');
    p.items.forEach(function (it) {
      var li = document.createElement('li');
      var a = document.createElement('a');
      a.href = '/items/' + encodeURIComponent(it.id);
      a.textContent = (it.type === 'lost' ? 'Lost: ' : 'Found: ') + it.title;
      li.appendChild(a);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    var total = p.lost + p.found;
    if (total > p.items.length) {
      var more = document.createElement('p');
      more.textContent = '+' + (total - p.items.length) + ' more on the campus board';
      box.appendChild(more);
    }
    return box;
  }

  function setText(id, value) {
    var n = document.getElementById(id);
    if (n) n.textContent = String(value);
  }

  function render(data) {
    data.places.forEach(function (p) {
      placeData[p.id] = p;
      if (markers[p.id]) {
        markers[p.id].setIcon(makeIcon(p));
        markers[p.id].setPopupContent(popupFor(p));
      } else {
        markers[p.id] = L.marker(toLatLng(p.x, p.y), { icon: makeIcon(p), title: p.name, keyboard: true })
          .bindPopup(popupFor(p))
          .addTo(map);
      }
    });

    setText('stat-lost', data.stats.openLost);
    setText('stat-found', data.stats.openFound);
    setText('stat-pending', data.stats.pending);
    setText('stat-returned', data.stats.returned);
    setText('stat-time', new Date(data.generatedAt).toLocaleString('en-PH', {
      timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'
    }));

    var note = document.getElementById('unmatched-note');
    if (note) {
      note.hidden = !data.unmatchedCount;
      setText('unmatched-count', data.unmatchedCount);
    }

    // places list counts
    data.places.forEach(function (p) {
      var btn = document.querySelector('.nexus-place[data-place="' + p.id + '"] .nexus-place-counts');
      if (!btn) return;
      btn.textContent = '';
      var any = false;
      [['lost', 'lost'], ['found', 'found']].forEach(function (k) {
        if (p[k[0]]) {
          var b = document.createElement('b');
          b.className = 'chip chip-' + k[1];
          b.textContent = p[k[0]] + ' ' + k[1];
          btn.appendChild(b);
          any = true;
        }
      });
      if (!any) {
        var c = document.createElement('b');
        c.className = 'chip chip-none';
        c.textContent = 'Clear';
        btn.appendChild(c);
      }
    });

    // pulse list
    var list = document.getElementById('pulse-list');
    if (list) {
      list.textContent = '';
      if (!data.recent.length) {
        var empty = document.createElement('li');
        empty.className = 'nexus-empty';
        empty.textContent = 'No reports yet.';
        list.appendChild(empty);
      }
      data.recent.forEach(function (it) {
        var li = document.createElement('li');
        var a = document.createElement('a');
        a.className = 'nexus-pulse-item';
        a.href = '/items/' + encodeURIComponent(it.id);
        var badge = document.createElement('span');
        badge.className = 'badge badge-' + (it.type === 'lost' ? 'lost' : 'found');
        badge.textContent = it.type === 'lost' ? 'Lost' : 'Found';
        var text = document.createElement('span');
        text.className = 'nexus-pulse-text';
        var s = document.createElement('strong');
        s.textContent = it.title;
        var sm = document.createElement('small');
        sm.textContent = (it.location || 'No location') + (it.reference_no ? ' · ' + it.reference_no : '');
        text.appendChild(s);
        text.appendChild(sm);
        a.appendChild(badge);
        a.appendChild(text);
        li.appendChild(a);
        list.appendChild(li);
      });
    }
  }

  function load() {
    fetch('/map/data', { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(); })
      .then(render)
      .catch(function () { /* keep the last good data */ });
  }

  load();
  setInterval(function () { if (!document.hidden) load(); }, 30000);

  // Tap a place in the list -> fly to it and open its popup
  document.getElementById('places-list').addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('.nexus-place') : null;
    if (!btn) return;
    var id = btn.getAttribute('data-place');
    var m = markers[id];
    if (!m) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    map.flyTo(m.getLatLng(), 0.75, { duration: 0.8 });
    m.openPopup();
  });

  // Radar sweep on/off
  var radar = document.getElementById('radar');
  var toggle = document.getElementById('radar-toggle');
  if (toggle && radar) {
    toggle.addEventListener('click', function () {
      var on = toggle.getAttribute('aria-pressed') !== 'true';
      toggle.setAttribute('aria-pressed', String(on));
      toggle.textContent = 'Radar sweep: ' + (on ? 'on' : 'off');
      radar.hidden = !on;
    });
  }

  // Pin helper: open /map?pin=1 and tap a spot to read its x/y position
  // for data/campus-places.json
  if (/[?&]pin=1\b/.test(location.search)) {
    map.on('click', function (e) {
      var mapY = IMG_H - e.latlng.lat;
      var x = Math.round(mapY * SOURCE_W / IMG_H);
      var y = Math.round(SOURCE_H - e.latlng.lng * SOURCE_H / IMG_W);
      var box = document.createElement('div');
      box.textContent = '"x": ' + x + ', "y": ' + y;
      box.style.fontFamily = 'monospace';
      L.popup().setLatLng(e.latlng).setContent(box).openOn(map);
      if (navigator.clipboard) navigator.clipboard.writeText('"x": ' + x + ', "y": ' + y).catch(function () {});
    });
  }
}());