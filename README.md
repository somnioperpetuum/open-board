# Open Board

A quiet chess trainer. You open it and you are at the board.

- **Review** drills short opening lines with spaced repetition. Each starts with four moves and grows once those sit well. After a line comes the idea behind the opening and what to avoid.
- **Puzzles** come from your own mistakes first, then from the Lichess library at your level.
- **Miniatures** are famous short games and opening traps. Find the winner's moves.
- **Lessons** are a course in six stages: first steps, tactics, mistakes to avoid, endgames, master plans and rarities. Add your own books as PGN files.

Type your Lichess or Chess.com username in the menu and the app works out your openings from your public games. An engine in the browser checks them and looks for your mistakes.

## Privacy
There is no server and no account. Games, progress and settings stay in your browser. The app only talks to `lichess.org` and `api.chess.com`, to fetch public games and puzzles. There is no tracking. Lichess sees your IP address when the app fetches puzzles from time to time, as with any visit.

Pages on the same `github.io` address share browser storage, so other projects published there could technically read this app's data. A custom domain separates them.

## Run it
No build step, plain JavaScript:

    python3 -m http.server 8080 -d docs

After changing anything in `docs/`, run `npm run stamp` (it updates the offline file list) and `npm test`.

On GitHub Pages: Settings, Pages, deploy from branch `main`, folder `/docs`.

## Credits
- Board: [chessground](https://github.com/lichess-org/chessground), GPL-3.0-or-later
- Pieces: [mpchess](https://github.com/chupinmaxime/mpchess) by Maxime Chupin, GPL-3.0-or-later
- Engine: [stockfish.js](https://github.com/niklasf/stockfish.js) 10, GPL-3.0
- Rules: [chess.js](https://github.com/jhlywa/chess.js), BSD-2-Clause
- Puzzles: [Lichess open database](https://database.lichess.org), CC0
- Course texts are original. Positions and games are historical, and every line was checked with Stockfish.

Licence: GPL-3.0-or-later. Third-party licences are in `docs/vendor/`.
