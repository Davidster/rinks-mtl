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
  - Tests: `npm test`, `npm run test:browser` and `npm run test:perf`

## Tests

Pushing to master deploys to the live site, and nothing else runs the tests. So
**before every push, run these, and only push if they all pass:** the type-check,
the lint, `npm test` and `npm run test:browser`.

- `npm test` (7 s): `tests/unit`, and `tests/page`, which runs the real page in a
  simulated browser with a fake Google Maps. Also run it after every change.
- `npm run test:browser` (10 s): `tests/browser`, which checks in Chrome and WebKit
  that everything fits and can be seen. Google Maps is blocked, and the site's animations are off unless a
  test needs them.
- `npm run test:perf` (30 s): `tests/perf`, which checks on the real Google Maps
  that the dots work, that the map moves smoothly, and that the dots move with it.
  **Ask the user before running it, and only do so after changing how the dots are
  drawn.** Each run loads 5 maps with the site's own Google key, from the same
  10,000 free ones per month that visitors use. Run it when the computer isn't busy.

About them:

- Always run these exact commands, without arguments, so that the user doesn't
  have to approve anything. They print little when everything passes.
- The last two use the dev server on port 8080.
- No other test may contact Google, since the tests shouldn't cost money. None may contact GoatCounter,
  which would count them as visits: the browser tests fail if one does.
- If they get slow, find what they waste time on. Running more of them at once is the last resort.
- `npm test` has to stay this fast. Add tests there unless they need a real
  browser: how something looks, touch gestures, or what Google does.
- Tests use `tests/data`, which the city's pages were saved to on the date in
  `savedOn.ts`. They never request anything from the city or Google.
- When you fix a bug, first add a test that fails because of it.

## The pictures for shared links

`src/public/share-fr.jpg` and `share-en.jpg` show when someone shares a link to the site, and the README
has the English one. `npm run share-pictures` makes both again, and the icon for phones' home screens,
`src/public/apple-touch-icon.png`. They are drawn by
`scripts/sharePictures.ts`, with the site's logo and its picture of an open rink, and don't use Google Maps.

- Run it after changing `src/pages/logo.ts` or how `src/public/parkPicture.ts` draws an open rink.
- Look at the pictures before committing them.

## The name and the logo

The site is called Patinou, like "patine où". The logo is quiet on purpose: dark letters, with a puck
as the i's dot, and a big orange accent on the u so that people see "où".

- `BRANDING.md` has the colors, the font and where every picture is. Keep it up to date.
- `src/pages/logo.ts` draws it. The tab's icon, `src/public/favicon.svg`, is the same puck, with an
  outline so that it shows on light and dark tabs. Its orange is darker than the logo's, which was too bright
  in a tab. When you change one puck, change the other.
- Look at the tab's icon at its real size, 16 pixels: what looks good bigger can be a blur there.
- On phones, the search takes the logo's place in the bar while there is one, or while someone types. The
  link to the other language and the information button always stay.
- The sign on closed rinks doesn't get a tuque.

## The site's address

The site is at https://patinou.ca. It was at www.patinoiresmtl.ca until the end of December 2026.

- Cloudflare has both addresses' DNS, and its redirect rules send `www.patinou.ca`, `patinoiresmtl.ca` and
  `www.patinoiresmtl.ca` to the same page on patinou.ca. No test can check them, so try some old links after
  changing them. Keep the old address and its rules for as long as possible: old links and Google use them.
- `SITE_URL`, in Railway's variables, is the address in the sitemap and in the pages' links for search engines.
- The Google Maps key only works on the addresses in its settings in the Google Cloud console.
- GoatCounter's own address still has the old name.

## Where the rinks come from

- Every rink has one `city`, where it is, and one `source`, where we read about it: for now, Montreal, Pointe-Claire,
  Côte-Saint-Luc and Dorval.
  Several sources can be in the same city, and one source could have rinks in several cities, so never guess one from the
  other.
- To add a source, write its parser in `src/parsers`, and add it to `combineRinkStores` in `src/server.ts`, with the name
  that warnings call it, and to `SOURCES` in `src/pages/home.ts`, which the information window lists.
- `src/services/allRinks.ts` puts the sources' rinks together. Each source has its own `rinkStore`, so one that is slow
  or down keeps its old rinks and doesn't change anything for the others. A new version of the site waits up to 2 minutes
  for the small ones, but never goes live without Montreal's.
- `src/services/rinkStore.ts` keeps a copy of the city's rinks in memory and
  refreshes it in the background: every 10 minutes while someone has the site
  open, every hour otherwise. If that fails, it keeps the old copy and tries again
  after 1, 2, 4... up to 30 minutes. Requests never wait for the city's site,
  except the first ones after the server starts.
- `src/parsers/pointeClaireRinks.ts` reads the one table that has all of Pointe-Claire's rinks, on the city's page about
  its outdoor rinks. It fails if the columns change or the date is missing, so that we keep the old rinks rather than
  show wrong ones.
  - The table doesn't say where the parks are, so `PLACES` has their positions, written by hand and checked on
    2026-12-29. A new park is where the city's page about it says, right away, like Montreal's. The user chose this on
    2026-12-29, over leaving it off the map until it is checked. That can be a bit off: the city's points were outside the
    park for 4 of the 10 parks. A new place whose link has no coordinates is only in the list, not on the map.
  - The logs say "[CHECK] Pointe-Claire has a new place" until it is checked, and "a new status" for words other than
    "Open" and "Closed", which count as closed.
  - The city's page about each park hardly says more than "Hockey, Skating", so "City page" opens the page with the table. The end of
    the park's address on our site is its `pageName` instead.
- `src/parsers/coteSaintLucRinks.ts` reads Côte-Saint-Luc's table, which has both languages in every cell. "Good" means open,
  and also shows as the condition of the ice. It fails or logs a `[CHECK]` in the same cases as Pointe-Claire's.
  - The city's site sometimes answers with an old copy of a page: on 2026-12-29, the English one was 4 days behind the
    French one. So it reads both, and uses the one with the latest date.
  - "City page" opens the city's page about the park. Those of the 4 smaller parks describe the rink and link to the table,
    and the Annex's has its hours. Centennial Lake has no page of its own, so it opens Trudeau Park's.
  - The table only says the day. Those updates count as from midnight, when that day starts, so that they never look more
    recent than they are, and `rinkText.ts` shows no time for midnight. The user chose this on 2026-12-29.
  - `PLACES` has the names, addresses, types and positions, written by hand and checked on 2026-12-29. The types are the
    headings of the lists under the table, word for word. A new park keeps the table's words, and is where the city's
    page about it says if those lists link to it.
  - Write "Côte-Saint-Luc" with both hyphens, its official name, although the city writes "Côte Saint-Luc".
- `src/parsers/dorvalRinks.ts` reads the cards on Dorval's page about winter facilities, without its snow hills and trails.
  It fails or logs a `[CHECK]` in the same cases as the others, and also when its two pages don't agree about a rink.
  - The city never says when it updated a rink. The park's details then say "Status update time unknown", and the cards
    in the lists say nothing. The user chose this on 2026-12-30.
  - Each language comes from its own page. The English one can have French words, like "Fermée".
  - "City page" opens the page at the rink's card (`#...`), which has its hours. There are no pages about each rink.
  - `PLACES` has the names, addresses, types and positions, written by hand and checked on 2026-12-30. The names and types
    are the two parts of the city's titles, like "Courtland Park" and "Outdoor Ice Rink". The positions are
    from the city's map, except the covered rink's, which that map has on the street. The user chose the spot where the
    road reaches it, so that directions lead there.
  - The city's interactive map loads every place and its position from https://www.ville.dorval.qc.ca/api/v1/pois. A rink's
    `slug` there is the end of its link on our site's "City page", in French. The code only reads it for a new rink, which
    is then where the city says right away, with the city's title, like in the other cities. Check it like any new park,
    then add it to `PLACES`. A rink that isn't in that file is only in the list.
- Rinks in one park share a dot and a page, unless we know that they are over 100 m apart, like Trudeau Park's two in
  Côte-Saint-Luc, which are 134 m apart. The user chose this for every city on 2026-12-29, so that big parks keep where their
  rinks are. `mergeClosePlaces` in `parkPositions.ts` does it, only for Montreal so far: use it for sources that give
  every rink its own position, like Longueuil's.
- **`[CHECK]` in the logs** is what someone has to look at, like a new status. Railway shows every warning as an error, over
  600 a day, so search for the tag, not the level. Use `logToCheck` for these. At the start of every session, search
  the last day of the live site's logs for it, and tell the user what is there.
- Every request to a city's site goes through `src/parsers/cityPage.ts`, which says that it comes from patinou.ca.
- `src/services/parkPositions.ts` finds where the rinks are, from the coordinates on the city's page
  about each park. They are saved in `park_positions.json`, so only new parks' pages are read. Don't
  look up the addresses instead: some are wrong, or differ between French and English. The city's
  coordinates can be far from the rinks, mostly in big parks: correct those in `CORRECTED_POSITIONS`.
- `src/services/iceConditions.ts` adds the condition of the ice, like "Déblayée et resurfacée", which is only on the
  city's page about each park. It reads a page again right away when the listing has a new date or status for one of
  its rinks, and finds the right rink by its type, date and status. All 226 matched on 2026-12-28, in both languages.
  - It reads 10 pages at a time. On 2026-12-28, 15 took 17 seconds instead of 21, more than that wasn't faster, and the
    city's site got slower with each step. Don't measure that again without a good reason: it takes over 1,000 requests.
  - Show the city's exact words, also when the English ones are odd, like "Out of order" for "Non praticable".
  - After every deploy, it reads all 298 pages, those of open rinks first, and visitors stay on the old version in
    the meantime (see `/health`). A refresh waits 3 seconds for new conditions at most: open pages get the rest later.
  - The city may change a condition without changing the date: we don't know. So it also reads the pages of parks with
    an open rink again every hour, and the others every day. The `[ICE]` logs say "changed without a new date" when
    that finds something. If they never do after a few busy weeks, it could be done less often.
  - The dev server keeps what it read in `ice_conditions.json`, which isn't in the repo.
  - The `[ICE]` logs say when a page didn't have what the listing says. If that is most of them, the city probably
    changed its pages.
- **Check new parks' positions.** At the start of every session, compare the `hyperlink`s of Montreal's rinks on
  https://patinou.ca/api/rinks with `park_positions.json`, where `checked` is the date that
  a position was checked. For the other cities, compare the rinks' `pageName`s with those in their parser's `PLACES` instead:
  the others are in that file by the link to the city's page about them, or have no `lat` if we don't know where they are. For every park that
  isn't there or has no date:
  - Make sure that the dot is inside the right park, with a source other than the city: the park or a
    rink on OpenStreetMap, or the address. Anywhere inside the park is good enough: it doesn't have to
    be on the ice.
  - If it is good, add `checked` with today's date to both languages' pages in `park_positions.json`.
    The dev server adds the positions of new parks to that file.
  - If it isn't, or you can't tell, don't mark it: tell the user.
  - All 149 parks were checked on 2026-12-24. For about 25 big ones, no source showed exactly where in
    the park the rink is.
- An open rink that wasn't updated for 3 days stays green and under "Open now", since we never contradict the city, but
  its date stands out (`getOldOpenRink` in `src/public/rinkText.ts`). The user chose the 3 days on 2026-12-28, as a
  judgment call. Closed rinks don't get this: 141 of Montreal's 222 had not been updated in over a month, which means
  nothing.
  - Open rinks with no date, like Dorval's, don't get the warning sign either: they would have it all winter, and people
    would learn to ignore it. The user chose this on 2026-12-30.
- The "Recently updated" filter counts in whole days, except "Last 4 h", since some cities only say the day of an update. The
  user chose this on 2026-12-29. Rinks with no update time are left out: all of Dorval's, and in "Last 4 h", also those with only a
  day that could be in those hours. While there are some that match the other filters, a switch above the results says
  "Include 6 rinks with no update time". It is off at first, and again once the filter is off. In links, `12h` and
  `24h` are old options that still have to work.
- `/api/updates` tells open pages about every refresh. `src/public/liveRinks.ts`
  listens to it, and only downloads `/api/rinks` again if the rinks changed.
- `src/public/freshness.ts` says how old the rinks are, and warns after 2 hours. It
  only blames the city's site if the server says that this is the reason. If only some sources are old, it names them, and
  only while one of their rinks is on the part of the map that shows. A source that has no rinks at all, because its site
  was down when the server started, gets no warning.
- `/health` returns 200 once there are rinks and the parks' pages were read for the conditions of the ice, which
  takes about 20 seconds. It waits 2 minutes for those at most, so that a slow city site can't block a deploy. Railway's health check uses it: a new
  version only goes live once it returns 200 (tested on 2026-12-22). It is turned on
  in Railway's settings, not in `railway.json`, which Railway stops reading on
  2027-01-01.
- `/version` returns the commit that is running, to check that a push is live. It is
  null while developing.
- The `[LIVE]` logs say when pages connect to `/api/updates` and leave, and how many
  are open. "Opened" is a page's first connection, and "Connected" is when it comes back, like after
  being in the background. Railway keeps logs for 7 days.

## The parks' pages

- Every park has an address in each language, like `/fr/patinoires/montreal/parc-jarry` and
  `/en/rinks/montreal/parc-jarry` (`src/public/parkLinks.ts`). It opens the normal page with the park's details
  open. The name in it is the end of the city's address, so it changes if the city changes that. Parks in two cities can
  have the same name.
- The addresses had no city while Montreal was the only one, like `/en/rinks/parc-jarry`. Those always mean Montreal,
  and redirect permanently. Keep that for good: old links and Google use them.
- The names can differ between French and English, so the languages are matched by position. Four parks
  have two of the city's names: the shorter one is the park's, and the longer one redirects to it.
- The server puts the park's title and details in the HTML (`src/pages/parkPage.ts`), with the same code
  as the page's scripts (`rinkText.ts`), which then keep them up to date.
- A park that doesn't exist returns 404, but still shows the map. While the server has no rinks yet, it
  returns 503, so that search engines don't forget the parks.
- The back button goes from a park to the list. Going from one park to another replaces the address
  rather than add a step (`src/public/parkHistory.ts`). The filters stay as they are.
- These pages never ask for the visitor's location, and don't move the map away from the park.

## Counting visits

GoatCounter counts the pages that people open and what they press, at https://patinoiresmtl.goatcounter.com.
`src/public/visits.ts` does it, with GoatCounter's own script, `src/public/count.js`. That is an exact copy:
don't edit it.

- To read the statistics yourself, follow `GOATCOUNTER.md`. `VISITORS.md` has what we learned from them: add to it when
  you look at them again.
- **When you add something that visitors can press or fill in, decide whether to count it. If it isn't
  obvious, ask the user**, and also ask what to call it. A test fails for every button, link and field that
  is neither counted nor in `NOT_COUNTED` in `tests/page/visits.test.ts`. Don't add to that list just to
  make the test pass.
  - To count it, give it a `data-count` attribute with its name in GoatCounter. Use the same name in both
    languages and on phones and computers.
  - Don't rename those that exist: GoatCounter would start again from 0.
  - The test only sees the list and an open park. Check anything that shows at other times yourself.
- **When you add a kind of page, or something that opens like one, count it with `countPage`.** Pages are named
  by their address, without its query.
- **Never send what people search for or where they are**, nor any address with its query, which can have the
  search. `visits.ts` only lets through the fields that we chose.
- Only the live site counts: the server leaves the script out unless Railway set the commit.
- Visits go straight to GoatCounter. Don't send them through our server to get past ad blockers.
- The site must work the same without GoatCounter.
- The information window says what is counted and recorded, and has a switch that turns it off. That
  is counted once, as `analytics-off`, and nothing after it. Keep that text
  true: check it (`counting` in `src/pages/translations.ts`) whenever you change what is sent, or if the user
  changes what GoatCounter collects in its settings.

## Rink types: leave them as the city writes them

Decided with the user; don't suggest it again unless they bring it up. The city's labels, like
"Patinoire avec bandes", are free text, and there is no clean way to sort them: in December 2026, there
were 23 in French and 26 in English for 226 rinks, with different spellings and some French ones on the
English pages.

- Don't group, translate, correct or rename them, for example into "Hockey" and "Free skating".
- Show the city's exact label for each rink in its park's details. That is enough: the cards in the
  lists are one per park, and don't show types.
- There is no filter for them. There was one until the first cities besides Montreal, but it listed 29 labels, and cities that
  spell the same type differently were apart. 1 of the first 76 visits used it. Search finds the labels instead, only in
  the page's language: "hockey" finds few rinks in French, where Montreal writes "avec bandes". The user decided both on
  2026-12-29. In old links, `types` does nothing.

## The map's dots: test both ways of drawing them

`src/public/dotLayer.ts` draws the rinks' dots in one of two ways:

- **Canvas:** what nearly everyone sees, on Google's vector map.
- **Fallback:** Google's own markers, for devices that only get Google's raster
  map, or if the canvas can't be added to the map.

Almost nobody sees the fallback, so nobody will notice if it breaks. The tests
check it in both of those cases (`raster` and `no-canvas`), so after changing
`dotLayer.ts`, `rinkMarkers.ts`, or how `map.ts` handles dots and parks' details, also ask
to run `npm run test:perf`.

The dots drifted during fast pinches when they were placed with
`map.getCenter()` and `map.getZoom()`, which are late while zooming. Use the
camera that `onDraw` gets.

The canvas goes next to Google's own canvas, which Google doesn't document. If
the dots are missing or misplaced after a Google Maps update, look there first.
`src/pages/home.ts` asks for the quarterly version to get fewer updates.
