# Sunshine Tour Golf Society app

Sign-up by tee time, hole-by-hole score entry, live results, playing partners and society handicaps.

- `docs/` is the whole website (plain HTML, CSS and JavaScript, no build step). It is served by GitHub Pages from the `docs` folder.
- `docs/config.js` holds the Supabase project URL and the public anon key.
- `schema.sql` sets up the database in Supabase (paste into the SQL Editor and run).
- Player names and handicaps are loaded separately and are not kept in this repository.

Handicap rules live in `docs/handicap.js` and match the 2026 workbook.
