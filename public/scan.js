'use strict';

/* Barcode scanning for the phone.

   Live camera needs a secure context (https or localhost). On a plain
   http:// LAN address the browser blocks getUserMedia outright, so there is
   always a second path: shoot a still of the barcode and decode the photo.
   That one works everywhere with no setup. */

var Scan = (function () {

  var HINTS = null;

  function hints() {
    if (HINTS || typeof ZXing === 'undefined') return HINTS;
    var F = ZXing.BarcodeFormat;
    var map = new Map();
    map.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, [
      F.CODE_128, F.CODE_39, F.CODE_93, F.ITF, F.CODABAR,
      F.QR_CODE, F.DATA_MATRIX, F.PDF_417, F.EAN_13, F.UPC_A
    ]);
    map.set(ZXing.DecodeHintType.TRY_HARDER, true);
    HINTS = map;
    return HINTS;
  }

  /* ---------------------------------------------------- value classifier */

  // Strip the GS1/USPS routing prefix: 420 + 5 or 9 digit ZIP glued in front.
  function unwrapUsps(value) {
    var m = /^420\d{5}(\d{9})?(\d{20,22})$/.exec(value);
    return m ? m[2] : value;
  }

  /** Works out which field a scanned code belongs in. */
  function classify(raw) {
    var value = String(raw || '').trim();
    if (!value) return { field: null, value: value };
    var upper = value.toUpperCase();

    if (/^\d{3}-\d{7}-\d{7}$/.test(upper)) return { field: 'orderId', value: upper, what: 'Order ID' };
    if (/^B0[0-9A-Z]{8}$/.test(upper)) return { field: 'asin', value: upper, what: 'ASIN' };
    if (/^1Z[0-9A-Z]{16}$/.test(upper)) return { field: 'trackingId', value: upper, what: 'UPS tracking' };

    var digits = unwrapUsps(upper.replace(/\s+/g, ''));
    if (/^(94|93|92|95|96|97|82)\d{18,20}$/.test(digits)) return { field: 'trackingId', value: digits, what: 'USPS tracking' };
    if (/^\d{20,22}$/.test(digits)) return { field: 'trackingId', value: digits, what: 'Tracking number' };
    if (/^\d{12}$|^\d{15}$|^\d{18}$/.test(digits)) return { field: 'trackingId', value: digits, what: 'FedEx tracking' };

    // Amazon RMA IDs are mixed case (DTyg5Sl3RRMA) — keep the original casing.
    if (/^[A-Za-z0-9]{8,18}$/.test(value)) return { field: 'rmaId', value: value, what: 'Return / RMA ID' };

    return { field: null, value: value, what: 'Scanned code' };
  }

  /* ------------------------------------------------------------ feedback */

  function chirp() {
    try {
      if (navigator.vibrate) navigator.vibrate(60);
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      var ctx = new Ctx();
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.frequency.value = 1180;
      gain.gain.value = 0.08;
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.09);
      setTimeout(function () { ctx.close(); }, 300);
    } catch (err) { /* sound is a nicety, never a blocker */ }
  }

  /* --------------------------------------------------------------- overlay */

  function buildOverlay(title) {
    var root = document.createElement('div');
    root.className = 'scan-overlay';
    root.innerHTML =
      '<div class="scan-head">' +
        '<div class="scan-title"></div>' +
        '<button class="scan-close" type="button">Close</button>' +
      '</div>' +
      '<div class="scan-stage">' +
        '<video class="scan-video" playsinline muted autoplay></video>' +
        '<div class="scan-frame"><span></span></div>' +
      '</div>' +
      '<div class="scan-foot">' +
        '<div class="scan-status">Starting the camera&hellip;</div>' +
        '<div class="scan-actions">' +
          '<button class="scan-torch hidden" type="button">🔦 Light</button>' +
          '<button class="scan-photo primary" type="button">📷 Snap the barcode</button>' +
        '</div>' +
        '<input class="scan-file" type="file" accept="image/*" capture="environment" hidden>' +
      '</div>';
    root.querySelector('.scan-title').textContent = title || 'Scan a barcode';
    document.body.appendChild(root);
    return root;
  }

  /* ----------------------------------------------------------------- open */

  /**
   * @param {{title?: string, onResult: (hit: {field: string|null, value: string, what: string}) => void}} options
   */
  function open(options) {
    var root = buildOverlay(options.title);
    var video = root.querySelector('.scan-video');
    var status = root.querySelector('.scan-status');
    var fileInput = root.querySelector('.scan-file');
    var torchBtn = root.querySelector('.scan-torch');
    var stream = null;
    var reader = null;
    var detector = null;
    var loopId = null;
    var closed = false;

    function say(text) { status.innerHTML = text; }

    function close() {
      if (closed) return;
      closed = true;
      if (loopId) cancelAnimationFrame(loopId);
      if (reader) { try { reader.reset(); } catch (err) { /* already torn down */ } }
      if (stream) stream.getTracks().forEach(function (track) { track.stop(); });
      root.remove();
      document.removeEventListener('keydown', onKey);
    }

    function onKey(event) { if (event.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    root.querySelector('.scan-close').addEventListener('click', close);

    function hit(raw) {
      if (closed || !raw) return;
      var result = classify(raw);
      chirp();
      close();
      options.onResult(result);
    }

    /* ---- path A: live camera ---- */

    function startLive() {
      var canScan = window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
      if (!canScan) {
        root.querySelector('.scan-stage').classList.add('no-cam');
        say('Live scanning needs a secure connection. Tap <b>Snap the barcode</b> &mdash; ' +
            'take one photo of it and the number gets read off the picture.');
        return;
      }

      navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      }).then(function (media) {
        if (closed) { media.getTracks().forEach(function (t) { t.stop(); }); return; }
        stream = media;
        video.srcObject = media;
        say('Hold the barcode inside the box.');
        setupTorch(media);
        return video.play().catch(function () { /* autoplay quirks; frames still arrive */ });
      }).then(function () {
        if (closed || !stream) return;
        if ('BarcodeDetector' in window) return runNativeDetector();
        return runZxing();
      }).catch(function (err) {
        root.querySelector('.scan-stage').classList.add('no-cam');
        var denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
        say(denied
          ? 'Camera permission was blocked. Tap <b>Snap the barcode</b> instead &mdash; that reads it off a photo.'
          : 'No camera available here. Tap <b>Snap the barcode</b> to read it off a photo.');
      });
    }

    function setupTorch(media) {
      var track = media.getVideoTracks()[0];
      var caps = track.getCapabilities ? track.getCapabilities() : {};
      if (!caps || !caps.torch) return;
      var on = false;
      torchBtn.classList.remove('hidden');
      torchBtn.addEventListener('click', function () {
        on = !on;
        track.applyConstraints({ advanced: [{ torch: on }] }).catch(function () {});
        torchBtn.classList.toggle('on', on);
      });
    }

    // Native detector: fastest path, present on Chrome for Android.
    function runNativeDetector() {
      detector = new window.BarcodeDetector({
        formats: ['code_128', 'code_39', 'code_93', 'itf', 'codabar', 'qr_code', 'data_matrix', 'pdf417', 'ean_13', 'upc_a']
      });
      var tick = function () {
        if (closed) return;
        if (video.readyState < 2) { loopId = requestAnimationFrame(tick); return; }
        detector.detect(video).then(function (codes) {
          if (codes && codes.length) hit(codes[0].rawValue);
          else loopId = requestAnimationFrame(tick);
        }).catch(function () {
          loopId = requestAnimationFrame(tick);
        });
      };
      tick();
    }

    // Fallback decoder for browsers with no BarcodeDetector (iOS Safari).
    function runZxing() {
      if (typeof ZXing === 'undefined') {
        say('Decoder failed to load. Tap <b>Snap the barcode</b> instead.');
        return;
      }
      reader = new ZXing.BrowserMultiFormatReader(hints(), 200);
      reader.decodeFromStream(stream, video, function (result) {
        if (result) hit(result.getText());
      }).catch(function () {
        say('Could not start the live decoder. Tap <b>Snap the barcode</b> instead.');
      });
    }

    /* ---- path B: decode a still photo (works on plain http) ---- */

    root.querySelector('.scan-photo').addEventListener('click', function () { fileInput.click(); });

    fileInput.addEventListener('change', function () {
      var file = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      if (!file) return;
      say('Reading the photo&hellip;');
      decodeImage(file).then(function (value) {
        if (value) return hit(value);
        say('No barcode found in that shot. Get closer, fill the frame with just the barcode, ' +
            'and keep it flat &mdash; then try again.');
      }).catch(function () {
        say('Could not read that photo. Try again with the barcode filling the frame.');
      });
    });

    function decodeImage(file) {
      return new Promise(function (resolve, reject) {
        if (typeof ZXing === 'undefined') return reject(new Error('decoder missing'));
        var url = URL.createObjectURL(file);
        var img = new Image();
        img.onload = function () {
          // Try the shot as-is, then a contrast-boosted copy for dim phone photos.
          var value = attempt(img, false) || attempt(img, true);
          URL.revokeObjectURL(url);
          resolve(value);
        };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('bad image')); };
        img.src = url;
      });
    }

    /** Decodes a still frame through ZXing's low-level reader. */
    function attempt(img, boost) {
        var max = 1600;
        var scale = Math.min(1, max / Math.max(img.width, img.height));
        var canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        if (boost) {
          var frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
          var px = frame.data;
          for (var i = 0; i < px.length; i += 4) {
            var grey = (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114);
            var hard = grey > 128 ? 255 : 0;
            px[i] = px[i + 1] = px[i + 2] = hard;
          }
          ctx.putImageData(frame, 0, 0);
        }

        try {
          var source = new ZXing.HTMLCanvasElementLuminanceSource(canvas);
          var bitmap = new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(source));
          var zreader = new ZXing.MultiFormatReader();
          zreader.setHints(hints());
          var result = zreader.decode(bitmap);
          return result ? result.getText() : null;
        } catch (err) {
          return null; // NotFoundException just means "nothing in this frame"
        }
    }

    startLive();
    return { close: close };
  }

  return { open: open, classify: classify };
})();

if (typeof module === 'object' && module.exports) module.exports = Scan;
