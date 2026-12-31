# Candiac

6 rinks in 6 parks. Read by `src/parsers/candiacRinks.ts`. The city's site is only in French.

## Rinks and statuses

- One small table has all the rinks, on the city's page about its
  [rinks and toboggan hills](https://candiac.ca/patinoires-et-glissades). The hills have a table of their own under it, which
  we leave out.
- The statuses are "Ouvert" and "Fermé", and the conditions "Bonne" and "Mauvaise". Every closed rink's condition is
  "Mauvaise", even since March, so we only show it for open rinks.
- The English pages say "Open", "Closed", "Good" and "Poor", and keep the rest in French. A new word stays in French, and is
  logged: add it to `ENGLISH_WORDS` if it is a simple one.
- The types are the headings under the table, word for word, like "Patinoires naturelles avec bandes", and the covered
  rink's is what the table says in parentheses. The addresses are the city's, with the streets' names as on OpenStreetMap,
  since the city writes some in two ways.
- Parc Haendel's covered rink is open at set hours, some only for hockey with a reservation. Its schedule changes every week,
  and is only a picture on the page.

## Dates

- Every rink has its own day and time, like "16 Décembre 09:03", without the year. It is the current one, unless that would be
  in the future.
- The city only changes a date when the status changes, it seems: on 2026-12-30, the covered rink was open with a date from
  2 weeks before.

## Points

- The table links every park to the city's interactive map, by its number, like `carte-interactive?id=122`. The map loads
  the park from `https://candiac.ca/api/v1/location/122`, with its point.
- On 2026-12-30, they were 50 to 82 m from the 4 rinks that OpenStreetMap has: Champlain, Deauville, Haendel and Montcalm.
  So we use OpenStreetMap's points for those. The user checked the covered rink's on satellite pictures that day.
- The rings of ice at Parc André-J.-Côté and Parc de Cherbourg aren't on OpenStreetMap, so those are the city's points.

## "City page"

- It opens the page with the table. The rinks have no other page.

## When there is a new park

- It is where the city's map has it, with the table's words. If it is in a park that we know, by its number, it shares that
  park's dot. If it has no link to the map, it is only in the list.
- Once it is checked, add it to `PLACES`, by its exact words in the table.
