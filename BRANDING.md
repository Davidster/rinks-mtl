# Branding

The colors, font and pictures that make Patinou recognizable. If you change one, change it here too.

## The name

**Patinou**, like "patine où", as in "On patine où?" ("Where are we skating?"). Written "patinoù" only in the logo.

"On patine où?" is also the tagline, in the information window, next to the logo and in light grey, so that it
doesn't look like a second title. It stays in French on the English page, without a translation. Only there: elsewhere, there
is no room or other words are more useful.

## Colors

| Color        | Code      | Where                                                             |
| ------------ | --------- | ----------------------------------------------------------------- |
| Dark         | `#22303a` | The logo's letters, the puck's side. Not in dark mode, see below  |
| Puck's top   | `#4f6571` | The puck, everywhere                                              |
| Orange       | `#f2672a` | The logo's accent, the skaters' tuques, switches that are on      |
| Dark orange  | `#c4582a` | The outline in the tab's icon, where the orange was too bright    |
| Soft orange  | `#e58a5f` | Behind the puck in the icon for home screens                      |
| Sky blue     | `#4f9fd6` | The sky in the pictures for shared links and in the parks' picture |
| Blue         | `#2477b3` | Links, and chips that are selected. `#7cc0ee` and `#5aa9dc` in dark mode |

Orange is an accent: use little of it. The map, dots, buttons and list keep their own colors, since green means
open there. Links and selected chips stay blue: in orange, they looked like the amber warnings, and the logo's orange is too
light for small text. Only the switches are orange, with a thin track and a bigger knob. The user chose this on 2027-01-01.

## Dark mode

The page is dark while the device is in dark mode, unless the visitor chose "Light" or "Dark" in the information window, which
their browser remembers. It never looks at the time or the sunset. Google can't change the colors of a map that exists, so if
they change while the page is open, a new map replaces it. That counts as another one of the free ones per month, so
`src/public/colorScheme.ts` waits until someone sees the page.

- The colors are blue-grey, like the logo's dark color. The user chose this on 2027-01-01 over neutral greys and black.
- Every color on the page has a name at the top of the styles in `src/pages/home.ts`, with its light and dark versions. The
  dots' colors are also in `src/public/rinkMarkers.ts`.
- Open rinks' dots are the brightest green on the page (`#35cc74`). Closed ones are grey (`#8a9ba8`): less bright, but not so
  dim that they are hard to see, which the user didn't like.
- The selected park's pin is the light one inverted: blue-grey (`#37505f`) instead of white, which glared, with a bright dot and
  a dark shadow. The user chose this on 2027-01-01.
- Open parks' names are `#5bd68c`. Closed ones' are `#a3b3be` next to the pin, and as grey as their dots in the labels
  (`#8a9ba8`). The user didn't like a paler green, nor a closed park's name being as bright as normal text.
- The logo's letters are white, and its puck is lighter (`#9db2be`, with `#5f7888` on its side), since it would disappear.
- What floats over the map, like the search bar and the sheets, has a strong dark shadow, and no light outline. The user asked
  for this on 2027-01-01, to look more like light mode.
- The picture of an open rink stays in daylight, a bit darker, because the evening one means closed.
- The page about our bot is always light.

## The map

The map is pale and greyish on purpose, so that the green dots of open rinks are the only strong green on it. Highway signs
are hidden, since they were almost the same green and size as the dots.

The dots have no outline, only a soft shadow. The user chose this on 2027-01-01, after seeing many others: outlines of any color
and a glow didn't look good.

- In light mode, the shadow is small and mostly below the dot: all around it, it looked dirty. Where two dots touch, there is a
  thin gap, or they would look like one. Google's own markers, for devices that can't show the vector map, don't have it.
- In dark mode, the shadow goes all around, and is enough to tell apart dots that touch.
- Up to zoom 13, the only labels are "Open", next to open rinks. Parks' names start at zoom 14, and so do closed parks' labels. The
  user chose this on 2027-01-02, after seeing open parks' names on the whole city: they were clutter, and covered Google's
  "Montreal". On 2027-01-01, closed parks' labels at zoom 13 were "way too noisy": on a computer, there were about 75 of them over
  Google's own. Judge labels at that size, and with Google's.
- From zoom 14, labels look like Google Maps' own: the park's name in bold, with "Open" or "Closed" under it as a small, light
  subtitle. Open parks' names are green, so that they are easy to find. The user chose this on 2027-01-01, over names that all
  have the same color, and over labels that are always under the dot.
- In those labels, a closed park's name is as grey as "Closed" (`#59626a` in light mode). The user missed the grey on 2027-01-02,
  when the names had the darker color that they have next to the pin.
- Labels are only on the right or left of their dot, never centered, and need a lot of clear space. The user chose this on
  2027-01-01: the same rules as when the map only said "Open" and "Closed", without names.
- Hollow grey dots are for rinks whose city doesn't give a status, once there are any. Don't use them for closed ones.

Its colors are in two styles in the Google Cloud console, under Map Styles, and `map-styles/` has copies of them:
`rinks-light-contrast.json`, and `rinks-dark.json` for dark mode. The same map ID has both. The site doesn't read those
files: after changing a style, copy its JSON tab there. To restore one, upload its file in the same tab.

In dark mode, the map's land (`#1b272f`) is also in `src/public/map.ts`, for before the map has loaded, and around the words in
`src/public/rinkMarkers.ts`.

## Font

**Outfit**, from [Google Fonts](https://fonts.google.com/specimen/Outfit): Bold (700) for the logo and titles, Medium
(500) for other text in pictures. The site doesn't load it: the logo is drawn as shapes, and the pages use each
device's own font.

## Pictures

| Picture                             | File                                             | Made by                                   |
| ----------------------------------- | ------------------------------------------------ | ----------------------------------------- |
| Logo, and the puck                  | `src/pages/logo.ts`                              | By hand                                   |
| Tab's icon                          | `src/public/favicon.svg`                         | By hand, with the same puck as the logo   |
| Icon for phones' home screens       | `src/public/apple-touch-icon.png`                | `npm run share-pictures`, from `logo.ts`  |
| Pictures for shared links           | `src/public/share-fr.jpg` and `share-en.jpg`     | `npm run share-pictures`                  |
| Rink with skaters, in parks' details | `src/public/parkPicture.ts`                      | By hand                                   |

## Rules

- The puck is the same everywhere, and never white, which looks like a jar. Only dark mode has a lighter one.
- On a dark or colored background, the logo's letters are white, and its accent keeps its color. So does its puck, except in
  dark mode.
- Look at the tab's icon at its real size, 16 pixels.
- The sign on closed rinks doesn't get a tuque or other jokes.
