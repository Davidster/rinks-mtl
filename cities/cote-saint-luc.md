# Côte-Saint-Luc

6 rinks in 5 parks. Read by `src/parsers/coteSaintLucRinks.ts`.

Write "Côte-Saint-Luc" with both hyphens, its official name, although the city writes "Côte Saint-Luc".

## Rinks and statuses

- One table has all the rinks, on the city's page about its
  [winter sites](https://cotesaintluc.org/en/parks-and-facilities/winter-sites/), with both languages in every cell, like
  "Bon / Good". It also has the toboggan hill, which we leave out.
- "Good" means open, and also shows as the condition of the ice.
- The site sometimes answers with an old copy of a page: on 2026-12-29, the English one was 4 days behind the French one.
  So we read both, and use the one with the latest date.
- Names and addresses are written by hand in `PLACES`, from the city's pages about the parks. The types are the headings of
  the lists under the table, word for word, like "Rinks with boards".

## Dates

- One date for the whole table, without a time.

## Points

- The city's page about each park has one. On 2026-12-29, it was good for 4 of the 6 rinks, so we use the city's.
- Irving Singerman's was outside the park. Ours is inside, 54 m away.
- Centennial Lake's is ours, since the city only has one for all of Trudeau Park, 102 m away. It and the Annex are 134 m
  apart in the same park, so each has its own dot.
- All were checked on OpenStreetMap, inside the park, or for Richard Schwartz Park, next to its playgrounds.

## "City page"

- It opens the city's page about the park. Those of the 4 smaller parks describe the rink and link to the table, and the
  Annex's has its hours. Centennial Lake has no page of its own, so it opens Trudeau Park's.

## When there is a new park

- It keeps the table's words, and is where the city's page about it says, if the lists under the table link to that page.
  If they don't, it is only in the list.
- Once it is checked, add it to `PLACES`, by its exact words in the table.
