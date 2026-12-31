# To do

In order, except for "Later" and "To discuss".

## 1. Privacy-friendly analytics

Decided on 2026-12-25: [GoatCounter](https://www.goatcounter.com), hosted by them. It is free, uses no
cookies, and never stores IP addresses. If it isn't enough one day, look at Umami, hosted by us.

Done: pages and clicks are counted (see "Counting visits" in `AGENTS.md`).

- [ ] **Estimate how many visits ad blockers hide**, over one busy week in January 2027. Compare
      GoatCounter's visits with the `[LIVE]` logs, counted the same way: one per IP address and browser
      within 8 hours, without bots. Only count the lines that say "Opened", which are the first
      connection after a page loads. Leave out our own visits, which GoatCounter doesn't count but the
      logs do. Railway only keeps them for 7 days.
- [ ] **Take the IP addresses out of our own logs**, once that estimate is done: the `[LIVE]`, `[VISIT]`,
      `[API]` and error lines in `src/server.ts`. Railway's own list of requests keeps them for 7 days
      anyway, so the privacy notice still can't say that they are never recorded.
- [ ] **Our own reports**, from its [API](https://www.goatcounter.com/help/api): the most popular parks
      with both languages combined, how many visits use "Near me", which sites visitors come from, and
      whether visits jump when rinks open. It can't tell if someone came back another day.

## 2. Getting found on Google

Done: page titles, a page per park, the rinks in the pages' HTML, compression, Google Search Console, and a picture for
shared links. The sitemap was accepted on 2026-12-25, with 292 pages.

- [ ] **Check that Google finds the parks' pages**, a few weeks after they are live: the "Pages" report
      in Search Console, and searches that contain "parc". People search for rinks by park name, like
      "patinoire parc jarry". Before these pages, from January to early August 2026: 695 clicks, 38,100
      impressions, average position 11.8, and 74% of clicks from phones. 151 different searches
      contained "parc". "patinoire montreal" had 2,175 impressions, at position 9.5.
- [ ] **Check the move to patinou.ca** in Search Console, in January 2027: did Google replace the old address
      in its results, and did the clicks hold up?
- [ ] **Links from other sites**, once visits are counted:
  - On hold, the user decided on 2026-12-28: email Tourisme Montréal about its
    [page about where to skate](https://www.mtl.org/fr/experience/ou-patiner-a-montreal). Our link
    would fit in "Trouver plus de patinoires".
  - Post on Montreal subreddits and in hockey groups, in French and English, once more rinks are open.
    Only 2 of 226 were on 2026-12-25.
  - Maybe the city's
    [article about the best rinks](https://montreal.ca/articles/ou-patiner-les-meilleures-patinoires-montreal-3299).
- [ ] **Check Search Console again** in January 2027:
  - Did the data from August to December 2026 come back?
  - Why are some pages not indexed (the "Pages" report)?
  - Did the new titles, from December 2026, bring more clicks?

## 3. Rinks in more cities

Decided on 2026-12-28: show most of the outdoor rinks in Greater Montreal, always from each city's own site or data.
First the designs, then one small piece at a time. The user tests each one before it goes live.

Done: every rink has a city and a source, and each source loads by itself. An open rink's date stands out after 3 days
without an update, and the parks' addresses have their city (see `AGENTS.md`). None of this is online yet: it stays on the
`more-cities` branch until there is a new city or two.

- [ ] **First cities, in this order: Pointe-Claire (done), Côte-Saint-Luc (done), Dorval, Candiac.** Then this goes online.
      The user chose this on 2026-12-30.
  - [Dorval](https://www.ville.dorval.qc.ca/en/leisure-and-culture/sport-and-leisure-activities/winter-facilities-conditions)
    has 6 rinks with a status, but never says when it updated them. They all have opening hours.
- [ ] **Try some old links right after this goes online**, also on patinoiresmtl.ca, which redirect twice: no test can check
      Cloudflare's part. Then look at the visits from Google, since this comes soon after the move to patinou.ca.
- [ ] **Apply to be one of Cloudflare's [verified bots](https://developers.cloudflare.com/bots/concepts/bot/verified-bots/)**,
      first thing after these cities are online. Laval, Terrebonne, Longueuil, Brossard, Kirkland and Boucherville use
      Cloudflare, which stops our server, although their `robots.txt` allows it (checked on 2026-12-30). It needs:
  - a page on the site about our bot, with a contact address (see "Later")
  - signed requests, and following each site's `robots.txt` in our code
  - the user's application, from their Cloudflare account. Each city can still block us after that.
- [ ] **Show what each city lists.** Decided on 2026-12-28: parks that it no longer lists are hidden, also in spring. If its
      page can't be read, keep the rinks that we had.
- [ ] **Then the others, once they have an open rink.** Vaudreuil-Dorion had one, but only for its residents.
- [ ] **Before the first city that never says when it updated a rink**, like Vaudreuil-Dorion: the "Recently updated" filter
      has to leave those rinks out (for now, it would keep them), with a switch at the top of the results that includes them,
      like the one planned for unknown statuses. "Last 4 h" needs the same switch for cities that only say the day, like
      Côte-Saint-Luc: "Include 6 rinks with no update time". Decided on 2026-12-29. What it says when "Open now" is also on
      is still open.
- [ ] Later, maybe: place the rinks of the few biggest parks by hand, like Parc Jarry's "Nord" and "Sud". Montreal only gives
      one position per park, so they share a dot.
- [ ] **TOHU and Esplanade Tranquille**, with the schedules: they only say when they are open, not how the ice is.

- [ ] **Decide how to give parks an ID that never changes**, once the designs are done. Reviews will need it.
- [ ] **Give every rink an address, checked by hand**, one city at a time. Better no street than a wrong one. How exactly
      is left open until we build it. OpenStreetMap's closest street isn't reliable enough by itself.
- [ ] Later: a city's rinks could disappear for a few hours if its page is wrong or empty for a while. See if that happens
      often enough to do something about it.
- [ ] Low priority: the titles of parks' pages promise "Ice Conditions", also for rinks whose status we don't know.

## 4. Parks' names on the map

- [ ] **Write the park's name next to its dot, with "Open" or "Closed" under it**, and show these labels from further out.
      Once the cities of part 3 are online, the user decided on 2026-12-29: they zoomed in on Pointe-Claire until 5 of its
      parks filled the screen, and only saw gray dots, without Valois Park's name.
  - For now, `src/public/rinkMarkers.ts` only writes "Closed" from zoom 14, and both words only where there is a lot of
    room around them (`WORD_SPACING`). Only the open park's pin has a name.
  - Names are much longer than those words, so fewer will fit. Open rinks have to stay the easiest to see. Compare a few
    looks first, at a few zoom levels, in Pointe-Claire and where Montreal has the most rinks.
  - Google writes some parks' names too: see if both show.
  - This changes how the dots are drawn, so ask to run `npm run test:perf`.

## Later

- [ ] **Add a contact address** to the site, and to the user agent that the city sees (`src/parsers/cityPage.ts`), which
      only has the site's address for now. Both are public, so choose the address first: maybe one at patinou.ca
      that forwards, rather than a personal one.
- [ ] **Fix the main pages' date in the sitemap.** It is always today's. It should be the last time that
      the city updated any rink, like the parks' pages do for theirs.
- [ ] **Test a park that only exists in one language.** The code handles it, but no test covers it.
- [ ] **Try "Near me" on a real iPhone.** It hasn't been tried on one yet.
- [ ] **Tell the city about the wrong addresses** on its pages, which the site also shows: Parc Poirier
      in French (3215 boulevard LaSalle instead of 900 rue Trudeau), and Complexe sportif Saint-Léonard
      in English (5300 boulevard Lacordaire instead of 5300 boulevard Robert).
- [ ] **Check Parc Jeanne-Mance's rinks again before next winter.** They were moved behind the tennis
      courts during construction, so they may go back. Their position is in `parkPositions.ts`.
- [ ] **Fix dots when someone notices that they're off**, in `CORRECTED_POSITIONS` in
      `parkPositions.ts`. Anywhere inside the park is fine, so there's no need to go looking for them.
- [ ] **Real travel distances** for the park whose details are open, from Google Routes, with a daily
      limit so that it stays free. Distances are in a straight line for now.
- [ ] **Measure how long visitors see old rinks.** The server refreshes them when someone opens the site
      and its copy is more than 10 minutes old, but the page shows the old ones until that is done. It
      seems to take a couple of seconds, which was never measured. Find out how long it takes (typical
      and slowest), how often visitors get an old copy, how old it is, and how often the rinks had
      really changed.
- [ ] **ETags**, so that browsers don't download the page, scripts and rinks again when they haven't
      changed.
- [ ] **Dark mode**, which follows the device's setting. Compare a few looks in a canvas before building it.
  - The map is most of the screen, so it has to be dark too. Check how to do that with our map ID in
    Google's documentation first.
  - The dots, and green for open, have to stay as easy to see on a dark map.
  - The logo's letters become white, but its dark puck could disappear on a dark background.
  - The colors are written all over `src/pages/home.ts`, on about 100 lines. Give them names first.
- [ ] **Reload the page by itself while developing.** The dev server already recompiles and restarts on
      save, but the page has to be reloaded by hand. A small script that only the dev server adds would be
      enough, without Vite or another package: reload once the server is back.
  - **⚠️ WARNING: THIS CAN COST MONEY. Remind the user of this, loudly, before building it and again
    before pushing it, and wait for their OK.** Every reload loads a Google map, also while developing,
    from the same 10,000 free ones per month that visitors use. After those, Google charges for each one.
    Reloading on every save could use them up without anyone noticing.
  - So only reload the tab that is on screen, and wait until the saves stop. If only the styles changed,
    replace them without reloading, which loads no map. Count the maps that a normal day of work loads
    before pushing it.
  - Never on the live site, and not in the tests, which use the same dev server.
- [ ] **Show the closest open rinks first** under a closed park. Low impact for now, the user decided on 2026-12-28.
      The list shows the closest ones, which are often closed too. Most visitors land on a park's page and only open
      that one (see `VISITORS.md`). Compare a few looks in a canvas first.
- [ ] **Have a francophone or two read the French site**, including the information window. Low priority. One question for
      them: "Aucune mise à jour du statut depuis le 25 décembre" or "Statut non mis à jour depuis le 25 décembre"? Also
      look at the words that existing apps use in French.

## To discuss

- [ ] **Could we show the rinks' schedules?** Nothing is decided: compare a few designs before building
      anything. The city has weekly tables for 9 parks, including the 6 Bleu Blanc Bouge rinks, all in the
      same format (checked on 2026-12-26). About 20 other parks may have hours in sentences.
  - **What to show.** The favorite so far is to copy the city's schedule and notices as they are, with a
    link to its page, rather than sort them into our own categories. The notices matter: that day, Parc
    De Mésy's table had sessions, but its notice said that the rink was closed.
  - **Where**, on a phone: all of it in the park's details, only today's, or only a link?
  - **How to notice that the city changed its format.** The code can check what it reads, for free, and
    hide a schedule that looks wrong. It can't see everything, like new hours in a picture. For that, Claude
    could compare the pages at the start of a session, or Claude Haiku could do it every day, for
    about US$0.40 a month for 6 rinks (an estimate).
  - **Refrigerated rinks with detailed schedules should make that obvious**, so that people know that they can't just show
    up and play. The user said this on 2026-12-30, and wants to keep the design open until we start on schedules. Until
    then, we only show the city's status. Other cities have such rinks too: Dorval, Côte-Saint-Luc (the Annex) and Candiac.
  - **In English**, the city's pages can be behind: that notice was only on the French one.
  - `iceConditions.ts` already reads the same pages: when a rink's date or status changes, and otherwise every hour
    for parks with an open rink, and every day for the others.

- [ ] **Should the map move when the filters change?** On phones, the list now opens halfway, so the
      matching rinks can end up behind it. Nothing is decided. The first idea was to center and zoom the
      map on the matching rinks. The question is what to do when there are many: "Open now" can match
      most of the city in January, and zooming out to all of them would make people lose their place.
      - One option: make sure that the 3 matching parks closest to the middle of what is on screen are
        visible, and don't move if they already are.
