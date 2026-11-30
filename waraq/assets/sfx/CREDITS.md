# Sound credits - assets/sfx

Every sound here is cut, layered and levelled from **real recordings**, all released under
**CC0 1.0 (public domain)** - https://creativecommons.org/publicdomain/zero/1.0/ .
No attribution is legally required; we credit the authors anyway. Licences checked on each page on 2026-11-30.

## Sources

| Key | Recording | Author | Source | Licence |
|---|---|---|---|---|
| slap | Card Slap1 | mmarin2358 | https://freesound.org/s/774754/ | CC0 |
| wood | Playing cards on a wooden table | snuq | https://freesound.org/s/564128/ | CC0 |
| riffA | Riffle Card Shuffle | Kodack | https://freesound.org/s/256508/ | CC0 |
| riffB | Riffle shuffle with bridge | Right_Kidney | https://freesound.org/s/823805/ | CC0 |
| knock | knock on wood.WAV | myfreesoundaccount1998 | https://freesound.org/s/543247/ | CC0 |
| drop | GAMEMisc_Cards Dropping_HvD_OwSFX | Hano_van_Dalen | https://freesound.org/s/767310/ | CC0 |
| pop | mouth pop6.wav | Reitanna | https://freesound.org/s/323742/ | CC0 |
| palm | Slapping a table.aif | carroll27 | https://freesound.org/s/151897/ | CC0 |
| bang | table bang | Ali14sound | https://freesound.org/s/548622/ | CC0 |
| fist | Fist punch on table.wav | Greaseball | https://freesound.org/s/666593/ | CC0 |
| thud | hand hitting table.wav | filmfan87 | https://freesound.org/s/108396/ | CC0 |
| flip | flipCard.wav | Splashdust | https://freesound.org/s/84322/ | CC0 |
| kenney | Casino Audio 1.1 (card-place-1..4, card-slide-1/2/3/6, cards-pack-take-out-1/2, card-shove-1/2/3, card-fan-2, chip-lay-3) | Kenney Vleugels (kenney.nl) | https://kenney.nl/assets/casino-audio | CC0 |

## Files

| File (.ogg + .mp3) | Made from |
|---|---|
| card_play_1 | kenney card-place-1 + wood (6.0 s tap, -5 dB) |
| card_play_2 | slap (3.0 s) + kenney card-place-2 (-2 dB) |
| card_play_3 | kenney card-place-3 + slap (12.55 s, -3 dB) |
| card_play_4 | kenney card-place-4 + wood (27.55 s tap, -5 dB) |
| card_play_hard_1 | slap (6.08 s) + kenney card-place-1 (-4 dB) |
| card_play_hard_2 | slap (15.85 s) + kenney card-place-3 (-4 dB) |
| card_deal_1..4 | kenney card-slide-1, -2, -3, -6 |
| card_pick_1..2 | kenney cards-pack-take-out-1, -2 (first 0.32 s) |
| shuffle_1 | riffA: riffle + bridge, gap shortened |
| shuffle_2 | riffB: riffle + bridge |
| trick_collect_1..2 | kenney card-shove-1, -2 |
| score_1 | kenney chip-lay-3 |
| ui_click_1 | wood (41.9 s, a single light card tap) |
| ui_hover_1 | wood (17.7 s, the faintest card tick) |
| your_turn_1 | knock (two knuckle knocks on a wooden table, 3.1 s) |
| win_round_1 | kenney card-fan-2 (fanning the hand, ends with a snap) |
| lose_round_1 | drop (cards tossed down loosely), played 12 % slower and darkened |
| message_pop_1 | pop (mouth pop) |
| accuse_call_1 | palm (3.35 s slap) + bang (2.25 s, -6 dB) |
| accuse_call_2 | bang (2.25 s) + palm (1.4 s slap, -5 dB) |
| verdict_caught_1 | fist (1.1 s) + palm (-7 dB) + drop (card scatter, from 50 ms) |
| verdict_wrong_1 | thud (4.8 s, dull, slowed 6 %) + kenney card-shove-3 (cards slid back, -7 dB, from 220 ms) |
| reveal_card_1 | flip (card turned over, with its snap) + kenney card-place-4 (-10 dB, on the landing) |

Processing: high-pass/low-pass, layers lined up on their hit, tight head and tail, a soft clipper on the
spike of the slaps and bangs (at most 4-5 dB), and a peak limiter set to -3 dBFS (MP3s a further -0.6 dB).
No synthesised sound. `sfx.js` is generated from these files by `make_sfxjs.py`.
Full rebuild from the original recordings: `python -I build.py` in `DiwaniyatAlWaraq-src\sfx\tools\`
(sources in `DiwaniyatAlWaraq-src\sfx\dl_*`; it also regenerates sfx.json and sfx.js).
