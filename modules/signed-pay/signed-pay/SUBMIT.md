# Submit Signed Pay — final checklist

**Repo (public):** https://github.com/shahaman098/signed-pay
**Deadline:** 15:00 London, BuilderBase. Submit by 14:50.

## 1. If devnet SOL lands (5 minutes)
```bash
cd "/Users/efi/Hackathons/Alfard Hack/signed-pay"
npm run live
```
This pays BE-4371, prints the explorer link, proves the duplicate and tampered copies are blocked, and writes the link + mint into `README.md`. Then:
```bash
git add README.md && git commit -m "Add confirmed devnet transaction" && git push
```

## 2. Record the video (2:00 max, human voice)
Use `DEMO-SCRIPT.md`. One take is fine. Loom or unlisted YouTube. Check the link in a private window.

Must show:
- 0:00 the problem and the £41.3m number.
- 0:15 "Check every invoice": 6 checked, 2 safe, 4 stopped, £7,344 held.
- 0:30 the genuine BE-4371, every check green.
- 0:55 the scam: CoP would say MATCH; Signed Pay blocks it.
- 1:15 the tampered copy blocked.
- 1:25 the duplicate retry blocked.
- 1:40 what's real vs mocked, first customer.

## 3. BuilderBase
- Track: **Solana × Superteam UK — Money That Moves**
- Team: at least **3 people** (hard rule).
- Demo video: the Loom/YouTube link.
- Repository: https://github.com/shahaman098/signed-pay
- Side challenges: none required.
- Press **Submit**, then open **What the judges will see**.

## 4. README edits before submitting (2 minutes on GitHub)
- Replace `_team name_` with the team's names.
- Replace `_link_` with the video URL.
- Fill `Team contributions` (one line per person) and the `Devin` line.
- If the live tx did not happen, change `_devnet explorer link_` to "devnet transaction pending — see video" and say so honestly.

## 5. Final check
- [ ] Repo opens in a private window, README renders, `keys/` is absent.
- [ ] Video opens without login and is under 2:00.
- [ ] BuilderBase shows the entry as submitted.
