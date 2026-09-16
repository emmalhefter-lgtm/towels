'use strict';

/* Returns Desk — phone shoots the photos, desktop files the claim.
   Everything lives on the office machine; this is just the glass. */

var SHOT_TYPES = [
  { kind: 'box_outside', step: 'Shot 1', name: 'Sealed package', icon: '📦', hint: 'Before you open it' },
  { kind: 'return_slip', step: 'Shot 2', name: 'Return slip', icon: '🧾', hint: 'RMA + order ID visible' },
  { kind: 'item_in_box', step: 'Shot 3', name: 'Towel in the box', icon: '🧺', hint: 'Condition it came back in' },
  { kind: 'extra', step: 'Extra', name: 'Anything else', icon: '➕', hint: 'Stains, damage, close-ups' }
];

var STATUS_LABEL = {
  draft: 'Draft', ready: 'Ready', filed: 'Filed', reimbursed: 'Reimbursed', denied: 'Denied'
};

var state = { claims: [], current: null, generated: '', saveTimer: null, online: true };

var $ = function (sel) { return document.querySelector(sel); };
var el = function (tag, cls, text) {
  var node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};

/* ------------------------------------------------------------------- api */

function api(path, options) {
  return fetch('/api' + path, options).then(function (res) {
    setOnline(true);
    if (!res.ok) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        throw new Error(body.error || ('request failed (' + res.status + ')'));
      });
    }
    return res.status === 204 ? null : res.json();
  }).catch(function (err) {
    if (err instanceof TypeError) { setOnline(false); throw new Error('server unreachable'); }
    throw err;
  });
}

function setOnline(ok) {
  state.online = ok;
  $('#offline').classList.toggle('hidden', ok);
}

function toast(message, isError) {
  var node = $('#toast');
  node.textContent = message;
  node.className = 'toast show' + (isError ? ' err' : '');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(function () { node.className = 'toast'; }, 2400);
}

/* ------------------------------------------------------------- list view */

function statusOf(claim) { return claim.status || 'draft'; }

function matchesFilter(claim) {
  var q = $('#search').value.trim().toLowerCase();
  var status = $('#statusFilter').value;
  if (status && statusOf(claim) !== status) return false;
  if (!q) return true;
  return [claim.orderId, claim.rmaId, claim.asin, claim.itemTitle, claim.notes]
    .join(' ').toLowerCase().indexOf(q) !== -1;
}

function renderList() {
  var list = $('#claimList');
  list.innerHTML = '';
  var rows = state.claims.filter(matchesFilter);

  if (!rows.length) {
    list.appendChild(el('div', 'empty', state.claims.length
      ? 'Nothing matches that filter.'
      : 'No returns logged yet. Hit "+ New return" when a box lands on your desk.'));
  }

  rows.forEach(function (claim) {
    var row = el('div', 'claim-row');
    row.addEventListener('click', function () { openClaim(claim.id); });

    var grow = el('div', 'grow');
    grow.appendChild(el('div', 'id', claim.orderId || 'No order ID yet'));
    var reason = Narrative.findReason(claim.buyerReason);
    grow.appendChild(el('div', 'meta',
      [claim.itemTitle || claim.asin || 'Item not set',
       reason ? reason.label : 'reason not set',
       claim.photos.length + '/3 photos'].join(' · ')));

    row.appendChild(grow);
    row.appendChild(el('span', 'pill ' + statusOf(claim), STATUS_LABEL[statusOf(claim)] || 'Draft'));
    list.appendChild(row);
  });

  renderStats();
}

function renderStats() {
  var now = new Date();
  var month = state.claims.filter(function (c) {
    var d = new Date(c.createdAt);
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  });
  var money = function (v) { var n = parseFloat(String(v).replace(/[^0-9.]/g, '')); return isFinite(n) ? n : 0; };
  var recovered = month.reduce(function (sum, c) {
    return sum + (statusOf(c) === 'reimbursed' ? money(c.outcome) || money(c.labelCost) : 0);
  }, 0);
  var pending = month.filter(function (c) { return statusOf(c) === 'filed'; }).length;
  var todo = month.filter(function (c) { return statusOf(c) === 'draft' || statusOf(c) === 'ready'; }).length;

  var tiles = [
    ['Returns logged', month.length],
    ['Still to file', todo],
    ['Waiting on Amazon', pending],
    ['Recovered', '$' + recovered.toFixed(2)]
  ];
  var box = $('#stats');
  box.innerHTML = '';
  tiles.forEach(function (tile) {
    var card = el('div');
    card.appendChild(el('div', 'sub', tile[0])).style.cssText = 'color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.7px';
    var value = el('div', null, String(tile[1]));
    value.style.cssText = 'font-size:26px;font-weight:700;margin-top:2px';
    card.appendChild(value);
    box.appendChild(card);
  });
}

/* ----------------------------------------------------------- detail view */

function showList() {
  state.current = null;
  location.hash = '';
  $('#listView').classList.remove('hidden');
  $('#detailView').classList.add('hidden');
  $('#backBtn').classList.add('hidden');
  $('#topSub').textContent = 'SAFE-T claims for TowelsOutlet';
  renderList();
}

function openClaim(id) {
  var claim = state.claims.find(function (c) { return c.id === id; });
  if (!claim) return showList();
  state.current = claim;
  state.generated = Narrative.buildNarrative(claim);
  location.hash = '#' + id;
  $('#listView').classList.add('hidden');
  $('#detailView').classList.remove('hidden');
  $('#backBtn').classList.remove('hidden');
  $('#topSub').textContent = claim.orderId || 'New return';
  fillForm(claim);
  renderShots();
  renderSafetPick();
  clearSheetPreview();
}

function fillForm(claim) {
  document.querySelectorAll('#detailView [data-f]').forEach(function (input) {
    var value = claim[input.dataset.f];
    input.value = value == null ? '' : value;
  });
}

function collectForm() {
  var patch = {};
  document.querySelectorAll('#detailView [data-f]').forEach(function (input) {
    patch[input.dataset.f] = input.value;
  });
  return patch;
}

function renderSafetPick() {
  $('#safetPick').textContent = state.current
    ? Narrative.suggestSafetReason(state.current)
    : '—';
}

/* Regenerate the statement unless the user hand-edited it. */
function refreshNarrative(force) {
  var claim = state.current;
  if (!claim) return;
  var box = $('#narrative');
  var untouched = !box.value.trim() || box.value === state.generated;
  var next = Narrative.buildNarrative(claim);
  state.generated = next;
  if (force || untouched) {
    box.value = next;
    claim.narrative = next;
  }
  renderSafetPick();
}

function queueSave(immediate) {
  var claim = state.current;
  if (!claim) return;
  Object.assign(claim, collectForm());
  clearTimeout(state.saveTimer);
  var run = function () {
    $('#savedFlag').textContent = 'saving…';
    api('/claims/' + claim.id, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(collectForm())
    }).then(function (res) {
      Object.assign(claim, res.claim);
      $('#savedFlag').textContent = 'saved';
      $('#topSub').textContent = claim.orderId || 'New return';
    }).catch(function (err) {
      $('#savedFlag').textContent = '';
      toast(err.message, true);
    });
  };
  if (immediate) run(); else state.saveTimer = setTimeout(run, 600);
}

/* ---------------------------------------------------------------- photos */

function renderShots() {
  var claim = state.current;
  var wrap = $('#shots');
  wrap.innerHTML = '';

  SHOT_TYPES.forEach(function (type) {
    var existing = claim.photos.filter(function (p) { return p.kind === type.kind; });
    var tile = el('div', 'shot' + (existing.length ? ' done' : ''));

    var input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.setAttribute('capture', 'environment');
    tile.appendChild(input);

    if (existing.length) {
      var latest = existing[existing.length - 1];
      var img = document.createElement('img');
      img.src = '/api/claims/' + claim.id + '/photos/' + latest.id;
      img.alt = type.name;
      tile.appendChild(img);

      var overlay = el('div', 'overlay');
      overlay.appendChild(el('span', null, type.name + (existing.length > 1 ? ' ×' + existing.length : '')));
      var del = el('button', 'small danger', 'Retake');
      del.addEventListener('click', function (event) {
        event.stopPropagation();
        deletePhoto(latest.id);
      });
      overlay.appendChild(del);
      tile.appendChild(overlay);
    } else {
      tile.appendChild(el('div', 'icon', type.icon));
      tile.appendChild(el('div', 'step', type.step));
      tile.appendChild(el('div', 'name', type.name));
      tile.appendChild(el('div', 'step', type.hint));
    }

    tile.addEventListener('click', function () { input.click(); });
    input.addEventListener('change', function () {
      if (input.files && input.files[0]) uploadPhoto(input.files[0], type.kind, tile);
      input.value = '';
    });

    wrap.appendChild(tile);
  });
}

/* Phone cameras shoot 4000px monsters; Amazon only needs legible proof. */
function shrink(file) {
  return new Promise(function (resolve) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      var max = 1800;
      var scale = Math.min(1, max / Math.max(img.width, img.height));
      var canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(function (blob) {
        URL.revokeObjectURL(url);
        resolve(blob && blob.size ? blob : file);
      }, 'image/jpeg', 0.82);
    };
    img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
}

function uploadPhoto(file, kind, tile) {
  var busy = el('div', 'uploading', 'uploading…');
  tile.appendChild(busy);
  shrink(file).then(function (blob) {
    return api('/claims/' + state.current.id + '/photos?kind=' + kind, {
      method: 'POST',
      headers: { 'Content-Type': blob.type || 'image/jpeg' },
      body: blob
    });
  }).then(function (res) {
    Object.assign(state.current, res.claim);
    renderShots();
    refreshNarrative(false);
    clearSheetPreview();
    toast('Photo saved to the office computer');
  }).catch(function (err) {
    busy.remove();
    toast(err.message, true);
  });
}

function deletePhoto(photoId) {
  api('/claims/' + state.current.id + '/photos/' + photoId, { method: 'DELETE' })
    .then(function (res) {
      Object.assign(state.current, res.claim);
      renderShots();
      refreshNarrative(false);
      clearSheetPreview();
    })
    .catch(function (err) { toast(err.message, true); });
}

/* ------------------------------------------------------- evidence sheets */

// Amazon's SAFE-T upload caps out at 2 files, so the 3 shots get composited
// into 2 labeled sheets client-side (Pack.build) rather than making the
// person pick which photo to leave out.
var sheetFiles = [];

function clearSheetPreview() {
  sheetFiles = [];
  $('#sheetPreview').innerHTML = '';
  $('#sheetsFlag').textContent = '';
}

function buildSheets() {
  var claim = state.current;
  if (!claim.photos.length) return toast('No photos on this claim yet', true);

  $('#sheetsFlag').textContent = 'building…';
  $('#buildSheets').disabled = true;

  Pack.build(claim).then(function (files) {
    sheetFiles = files;
    renderSheetPreview();
    $('#sheetsFlag').textContent = files.length + ' file' + (files.length > 1 ? 's' : '') + ' ready';
    toast('Evidence sheets ready — drag both into the SAFE-T upload box');
  }).catch(function (err) {
    $('#sheetsFlag').textContent = '';
    toast(err.message, true);
  }).then(function () {
    $('#buildSheets').disabled = false;
  });
}

function renderSheetPreview() {
  var wrap = $('#sheetPreview');
  wrap.innerHTML = '';
  sheetFiles.forEach(function (file, i) {
    var tile = el('div', 'shot sheet-tile ready');
    var img = document.createElement('img');
    img.src = file.url;
    img.alt = file.title;
    tile.appendChild(img);

    var overlay = el('div', 'overlay');
    overlay.appendChild(el('span', null, 'File ' + (i + 1) + ' · ' + file.title + ' (' + file.count + ' photo' + (file.count > 1 ? 's' : '') + ')'));
    var dl = el('button', 'small primary', '↓ Save');
    dl.addEventListener('click', function () { Pack.download(file); });
    overlay.appendChild(dl);
    tile.appendChild(overlay);

    wrap.appendChild(tile);
  });
}

/* ------------------------------------------------------------ clipboard */

// LAN pages are not a secure context, so navigator.clipboard is often absent.
function copyText(text) {
  var done = function () { toast('Copied — paste it into the claim'); };
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(done).catch(function () { legacyCopy(text, done); });
  } else {
    legacyCopy(text, done);
  }
}

function legacyCopy(text, done) {
  var area = document.createElement('textarea');
  area.value = text;
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.appendChild(area);
  area.select();
  area.setSelectionRange(0, text.length);
  var ok = false;
  try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
  area.remove();
  if (ok) done(); else toast('Select the text and copy it manually', true);
}


/* ---------------------------------------------------------------- scanning */

var FIELD_NAMES = {
  orderId: 'Order ID',
  rmaId: 'Return / RMA ID',
  asin: 'ASIN',
  trackingId: 'Return tracking ID'
};

/** Drops a scanned code into its field and saves right away. */
function applyScan(hit, forcedField) {
  var field = forcedField || hit.field;
  if (!field) {
    copyText(hit.value);
    return toast('Scanned ' + hit.value + ' — copied, drop it where it goes');
  }
  var input = document.querySelector('#detailView [data-f="' + field + '"]');
  if (!input) return;
  input.value = hit.value;
  Object.assign(state.current, collectForm());
  refreshNarrative(false);
  queueSave(true);
  toast((FIELD_NAMES[field] || 'Scanned') + ': ' + hit.value);
}

function bindScanning() {
  document.querySelectorAll('[data-scan]').forEach(function (btn) {
    btn.addEventListener('click', function (event) {
      event.preventDefault();
      var field = btn.dataset.scan;
      Scan.open({
        title: 'Scan the ' + (FIELD_NAMES[field] || 'barcode'),
        onResult: function (hit) { applyScan(hit, field); }
      });
    });
  });

  var any = $('#scanAny');
  if (any) {
    any.addEventListener('click', function () {
      Scan.open({
        title: 'Scan any barcode',
        onResult: function (hit) { applyScan(hit, null); }
      });
    });
  }

  document.querySelectorAll('[data-copy]').forEach(function (btn) {
    btn.addEventListener('click', function (event) {
      event.preventDefault();
      var input = document.querySelector('#detailView [data-f="' + btn.dataset.copy + '"]');
      if (!input || !input.value.trim()) return toast('Nothing in that box yet', true);
      copyText(input.value.trim());
    });
  });
}

/* -------------------------------------------------------------- bootstrap */

function populateSelects() {
  var reasons = $('#buyerReason');
  reasons.appendChild(new Option('— pick the reason the buyer chose —', ''));
  Narrative.REASONS.forEach(function (reason) {
    reasons.appendChild(new Option(reason.label, reason.id));
  });
  var inspections = $('#inspection');
  Narrative.INSPECTIONS.forEach(function (item) {
    inspections.appendChild(new Option(item.label, item.id));
  });
}

function bindEvents() {
  $('#newBtn').addEventListener('click', function () {
    api('/claims', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'draft', inspection: 'as_sold', quantity: 1 })
    }).then(function (res) {
      state.claims.unshift(res.claim);
      openClaim(res.claim.id);
    }).catch(function (err) { toast(err.message, true); });
  });

  $('#backBtn').addEventListener('click', showList);
  $('#search').addEventListener('input', renderList);
  $('#statusFilter').addEventListener('change', renderList);

  document.querySelectorAll('#detailView [data-f]').forEach(function (input) {
    var isReasonField = ['buyerReason', 'inspection', 'buyerComment', 'inspectionNotes',
      'orderId', 'rmaId', 'asin', 'itemTitle', 'quantity', 'labelCost', 'orderValue'].indexOf(input.dataset.f) !== -1;
    input.addEventListener('input', function () {
      Object.assign(state.current || {}, collectForm());
      if (isReasonField) refreshNarrative(false);
      queueSave();
    });
    input.addEventListener('change', function () {
      Object.assign(state.current || {}, collectForm());
      if (isReasonField) refreshNarrative(false);
      queueSave(true);
    });
  });

  $('#regen').addEventListener('click', function () {
    refreshNarrative(true);
    queueSave(true);
    toast('Statement rebuilt');
  });

  $('#copyStatement').addEventListener('click', function () {
    copyText($('#narrative').value);
  });

  $('#zipBtn').addEventListener('click', function () {
    if (!state.current.photos.length) return toast('No photos on this claim yet', true);
    window.location.href = '/api/claims/' + state.current.id + '/zip';
  });

  $('#buildSheets').addEventListener('click', buildSheets);

  $('#deleteBtn').addEventListener('click', function () {
    if (!confirm('Delete this claim and its photos for good?')) return;
    api('/claims/' + state.current.id, { method: 'DELETE' }).then(function () {
      state.claims = state.claims.filter(function (c) { return c.id !== state.current.id; });
      showList();
      toast('Claim deleted');
    }).catch(function (err) { toast(err.message, true); });
  });

  window.addEventListener('hashchange', function () {
    var id = location.hash.slice(1);
    if (!id) showList();
    else if (!state.current || state.current.id !== id) openClaim(id);
  });

  // Phone and desktop look at the same data; pull fresh when a tab wakes up.
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) load(true);
  });
}

function load(silent) {
  return api('/claims').then(function (res) {
    state.claims = res.claims;
    var id = location.hash.slice(1);
    if (id && state.claims.some(function (c) { return c.id === id; })) {
      if (!state.current || state.current.id !== id) openClaim(id);
      else {
        var fresh = state.claims.find(function (c) { return c.id === id; });
        state.current.photos = fresh.photos;
        renderShots();
      }
    } else {
      renderList();
      if (state.current) showList();
    }
  }).catch(function (err) {
    if (!silent) toast(err.message, true);
  });
}

populateSelects();
bindEvents();
bindScanning();
load(false);
