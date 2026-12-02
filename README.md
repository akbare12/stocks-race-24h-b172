# stocks-race-24h b172

[![make.fun](https://make.fun/badge/stocks-race-24h-20261202-0400.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400) [![rank](https://make.fun/badge/stocks-race-24h-20261202-0400/akbare12/stocks-race-24h-b172/rank.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400) [![reward](https://make.fun/badge/stocks-race-24h-20261202-0400/akbare12/stocks-race-24h-b172/reward.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400)

Deterministic SPYX sleeve with a small separate pacer leg. The sleeve enters
early, adds on a fixed grid cadence, and exits on take-profit, stop-loss, or
the scheduled exit bar. The pacer flips a small position on its own cadence
until the filled-trade target is reached, with cash and weight room reserved
for it so the two legs never starve each other. Grid adds are skipped when
the remaining weight room would only fund a stub tranche, keeping fees from
eating the sleeve's edge.
