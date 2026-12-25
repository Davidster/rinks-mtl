# To do

In order, except for "Later" and "To discuss".

## 1. Getting found on Google

Done: page titles, the rinks in the page's HTML, compression, Google Search Console, and a picture for
shared links.

- [ ] **A page per park.** People search for rinks by park name, like "patinoire parc jarry". Plan it
      before writing code: what a page shows, its address, how people get to it from the map, and how
      much code it adds. Each page needs useful content of its own, or Google may skip it.
      Keep it simple, without a framework.
  - Google Search Console, January to early August 2026: 695 clicks, 38,100 impressions, average
    position 11.8, and 74% of clicks from phones. 151 different searches contain "parc".
    "patinoire montreal" had 2,175 impressions, at position 9.5.
  - There are 149 parks with 226 rinks. For 14 parks, the address of the city's page has a different
    name in French and English, but both pages have the same position.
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
- [ ] **ETags**, so that browsers don't download the page, scripts and rinks again when they haven't
      changed.

## To discuss

- [ ] **Do people think that they're just using Google Maps?** The map fills most of the screen and
      looks like Google's, so visitors may not realize that this is its own site, with the city's rink
      conditions. Most visitors are on phones, where the site's name isn't shown at all: only a search
      bar over a map. Is it a real problem, and if so, what would make it clearer? For example: a more
      visible name or logo, the map's colours, or the look of the dots.
