/* Spawn Jobs - office live map (Leaflet). People markers from board.people[].last_point, pins for out-now jobs.
   sj-office.js calls SJOfficeMap.update(board, now) after each good board load. Pure helpers are exported for tests;
   under Node the module exits before touching the page. */
(function (root) {
  'use strict';
  var TZ = 'Asia/Manila';
  var STALE_MIN = 10;
  var COLORS = { lineman: '#025AC6', field: '#00A878', stale: '#9AA3AF', job: '#FFB725', urgent: '#E63329' };
  var TILES = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

  // ---------- pure helpers ----------
  // Same 3-line chooser lives on window.sjFrameSrc in js/dash.4.map.js (the dashboard cannot be imported by Node).
  function sjFrameSrc(cfg) {
    return (cfg && typeof cfg === 'object' && cfg.cc_tab === 'on') ? 'jobs/office.html' : 'spawn-jobs.html';
  }
  function staleness(at, now) {
    var t = at ? new Date(at).getTime() : NaN;
    if (isNaN(t)) return { ageMin: null, stale: true };
    var n = (now ? new Date(now) : new Date()).getTime();
    var m = Math.max(0, Math.floor((n - t) / 60000));
    return { ageMin: m, stale: m > STALE_MIN };
  }
  function ageText(at, now) {
    if (root.SJOffice && root.SJOffice.ageLabel) return root.SJOffice.ageLabel(at, now);
    if (typeof require === 'function') { try { return require('./sj-office.js').ageLabel(at, now); } catch (e) { /* fall through */ } }
    return '';
  }
  function hhmm(at) {
    var parts = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(at));
    var get = function (t) { return parts.filter(function (p) { return p.type === t; })[0].value; };
    return get('hour') + ':' + get('minute');
  }
  function markerLabel(person, now) {
    var at = person && person.last_point && person.last_point.at;
    var s = staleness(at, now);
    var label = (person && person.name || '?') + ' · ' + (ageText(at, now) || 'no signal');
    if (s.stale && at && !isNaN(new Date(at).getTime())) label += ' · no signal since ' + hhmm(at);
    return label;
  }
  function num(v) { if (v === null || v === undefined || v === '') return null; var n = Number(v); return isFinite(n) ? n : null; }
  function jobPins(jobs) {
    var out = [];
    (jobs || []).forEach(function (j) {
      if (j.status !== 'dispatched' && j.status !== 'in_progress') return;
      var r = j.record, lat = r && num(r.lat), lng = r && num(r.lng);
      if (lat === null || lng === null) return;
      out.push({ lat: lat, lng: lng, urgent: j.priority === 'urgent', label: (r.name || 'Job') + ' · ' + (j.crew || []).join(', ') });
    });
    return out;
  }
  // Leaflet treats a string tooltip as HTML; names come from sheets/Telegram, so tooltips are built with textContent.
  function textEl(str) { var e = document.createElement('span'); e.textContent = str; return e; }
  var helpers = { staleness: staleness, markerLabel: markerLabel, sjFrameSrc: sjFrameSrc, jobPins: jobPins };
  root.SJOfficeMap = helpers;
  if (typeof module !== 'undefined') module.exports = helpers;
  if (typeof document === 'undefined' || !document.getElementById('sjo-map')) return;

  // ---------- map ----------
  var map = null, layer = null, fitted = false;
  function ensure() {
    if (map) return true;
    if (typeof L === 'undefined') return false;
    map = L.map('sjo-map').setView([8.15, 123.27], 10);
    L.tileLayer(TILES, { attribution: '© OpenStreetMap', maxZoom: 19 }).addTo(map);
    layer = L.layerGroup().addTo(map);
    return true;
  }
  helpers.update = function (board, now) {
    if (!board || !ensure()) return;
    layer.clearLayers();
    var pts = [];
    (board.people || []).forEach(function (p) {
      var lp = p.last_point, lat = lp && num(lp.lat), lng = lp && num(lp.lng);
      if (lat === null || lng === null) return;
      var ring = p.role === 'field' ? COLORS.field : COLORS.lineman;
      var st = staleness(lp.at, now);
      var m = L.circleMarker([lat, lng], {
        radius: 9, weight: 3, color: st.stale ? ring : '#FFFFFF', fillColor: st.stale ? COLORS.stale : ring, fillOpacity: 0.95
      }).bindTooltip(textEl(markerLabel(p, now)));
      m.addTo(layer); pts.push([lat, lng]);
    });
    jobPins(board.jobs).forEach(function (pin) {
      var c = pin.urgent ? COLORS.urgent : COLORS.job;
      L.circleMarker([pin.lat, pin.lng], { radius: 7, weight: 2, color: '#111827', fillColor: c, fillOpacity: 1 })
        .bindTooltip(textEl(pin.label)).addTo(layer);
      pts.push([pin.lat, pin.lng]);
    });
    if (!fitted && pts.length) { fitted = true; map.fitBounds(pts, { padding: [30, 30], maxZoom: 15 }); }
  };
  // the map sits in a card that can resize; keep tiles correct
  window.addEventListener('resize', function () { if (map) map.invalidateSize(); });
})(typeof window !== 'undefined' ? window : globalThis);
