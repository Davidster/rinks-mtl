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
the lint, `npm test` and `npm run test:browser`. The only exception is a push that only changes `.md` files, which nothing in the
code or tests reads: it needs none of them. The user chose this on 2027-01-01.

- `npm test` (7 s): `tests/unit`, and `tests/page`, which runs the real page in a
  simulated browser with a fake Google Maps. Also run it after every change.
- `npm run test:browser` (10 s): `tests/browser`, which checks in Chrome and WebKit
  that everything fits and can be seen. Google Maps is blocked, and the site's animations are off unless a
  test needs them.
- `npm run test:perf` (30 s): `tests/perf`, which checks on the real Google Maps
  that the dots work, that the map moves smoothly, and that the dots move with it.
  Run it after changing how the dots are drawn, without asking, but not otherwise. Each run
  loads 5 maps with the site's own Google key, from the same 10,000 free ones per month that visitors use.
  Run it when the computer isn't busy.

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
- `contact@patinou.ca` has no mailbox. Cloudflare's Email Routing, set up on 2027-01-01, forwards it to a Gmail address that the
  user made for Patinou. This repo is public, so never write that address here.
  - It is under Email Routing for patinou.ca in Cloudflare's dashboard: one rule for `contact`, and a destination address, which
    had to be confirmed from a link that Cloudflare emailed to it. Other addresses at patinou.ca aren't forwarded.
  - It needs the DNS records that it added: three MX (`route1` to `route3.mx.cloudflare.net`), and the TXT ones for SPF and DKIM.
    Don't delete them.
  - The test email arrived, but in Gmail's spam. The user chose not to add a filter, so look there too.
  - It only receives: an answer from that Gmail shows the Gmail address.
- `SITE_URL`, in Railway's variables, is the address in the sitemap and in the pages' links for search engines.
- The Google Maps key only works on the addresses in its settings in the Google Cloud console.
- GoatCounter's own address still has the old name.

## Where the rinks come from

**Before you touch a city's rinks, read its file in `cities/`:** where they come from, what the words mean, where the points
are from and how good they are, and what to do when a park is new. When you learn something new about a city, write it there.
This section has what they share.

- Every rink has one `city`, where it is, and one `source`, where we read about it: for now, Montreal, Pointe-Claire,
  Côte-Saint-Luc, Dorval, Candiac and Carignan.
  Several sources can be in the same city, and one source could have rinks in several cities, so never guess one from the
  other.
- To add a source:
  - Write its parser in `src/parsers`, and add it to `combineRinkStores` in `src/server.ts`, with the name that warnings
    call it, and to `SOURCES` in `src/pages/home.ts`, which the information window and the page about our bot list.
  - Write its file in `cities/`, with the same headings as the others. Say what surprised you and what the user decided,
    not what the code already says.
  - Look for the city's points everywhere, also in what its maps load: Dorval's were missed at first.
- `src/services/allRinks.ts` puts the sources' rinks together. Each source has its own `rinkStore`, so one that is slow
  or down keeps its old rinks and doesn't change anything for the others. A new version of the site waits up to 2 minutes
  for the small ones, but never goes live without Montreal's.
- `src/services/rinkStore.ts` keeps a copy of the city's rinks in memory and
  refreshes it in the background: every 10 minutes while someone has the site
  open, every hour otherwise. If that fails, it keeps the old copy and tries again
  after 1, 2, 4... up to 30 minutes. Requests never wait for the city's site,
  except the first ones after the server starts.
- The parsers fail if a page isn't like it was, so that we keep the old rinks rather than show wrong ones. A status that they
  don't know counts as closed, and is logged with `[CHECK]`.
- If a city's site is only in French, our English pages only translate its simple words, like "Bonne" for the ice. Anything
  longer, like the rinks' types, or that could be translated wrong, stays in French. The user chose this on 2026-12-30.
- A new park is where the city says, right away, and is logged with `[CHECK]` until it is checked. The user chose this on
  2026-12-29, over leaving it off the map until then. If the city has no point for it, it is only in the list.
- The small cities' parsers have `PLACES`, with what the city's page doesn't say about its parks, written by hand and checked.
- "City page" opens the city's page about the park if that says something useful about its rinks, and otherwise the page with
  the statuses. The end of the park's address on our site is its `pageName` if its link can't be used for that.
- An update with a day but no time counts as from midnight, when that day starts, so that it never looks more recent than it
  is, and `rinkText.ts` shows no time for midnight. The user chose this on 2026-12-29.
- If a city never says when it updated a rink, the park's details say "Status update time unknown", and the cards in the lists
  say nothing. The user chose this on 2026-12-30.
- Rinks in one park share a dot and a page, unless we know that they are over 100 m apart, like Trudeau Park's two in
  Côte-Saint-Luc. The user chose this for every city on 2026-12-29, so that big parks keep where their rinks are.
  `mergeClosePlaces` in `parkPositions.ts` does it, only for Montreal so far: use it for sources that give every rink its own
  position, like Longueuil's.
- **`[CHECK]` in the logs** is what someone has to look at, like a new status. Railway shows every warning as an error, over
  600 a day, so search for the tag, not the level. Use `logToCheck` for these. At the start of every session, search
  the last day of the live site's logs for it, and tell the user what is there.
- Every request to a city's site goes through `src/parsers/cityPage.ts`, which says that it comes from patinou.ca, and
  follows the site's `robots.txt`. It reads that file once a day. If it can't, the refresh fails like when the site is down,
  and is tried again later: the user chose this on 2027-01-01, over using an older copy. Pages that it forbids, and a
  `Crawl-delay`, which we don't follow yet, are logged with `[CHECK]`.
- The user agent links to https://patinou.ca/bot (`src/pages/botPage.ts`), which tells the cities, and Cloudflare, what the bot
  does and how to reach the user. Keep it true when we change how we read the cities' sites. Nothing else on the site links to it,
  and its links aren't counted, only its visits.
- `src/parsers/botSignature.ts` signs our requests, so that Cloudflare can tell that they come from us (Web Bot Auth), and
  publishes the public key at `/.well-known/http-message-signatures-directory`. Two of Railway's variables control it:
  - `BOT_PRIVATE_KEY` is a password of 64 random letters and digits, which the private key is made from. **Never read, print or ask
    for it**: the user generates it and puts it there, sealed. Without it, there is no public key either. The user may also have it
    in their `.env`, to read the cities that need it while developing, so don't open that file.
  - `SIGN_REQUESTS` is `true` to sign the requests. Cloudflare says to do that only once it has approved the bot.
  - To check signatures, Cloudflare's https://crawltest.com/cdn-cgi/web-bot-auth answers 200 if it knows our key, and 401 if only
    their format is right.
- **Check new parks' positions.** At the start of every session, compare the `hyperlink`s of Montreal's rinks on
  https://patinou.ca/api/rinks with `park_positions.json`, where `checked` is the date that
  a position was checked. For the other cities, compare the rinks' `pageName`s with those in their parser's `PLACES` instead:
  the others are in that file by the link to the city's page about them, or have no `lat` if we don't know where they are. For every park that
  isn't there or has no date:
  - Make sure that the dot is inside the right park, with a source other than the city: the park or a
    rink on OpenStreetMap, or the address. Anywhere inside the park is good enough: it doesn't have to
    be on the ice.
  - If it is good, do what the city's file in `cities/` says: add `checked` with today's date to both languages' pages in
    `park_positions.json` for Montreal, or add the park to `PLACES` for the others.
  - If it isn't, or you can't tell, don't mark it: tell the user.
- An open rink that wasn't updated for 3 days stays green and under "Open now", since we never contradict the city, but
  its date stands out (`getOldOpenRink` in `src/public/rinkText.ts`). The user chose the 3 days on 2026-12-28, as a
  judgment call. Closed rinks don't get this: 141 of Montreal's 222 had not been updated in over a month, which means
  nothing.
  - Open rinks with no date, like Dorval's and Carignan's, don't get the warning sign either: they would have it all winter, and people
    would learn to ignore it. The user chose this on 2026-12-30.
- The "Recently updated" filter counts in whole days, except "Last 4 h", since some cities only say the day of an update. The
  user chose this on 2026-12-29. Rinks with no update time are left out: all of Dorval's and Carignan's, and in "Last 4 h", also those with only a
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
- **Google runs old copies of our scripts and rinks**, for up to 30 days. In January 2027, it left out Parc Valois's page,
  because scripts from before the addresses had cities went to the list instead.
  - So `src/publicFiles.ts` puts a version in the scripts' addresses, which changes when any script does, and
    `/api/rinks` gets it too. Link to scripts with `getPublicUrl`, never with a fixed address.
  - A park's page also stays open if the downloaded rinks don't have the park yet (`serverKey` in `src/public/map.ts`).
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
`dotLayer.ts`, `rinkMarkers.ts`, or how `map.ts` handles dots and parks' details, also run
`npm run test:perf`.

The dots drifted during fast pinches when they were placed with
`map.getCenter()` and `map.getZoom()`, which are late while zooming. Use the
camera that `onDraw` gets.

The canvas goes next to Google's own canvas, which Google doesn't document. If
the dots are missing or misplaced after a Google Maps update, look there first.
`src/pages/home.ts` asks for the quarterly version to get fewer updates.
