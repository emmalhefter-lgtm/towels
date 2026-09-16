'use strict';

/* Amazon's SAFE-T form takes a maximum of 2 attachments, and the job needs
   three shots (sealed package, return slip, towel in the box). So the photos
   get composited into at most two captioned evidence sheets:

     Sheet 1 — the package as it arrived, plus the return slip
     Sheet 2 — the contents on opening

   Every sheet carries the order ID, RMA and date across the top, so a
   reviewer can tie the picture to the claim without taking our word for it. */

var Pack = (function () {

  var SHEET_W = 1700;
  var SHEET_H = 1250;
  var HEADER_H = 96;
  var GAP = 14;
  var CAPTION_H = 52;

  var CAPTIONS = {
    box_outside: 'Return package as received, unopened',
    return_slip: 'Amazon return authorization slip found inside',
    item_in_box: 'Returned merchandise in the opened package',
    extra: 'Additional detail of the returned item'
  };

  var SHEETS = [
    { title: 'Package as received', kinds: ['box_outside', 'return_slip'] },
    { title: 'Contents on opening', kinds: ['item_in_box', 'extra'] }
  ];

  function loadImage(src) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('could not load ' + src)); };
      img.src = src;
    });
  }

  /** Splits a claim's photos across the sheets, keeping shot order. */
  function planSheets(claim) {
    var photos = claim.photos || [];
    var used = {};
    var plan = SHEETS.map(function (sheet) {
      var picks = photos.filter(function (photo) {
        return sheet.kinds.indexOf(photo.kind) !== -1;
      });
      picks.forEach(function (photo) { used[photo.id] = true; });
      return { title: sheet.title, photos: picks };
    });

    // Anything with an unexpected kind still gets carried, never dropped.
    var leftovers = photos.filter(function (photo) { return !used[photo.id]; });
    if (leftovers.length) plan[1].photos = plan[1].photos.concat(leftovers);

    return plan.filter(function (sheet) { return sheet.photos.length; });
  }

  function gridFor(count) {
    if (count <= 1) return { cols: 1, rows: 1 };
    if (count === 2) return { cols: 2, rows: 1 };
    if (count <= 4) return { cols: 2, rows: 2 };
    return { cols: 3, rows: Math.ceil(count / 3) };
  }

  function drawHeader(ctx, claim, sheet, index, total) {
    ctx.fillStyle = '#111418';
    ctx.fillRect(0, 0, SHEET_W, HEADER_H);
    ctx.fillStyle = '#ff7a59';
    ctx.fillRect(0, HEADER_H - 4, SHEET_W, 4);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px Arial, Helvetica, sans-serif';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(sheet.title, 28, 43);

    var line = [
      'Order ' + (claim.orderId || '—'),
      claim.rmaId ? 'RMA ' + claim.rmaId : null,
      claim.asin ? 'ASIN ' + claim.asin : null,
      'Qty ' + (claim.quantity || 1)
    ].filter(Boolean).join('   ·   ');

    ctx.fillStyle = '#b9c2d0';
    ctx.font = '23px Arial, Helvetica, sans-serif';
    ctx.fillText(line, 28, 76);

    var stamp = 'Sheet ' + index + ' of ' + total + '  ·  ' + new Date().toLocaleDateString();
    ctx.textAlign = 'right';
    ctx.fillText(stamp, SHEET_W - 28, 76);
    ctx.font = 'bold 24px Arial, Helvetica, sans-serif';
    ctx.fillStyle = '#ff7a59';
    ctx.fillText('RETURN EVIDENCE', SHEET_W - 28, 40);
    ctx.textAlign = 'left';
  }

  function drawPanel(ctx, img, caption, box) {
    ctx.fillStyle = '#0d0f13';
    ctx.fillRect(box.x, box.y, box.w, box.h);

    var area = { x: box.x, y: box.y, w: box.w, h: box.h - CAPTION_H };
    var scale = Math.min(area.w / img.width, area.h / img.height);
    var w = img.width * scale;
    var h = img.height * scale;
    ctx.drawImage(img, area.x + (area.w - w) / 2, area.y + (area.h - h) / 2, w, h);

    ctx.fillStyle = '#1b1f27';
    ctx.fillRect(box.x, box.y + box.h - CAPTION_H, box.w, CAPTION_H);
    ctx.fillStyle = '#e8eaf0';
    ctx.font = '22px Arial, Helvetica, sans-serif';

    // Trim the caption rather than let it run past the panel edge.
    var text = caption;
    while (ctx.measureText(text).width > box.w - 28 && text.length > 4) {
      text = text.slice(0, -2);
    }
    if (text !== caption) text = text.slice(0, -1) + '…';
    ctx.fillText(text, box.x + 14, box.y + box.h - CAPTION_H / 2 + 8);

    ctx.strokeStyle = '#2a2f3a';
    ctx.lineWidth = 2;
    ctx.strokeRect(box.x + 1, box.y + 1, box.w - 2, box.h - 2);
  }

  function renderSheet(claim, sheet, index, total) {
    var canvas = document.createElement('canvas');
    canvas.width = SHEET_W;
    canvas.height = SHEET_H;
    var ctx = canvas.getContext('2d');

    ctx.fillStyle = '#05070a';
    ctx.fillRect(0, 0, SHEET_W, SHEET_H);
    drawHeader(ctx, claim, sheet, index, total);

    var grid = gridFor(sheet.photos.length);
    var areaY = HEADER_H + GAP;
    var areaH = SHEET_H - areaY - GAP;
    var cellW = (SHEET_W - GAP * (grid.cols + 1)) / grid.cols;
    var cellH = (areaH - GAP * (grid.rows - 1)) / grid.rows;

    var sources = sheet.photos.map(function (photo) {
      return loadImage('/api/claims/' + claim.id + '/photos/' + photo.id);
    });

    return Promise.all(sources).then(function (images) {
      images.forEach(function (img, i) {
        var col = i % grid.cols;
        var row = Math.floor(i / grid.cols);
        drawPanel(ctx, img, CAPTIONS[sheet.photos[i].kind] || CAPTIONS.extra, {
          x: GAP + col * (cellW + GAP),
          y: areaY + row * (cellH + GAP),
          w: cellW,
          h: cellH
        });
      });

      return new Promise(function (resolve) {
        canvas.toBlob(function (blob) {
          resolve({
            name: fileName(claim, index),
            blob: blob,
            url: canvas.toDataURL('image/jpeg', 0.6), // preview only, kept small
            title: sheet.title,
            count: sheet.photos.length
          });
        }, 'image/jpeg', 0.9);
      });
    });
  }

  function fileName(claim, index) {
    var base = String(claim.orderId || 'return').replace(/[^a-zA-Z0-9-]+/g, '-');
    return base + '_evidence-' + index + '.jpg';
  }

  /**
   * Builds the files to attach to the SAFE-T claim.
   * @returns {Promise<{name: string, blob: Blob, url: string, title: string, count: number}[]>}
   */
  function build(claim) {
    var plan = planSheets(claim);
    if (!plan.length) return Promise.reject(new Error('No photos on this claim yet'));
    return Promise.all(plan.map(function (sheet, i) {
      return renderSheet(claim, sheet, i + 1, plan.length);
    }));
  }

  function download(file) {
    var url = URL.createObjectURL(file.blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  return { build: build, download: download, planSheets: planSheets };
})();

if (typeof module === 'object' && module.exports) module.exports = Pack;
