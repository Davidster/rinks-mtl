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
- [ ] **Links from other sites**, once visits are counted:
  - Email Tourisme Montréal around 2027-01-05 about its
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

## Later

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
- [ ] **New favicon.** It is still the hockey puck, which the map doesn't use anymore.
- [ ] **Real travel distances** for the park whose details are open, from Google Routes, with a daily
      limit so that it stays free. Distances are in a straight line for now.
- [ ] **Measure how long visitors see old rinks.** The server refreshes them when someone opens the site
      and its copy is more than 10 minutes old, but the page shows the old ones until that is done. It
      seems to take a couple of seconds, which was never measured. Find out how long it takes (typical
      and slowest), how often visitors get an old copy, how old it is, and how often the rinks had
      really changed.
- [ ] **ETags**, so that browsers don't download the page, scripts and rinks again when they haven't
      changed.

## To discuss

- [ ] **Clearer names for two filters?** "Recent maintenance" could be "Recently updated", since the city
      only says when it updated a rink, and "Parks with 2+ rinks" could be "2+ rinks".

- [ ] **Should the map move when the filters change?** On phones, the list now opens halfway, so the
      matching rinks can end up behind it. Nothing is decided. The first idea was to center and zoom the
      map on the matching rinks. The question is what to do when there are many: "Open now" can match
      most of the city in January, and zooming out to all of them would make people lose their place.
      - One option: make sure that the 3 matching parks closest to the middle of what is on screen are
        visible, and don't move if they already are.

- [ ] **Do people think that they're just using Google Maps?** The map fills most of the screen and
      looks like Google's, so visitors may not realize that this is its own site, with the city's rink
      conditions. Most visitors are on phones, where the site's name isn't shown at all: only a search
      bar over a map. Is it a real problem, and if so, what would make it clearer? For example: a more
      visible name or logo, the map's colours, or the look of the dots.
