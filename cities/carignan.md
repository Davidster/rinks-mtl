# Carignan

5 rinks in 5 parks. Read by `src/parsers/carignanRinks.ts`. The city's site is only in French.

## Rinks and statuses

- The city's page about its [rinks](https://www.carignan.quebec/loisirs-et-culture/installations-recreatives/patinoires/) only
  shows a colored circle for each. Its site publishes the same list
  [as JSON](https://www.carignan.quebec/wp-json/wp/v2/installation), with the statuses in words, which is what we read. It also
  has the snow removal, which we leave out.
- The statuses are "Ouvert", "Fermé" and "Réparation", from the page's legend. No rink had the last one on 2027-01-02, so its
  exact word in the list is a guess. It counts as closed, and "Réparation" ("Under repair" in English) shows under the rink's
  type, where the ice's condition goes. The user chose this on 2027-01-02.
- The city never says how the ice is.
- The covered rink has a schedule, a PDF on the city's page that changes every two weeks. Some hours are only for residents, and
  some hockey costs $15 for the others. We show it as open whenever the city does: the user chose on 2027-01-02 to leave that
  for when we work on schedules.
- "Patinoire éclairée" is what the city's page about its
  [parks](https://www.carignan.quebec/loisirs-et-culture/installations-recreatives/parcs-municipaux/) says about the four others.

## Dates

- None at all. The sitemap has one for each rink, but it doesn't change with the status: it was from July 2025 while the covered
  rink was open.

## Points

- The HTML of the city's [interactive map](https://www.carignan.quebec/ma-ville/informations/carte-interactive/) has them, in
  `actMapData`.
- On 2027-01-02, those of the four parks were inside them on OpenStreetMap. They are the park's, not the ice's.
- The covered rink's is ours, the middle of its roof. The city has it on the school's land, 50 m away. The user checked ours on
  satellite pictures that day.

## "City page"

- It opens the page with the circles, which also has the covered rink's schedule. The rinks have no other page.

## When there is a new park

- The code reads the city's map, and only then. The rink is where the map has the park, with the list's words. If the map
  doesn't have it, it is only in the list.
- Once it is checked, add it to `PLACES`, by its exact title in the JSON.
