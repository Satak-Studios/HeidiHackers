# Judge-style review (Round 2 criteria) — estimates, subjective

| Build | Offline/venue-safe | Est. score /100 | Verdict |
|---|---|---|---|
| FINAL (this build, from final_2) | Yes | ~82 | Submit |
| shakthinav_final_2 | Stations map blank offline | ~76 | Best of the five originals |
| shakthinav_v11 | Degrades, shows placeholder | ~70 | Unsupported capex figures; audited-demo button unlocks C>=0.60 |
| shakthinav_v10_clean | Stations page crashes offline | ~66 | Points at 127.0.0.1 backend |
| demo_v7 | Stations page crashes offline | ~62 | Booking/P2P distracts; older |
| Demo1 | Stations page crashes; needs backend folder | ~57 | Oldest; 3 MB; backend invisible to judges |

## Likely jury questions and where the answer is
- "Where are the gaps?" Dashboard takeaway: zones are ranked for audit because C=0.21 < 0.60. Say this first, confidently.
- "Where is your grid data?" Not used. Substation-hosted sites are a proxy (about.html section 5).
- "Your fit says 88% growth, scenarios say 15-35%?" Last six months are flat; fit is an upper bound (Dashboard tab 2).
- "Is this national?" Hyderabad pilot; CSV upload tests any city; roadmap in about.html section 6.
- "Is the maths right?" about.html section 3 live check reproduces the Round 1 worked example.

## Still weak (be upfront)
Zones are nearest-anchor, no official polygons; 2-4% of stations have connector/power/status; no true national map; no demo video included.
