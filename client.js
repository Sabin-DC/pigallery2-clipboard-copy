// Browser part of the "Copy original image to clipboard" extension. server.js puts it into the app page.
// It adds a copy button to the top bar of the photo viewer, and Ctrl+C / Cmd+C in the viewer.
(function () {
  'use strict';
  if (window.__pg2ClipboardCopy) {
    return;
  }
  window.__pg2ClipboardCopy = true;

  // Users who may not download photos don't get the button either (same rule as the app's Download item)
  var inject = window.ServerInject || {};
  if (inject.user && inject.user.preventDownload) {
    return;
  }

  var BUTTON_ID = 'pg2-clipboard-copy-button';
  var ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="0.9em" height="0.9em" aria-hidden="true"' +
    ' style="vertical-align:middle">' +
    '<rect x="128" y="128" width="336" height="336" rx="57" ry="57" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="32"/>' +
    '<path d="M383.5 128l.5-24a56.16 56.16 0 00-56-56H112a64.19 64.19 0 00-64 64v216a56.16 56.16 0 0056 56h24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="32"/>' +
    '</svg>';
  var busy = false;

  // ---- finding the photo ----

  /** The <img> elements of the viewer that show the current photo (full size or its thumbnail). */
  function viewerImages() {
    return Array.prototype.slice.call(document.querySelectorAll('app-gallery-lightbox-media img'))
      .filter(function (img) {
        return img.src && img.src.indexOf('/gallery/content/') !== -1;
      });
  }

  /**
   * URL of the original file of the photo in the viewer, or null if it shows no photo (e.g. a video).
   * The viewer loads `<api>/gallery/content/<photo path>/<size>` (or `/icon`); the original is the same URL
   * without the last part, which is what the app's own Download menu item uses.
   */
  function originalUrl() {
    var imgs = viewerImages();
    if (!imgs.length) {
      return null;
    }
    var url = new URL(imgs[imgs.length - 1].src, location.href);
    url.pathname = url.pathname.replace(/\/(icon|bestFit|\d+)\/?$/, '');
    return url.href;
  }

  /** The largest photo the viewer has loaded: the fallback if the browser can't read the original. */
  function shownImage() {
    var best = null;
    viewerImages().forEach(function (img) {
      if (img.complete && img.naturalWidth && (!best || img.naturalWidth > best.naturalWidth)) {
        best = img;
      }
    });
    return best;
  }

  // ---- making the PNG ----

  function decode(blob) {
    if (window.createImageBitmap) {
      // applies the EXIF rotation, so the copy stands the same way as in the gallery
      return createImageBitmap(blob, {imageOrientation: 'from-image'}).catch(function () {
        return decodeWithImg(blob);
      });
    }
    return decodeWithImg(blob);
  }

  function decodeWithImg(blob) {
    return new Promise(function (resolve, reject) {
      var objectUrl = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () {
        resolve(img);
        setTimeout(function () {
          URL.revokeObjectURL(objectUrl);
        }, 0);
      };
      img.onerror = function () {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('decode'));
      };
      img.src = objectUrl;
    });
  }

  function toPng(source) {
    var w = source.naturalWidth || source.width;
    var h = source.naturalHeight || source.height;
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d').drawImage(source, 0, 0, w, h);
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (png) {
        // a canvas larger than the browser allows gives no blob
        png ? resolve(png) : reject(new Error('too-large'));
      }, 'image/png');
    }).then(function (png) {
      return {png: png, width: w, height: h};
    });
  }

  /** Resolves to {png, width, height, fallback}. */
  function originalAsPng(url) {
    return fetch(url, {credentials: 'same-origin'}).then(function (res) {
      if (!res.ok) {
        throw new Error('http-' + res.status);
      }
      return res.blob();
    }).then(function (blob) {
      return decode(blob).then(toPng).catch(function (err) {
        // e.g. HEIC/JXL/RAW originals that this browser can't read: take the version the viewer shows
        var img = shownImage();
        if (!img) {
          throw err;
        }
        return toPng(img).then(function (r) {
          r.fallback = true;
          return r;
        });
      });
    });
  }

  // ---- copying ----

  function copy() {
    var url = originalUrl();
    if (!url || busy) {
      return;
    }
    if (!window.isSecureContext || !navigator.clipboard || !navigator.clipboard.write || !window.ClipboardItem) {
      toast('Copying images needs HTTPS (or localhost) and a browser that supports copying images.', true);
      return;
    }
    busy = true;
    setButtonBusy(true);
    toast('Copying the original...');

    var result = originalAsPng(url);
    var png = result.then(function (r) {
      return r.png;
    });
    var write;
    try {
      // the PNG as a promise: the browser keeps the click's permission while the file loads (needed by Safari)
      write = navigator.clipboard.write([new ClipboardItem({'image/png': png})]);
    } catch (e) {
      // older browsers want the blob itself
      write = png.then(function (blob) {
        return navigator.clipboard.write([new ClipboardItem({'image/png': blob})]);
      });
    }
    Promise.all([write, result]).then(function (all) {
      var r = all[1];
      toast(r.fallback
        ? 'This browser can\'t read the original\'s format, so the viewer\'s version (' + r.width + ' × ' + r.height + ') was copied.'
        : 'Copied the original (' + r.width + ' × ' + r.height + ') to the clipboard.', !!r.fallback);
    }).catch(function (err) {
      console.error('[clipboard-copy]', err);
      var msg = String(err && err.message || err);
      if (/^http-/.test(msg)) {
        toast('Could not load the original (' + msg.replace('http-', 'HTTP ') + ').', true);
      } else if (msg === 'too-large') {
        toast('The photo is too large for this browser to convert to PNG.', true);
      } else if (err && err.name === 'NotAllowedError') {
        toast('The browser blocked the clipboard. Click into the page and try again.', true);
      } else {
        toast('Copying failed: ' + msg, true);
      }
    }).then(function () {
      busy = false;
      setButtonBusy(false);
    });
  }

  // ---- UI ----

  var toastEl = null;
  var toastTimer = null;

  function toast(text, warn) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.setAttribute('role', 'status');
      toastEl.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:100000;' +
        'padding:8px 16px;border-radius:8px;color:#fff;font:14px/1.4 system-ui,sans-serif;max-width:90vw;' +
        'box-shadow:0 2px 8px rgba(0,0,0,.4);pointer-events:none;transition:opacity .2s';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = text;
    toastEl.style.background = warn ? '#8a5a00' : 'rgba(30,30,30,.92)';
    toastEl.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.style.opacity = '0';
    }, warn ? 6000 : 2500);
  }

  function setButtonBusy(on) {
    var b = document.getElementById(BUTTON_ID);
    if (b) {
      b.style.opacity = on ? '0.5' : '';
      b.style.cursor = on ? 'progress' : '';
    }
  }

  function makeButton() {
    var b = document.createElement('div');
    b.id = BUTTON_ID;
    b.setAttribute('role', 'button');
    b.setAttribute('tabindex', '-1');
    b.className = 'highlight control-button';
    b.title = 'Copy original to clipboard, key: Ctrl+C';
    b.setAttribute('aria-label', 'Copy original to clipboard');
    b.innerHTML = ICON;
    b.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      copy();
    });
    return b;
  }

  /** Keeps the button in the viewer's top bar, shown only while it shows a photo. */
  function sync() {
    var bar = document.querySelector('app-lightbox-controls .controls-top .controls-background');
    if (!bar) {
      return;
    }
    var b = document.getElementById(BUTTON_ID);
    if (!b || b.parentNode !== bar) {
      b = b || makeButton();
      // before the menu (☰), after info and full screen
      var menu = bar.querySelector('.btn-group');
      bar.insertBefore(b, menu || null);
      // The viewer's styles only apply to elements with its Angular style attribute (_ngcontent-...):
      // take it from a button next to ours, so ours looks the same
      var sibling = bar.querySelector('.control-button:not(#' + BUTTON_ID + ')');
      if (sibling) {
        Array.prototype.forEach.call(sibling.attributes, function (a) {
          if (a.name.indexOf('_ngcontent') === 0) {
            b.setAttribute(a.name, a.value);
          }
        });
      }
    }
    var show = !!originalUrl();
    if ((b.style.display === 'none') === show) {
      b.style.display = show ? '' : 'none';
    }
  }

  // Ctrl+C / Cmd+C in the viewer, when no text is selected. Captured before the viewer's own keys,
  // which would also take the "c" as "always show captions".
  window.addEventListener('keydown', function (e) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || (e.key !== 'c' && e.key !== 'C')) {
      return;
    }
    var t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) {
      return;
    }
    var sel = window.getSelection && window.getSelection();
    if (sel && String(sel).length) {
      return;
    }
    if (!document.querySelector('app-gallery-lightbox') || !originalUrl()) {
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    copy();
  }, true);

  function start() {
    var scheduled = false;
    new MutationObserver(function () {
      if (!scheduled) {
        scheduled = true;
        requestAnimationFrame(function () {
          scheduled = false;
          sync();
        });
      }
    }).observe(document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['src']});
    sync();
  }

  if (document.body) {
    start();
  } else {
    document.addEventListener('DOMContentLoaded', start);
  }
})();
