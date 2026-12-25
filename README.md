# Open Board

A quiet chess trainer. You open it and you are at the board.

- **Today** puts together a study session of 10, 20 or 40 minutes: openings, one variation, a lesson, and puzzles on the same theme.
- **Openings** lets you choose what you play with White and with Black, from 29 openings with 145 variations. Lines are at most six moves long. Each starts with four and grows once those sit well. In *variations* the other side leaves your lines, often with a move you really met, and an engine tells you how sound your answer is.
- **Puzzles** come from your own mistakes first, then from the Lichess library at your level.
- **Miniatures** are famous short games and opening traps. Find the winner's moves.
- **Lessons** are a course in six stages: first steps, tactics, mistakes to avoid, endgames, master plans and rarities. Add your own books as PGN files.

Type your Lichess or Chess.com username in the menu and the app shows which openings you already play and adds the replies you really meet. An engine in the browser looks for your mistakes and turns them into puzzles.

It works on a phone and on a computer. Keys: Enter to go on, H for a hint, Escape to close.

## Privacy
Games, progress and settings stay in your browser. The app only talks to `lichess.org` and `api.chess.com`, to fetch public games and puzzles. Sync is optional: if you sign in, your progress also goes to your own Firebase project, where only your account can read it. There is no tracking. Lichess sees your IP address when the app fetches puzzles from time to time, as with any visit.

Pages on the same `github.io` address share browser storage, so other projects published there could technically read this app's data. A custom domain separates them.

## Run it
No build step, plain JavaScript:

    python3 -m http.server 8080 -d docs

After changing anything in `docs/`, run `npm run stamp` (it updates the offline file list) and `npm test`.

On GitHub Pages: Settings, Pages, deploy from branch `main`, folder `/docs`.

## Sync between devices (optional)
Uses a free Firebase project, without its library.

1. Create a project and turn on **Authentication** with email and password. Add your user there, and switch off sign-up for others.
2. Create a **Realtime Database** with these rules:

       { "rules": { "users": { "$uid": {
         ".read": "auth != null && auth.uid === $uid",
         ".write": "auth != null && auth.uid === $uid" } } } }

3. Put the web API key and the database address in `docs/js/config.js`, then run `npm run stamp`. Neither is a secret: the sign-in and the rules protect the data.

Each device writes only its own copy and joins it with the others (`docs/js/merge.js`), so nothing is overwritten.

## Credits
- Board: [chessground](https://github.com/lichess-org/chessground), GPL-3.0-or-later
- Pieces: [mpchess](https://github.com/chupinmaxime/mpchess) by Maxime Chupin, GPL-3.0-or-later
- Engine: [stockfish.js](https://github.com/niklasf/stockfish.js) 10, GPL-3.0
- Rules: [chess.js](https://github.com/jhlywa/chess.js), BSD-2-Clause
- Puzzles: [Lichess open database](https://database.lichess.org), CC0
- Course texts are original. Positions and games are historical, and every line was checked with Stockfish.

Licence: GPL-3.0-or-later. Third-party licences are in `docs/vendor/`.
