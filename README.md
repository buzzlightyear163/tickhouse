# Tickhouse

Call the next candle. Five free games on live memecoin charts. The three best players are paid in SOL every hour, from the coin's creator fees.

- `public/rules.js` the rules and odds of every game, used by both the server and the browser
- `public/app.js` the site
- `lib/px.js` one-second prices from OKX
- `lib/game.js` chips, rounds and the leaderboard. Each round is a file that can only be made once
- `lib/pay.js`, `lib/chain.cjs` the hourly payout
- `tools/odds.py` the simulation behind the multipliers

Chips are free and can't be bought or cashed out. CA and X link go in `public/config.js`, and the CA also in `lib/coin.js`. Run the tests with `npm test`.
