# To do

In order, except for "Later" and "To discuss".

## 1. Getting found on Google

Done: page titles, a page per park, the rinks in the pages' HTML, compression, Google Search Console, and a picture for
shared links.

- [ ] **Check that Google finds the parks' pages**, a few weeks after they are live: the "Pages" report
      in Search Console, and searches that contain "parc". People search for rinks by park name, like
      "patinoire parc jarry". Before these pages, from January to early August 2026: 695 clicks, 38,100
      impressions, average position 11.8, and 74% of clicks from phones. 151 different searches
      contained "parc". "patinoire montreal" had 2,175 impressions, at position 9.5.
- [ ] **Links from other sites**, once the rest is done: Tourisme Montréal's
      [page about where to skate](https://www.mtl.org/fr/experience/ou-patiner-a-montreal), Montreal
      subreddits and hockey groups.
- [ ] **Check Search Console again** in January 2027:
  - Did the data from August to December 2026 come back?
  - Why are some pages not indexed (the "Pages" report)?
  - Did the new titles, from December 2026, bring more clicks?

## 2. Privacy-friendly analytics

- [ ] Choose how to count visitors without tracking them. Nothing counts them today.

## Later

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
