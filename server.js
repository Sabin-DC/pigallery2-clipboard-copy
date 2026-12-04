// PiGallery2 extension: "Copy original image to clipboard".
//
// Adds a copy button to the photo viewer (lightbox) that puts the full resolution original
// of the current photo on the clipboard as a PNG, ready to paste into a painting app.
// Shortcut in the viewer: Ctrl+C (Cmd+C on a Mac) when no text is selected.
//
// Why it looks like this: PiGallery2 extensions run on the server and can't ship browser code yet
// (their buttons call the server, but the clipboard only exists in the browser). So this extension adds
// a small script to the page the app sends (index.html), through the app's Express app (`extension._app`).
// The script itself only uses the same photo URL as the app's own "Download" menu item.
//
// Plain JavaScript, no build step and no package.json: drop the folder into the extensions folder.

const fs = require('fs');
const path = require('path');

const MARKER = 'data-pg2-clipboard-copy';
// the Express layer that init added; cleanUp runs on this same module, so it can take it out again
let addedLayer = null;

module.exports.init = async (extension) => {
  const clientJs = fs.readFileSync(path.join(__dirname, 'client.js'), 'utf8');
  // '</' can't end the <script> tag early this way
  const tag = `<script ${MARKER}>\n${clientJs.replace(/<\//g, '<\\/')}\n</script>`;

  const injectScript = (req, res, next) => {
    if (req.method !== 'GET') {
      return next();
    }
    const send = res.send;
    res.send = function (body) {
      // only the app page (index.html) carries ServerInject; leave every other response alone
      if (typeof body === 'string' && body.includes('ServerInject') && !body.includes(MARKER) && body.includes('</head>')) {
        body = body.replace('</head>', tag + '\n</head>');
      }
      return send.call(this, body);
    };
    next();
  };

  const app = extension._app.expressApp;
  const router = app.router || app._router; // Express 5 || Express 4
  app.use(injectScript);
  const stack = router.stack;
  const layer = stack.pop();
  if (!layer || layer.handle !== injectScript) {
    throw new Error('Could not add the page script: unexpected Express setup');
  }
  // first in line, so it also wraps the routes that the app added before this extension
  stack.unshift(layer);
  addedLayer = layer;
  extension.Logger.info('Copy-to-clipboard button added to the photo viewer (reload the gallery page to see it)');
};

module.exports.cleanUp = async (extension) => {
  const layer = addedLayer;
  if (!layer) {
    return;
  }
  const app = extension._app.expressApp;
  const router = app.router || app._router;
  const i = router.stack.indexOf(layer);
  if (i !== -1) {
    router.stack.splice(i, 1);
  }
  addedLayer = null;
};
