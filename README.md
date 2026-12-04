# Copy original image to clipboard (PiGallery2 extension)

Adds a copy button to the top bar of the photo viewer (next to info and full screen). It puts the
full-resolution original of the photo on the clipboard as a PNG, ready to paste into a painting app.
Shortcut in the viewer: **Ctrl+C** (Cmd+C on a Mac) when no text is selected.

Tested in Chrome on the Docker images `bpatrik/pigallery2:3.5.2` (Express 4), `:latest` (3.8.1-edge) and `:edge` (3.9.2-edge).

## Install from the admin page

PiGallery2 lists extensions from a Markdown table (by default the official list). This repository has its own,
[REPOSITORY.md](REPOSITORY.md):

1. In PiGallery2, open Settings, switch on the advanced settings, and go to **Extensions**.
2. Set **Repository url** to
   `https://raw.githubusercontent.com/Sabin-DC/pigallery2-clipboard-copy/main/REPOSITORY.md`
   and save.
3. Install **Clipboard Copy** from the list, and make sure it's switched on.
4. Reload the gallery page, open a photo, and click the copy icon.

If the install fails with "[object Object]", run `docker logs <container>` for the real error. On a server
that never had an extension, it's `ENOENT ... extensions/clipboard-copy.zip`: PiGallery2 doesn't create the
extensions folder itself. Create `extensions` in the folder mounted to `/app/data/config` and install again.

This repository has to be public, since PiGallery2 downloads it without signing in.
Changing the repository url hides the official list; set it back to
`https://raw.githubusercontent.com/bpatrik/pigallery2/master/extension/REPOSITORY.md` to see it again.

## Install by hand (Docker)

1. Find the host folder mounted to `/app/data/config` in your compose file, e.g.
   `- "./pigallery2/config:/app/data/config"`.
2. Put `server.js` and `client.js` in `./pigallery2/config/extensions/clipboard-copy/`.
3. Restart the container (`docker compose restart pigallery2`). The log should say
   `Copy-to-clipboard button added to the photo viewer`.
4. Reload the gallery page, open a photo, and click the copy icon.

## Notes

- Needs HTTPS (or `localhost`): browsers only allow writing images to the clipboard in a secure context.
- Users with "prevent download" don't get the button.
- Originals the browser can't decode (e.g. HEIC/JXL/RAW in Chrome) fall back to the version the viewer shows,
  and a message says so.
- PiGallery2 extensions can't ship browser code yet, so `server.js` adds `client.js` to the app page through
  the app's Express app (`extension._app`, marked "DANGEROUS" in the docs because it relies on internals).
  A future PiGallery2 version could break it; removing the folder and restarting undoes everything.
