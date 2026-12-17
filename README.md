# Family map

A first working version of a shared family tree: add relatives, link them as parents, partners, children and siblings, and attach a photo and the stories told about each person. The family is drawn as a map that can be dragged and zoomed.

## Running it

Open `index.html` in a browser. There is no build step and nothing to install.

## What it does now

- A person holds: names, "also known as", sex, year born (can be marked as rough), year died, home area, clan or community, a story, who told it, and a photo.
- Links: up to two parents per person, any number of partners (current or former), children and siblings. A person already on the map can be linked instead of entered twice.
- Marking one person as "me" labels everyone else by their relation to you (English kinship terms).
- Search by name, nickname, home area or clan.
- Backup to a file and restore from one.

## What it does not do yet

- Sharing. The family is stored in the browser on one device. Sending a link that several relatives can all add to needs a hosted database and sign-in, which is not built.
- Photos are shrunk to 320 px and stored with the rest of the data, which limits a tree to roughly 150 photos in this version.

## Files

- `index.html`, `style.css`, `app.js`: the app.
- `vendor/dagre.min.js`: the dagre graph layout library (MIT licence, see `vendor/dagre.min.js.LEGAL.txt`).
