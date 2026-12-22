# Working in this repo

## Shell commands

The user approves shell commands by hand or through an allowlist that matches
exact command prefixes, so keep every command simple:

- One command per call. Don't chain with `&&`, `;` or `|`, don't wrap in
  subshells, and don't prefix with `cd`: the working directory is already the
  repo root.
- Create and edit files with the file editing tools, never with shell
  redirection, heredocs, `sed` or `echo`.
- Read and search with the file reading and search tools, not `cat`, `grep`,
  `ls` or `find`.
- Don't start or stop servers. The user runs `npm run dev` on
  http://localhost:8080; it recompiles and restarts on save, so test against
  it. If it isn't running, ask the user to start it.
- Standard commands, run exactly like this:
  - Type-check (src and scripts, writes nothing): `npx tsc -p tsconfig.eslint.json`
  - Lint: `npm run lint`
  - Format: `npx prettier --write <files>`
- Browser tests: keep one reusable puppeteer script outside the repo that takes
  arguments, rather than writing a new one each time.

## The map's dots: test both ways of drawing them

`src/public/dotLayer.ts` draws the rinks' dots in one of two ways:

- **Canvas:** what nearly everyone sees, on Google's vector map.
- **Fallback:** Google's own markers, for devices that only get Google's raster
  map, or if the canvas can't be added to the map.

Almost nobody sees the fallback, so nobody will notice if it breaks. There are
no automated tests. After changing `dotLayer.ts`, `rinkMarkers.ts`, or how
`map.ts` handles dots and popups, check all three of these in a browser:

1. The normal page.
2. The raster map: have the test script wrap `google.maps.Map` so that it gets
   `renderingType: "RASTER"`.
3. The canvas failing: have the test script wrap
   `google.maps.WebGLOverlayView` so that `onContextRestored` gets a `gl` whose
   `canvas` is an empty object.

In each one, check that:

- all the dots show;
- tapping a dot, its word, or just beside it opens the right popup;
- tapping far from any dot opens nothing;
- filtering removes dots and closes the popup.

For the canvas, also check that dots stay on their spots during fast pinches,
with the CPU slowed down too. They drifted when they were placed with
`map.getCenter()` and `map.getZoom()`, which are late while zooming. Use the
camera that `onDraw` gets.

The canvas goes next to Google's own canvas, which Google doesn't document. If
the dots are missing or misplaced after a Google Maps update, look there first.
`src/pages/home.ts` asks for the quarterly version to get fewer updates.
