# ACOS 1.0.1: answers to QA's questions

Answers to QA's first review of the BRD, the Crew Handbook, the Architecture guide and the Release Notes (28 December 2026). Each answer was checked against the code. Where a document was unclear or wrong, it has been corrected. At the time, the versions were BRD v1.2, Use Case Document v1.2, Crew Handbook 1.3, Release Notes 1.0.1, QA Test Plan v1.2 and a workbook of 73 test cases.

> **Since then:** ACOS 1.0.2 (29 December 2026) adds team managers, and 1.0.3 (30 December 2026) fixes QA defect 1, so each role sees only its own tabs. The versions are now BRD v1.4, Use Case Document v1.4, Crew Handbook 1.5, Release Notes 1.0.3, QA Test Plan v1.4 and 86 test cases. Every answer below still holds. The one addition: besides the four shared crew accounts (answer 18), each team can have one manager account, used only on the team page.

## Functional questions

**1. Which squad size limit is correct: 40 or 16?**
40 players per squad. The paste box has no limit on lines; a 41st player is refused when saving. The handbook's "16" was wrong and is fixed.
*Now in:* BRD FR-01, Use Case UC-02, Handbook "Teams and squads". *Test:* TC-07.

**2. Is the consecutive-overs rule editable per match, or a fixed Law check? What if someone edits it?**
Both. It's a per-match rule (FR-02; by default a bowler can't bowl two overs in a row), and the Laws check (FR-07) enforces whatever that match's rules say. A rule can be changed after scoring has started only if every ball already scored still fits it. A longer innings is accepted. A change the scored balls break is refused with the reason, for example "That bowler has bowled the maximum of 1 over.", and the match stays as it was. Teams and the toss are locked once scoring starts.
*Now in:* BRD FR-02, UC-03, Handbook rules table. *Test:* TC-11, TC-67.

**3. Is there protection against changing on-air state through developer tools (KL-02)?**
No. It's an accepted risk: someone technical who already has a role's password could change what's on air from the browser's developer tools. Roles prevent mistakes and casual misuse, and every change made through the dashboard is checked on the server. The BRD's risk table now says plainly that this remaining risk is accepted. Don't log it as a defect.
*Now in:* BRD risk table, Release Notes KL-02, workbook "Known limitations".

**5. When will players per side, overs per bowler and last man stands be decided? Test the defaults or wait?**
Don't wait. FR-02's "Must" means each of these can be set per match, and ACOS supports every option. Test with the defaults, and with each option switched on. The values must be set before the change freeze (6 March 2027, QA Test Plan). When they are, set them in Matches and run the three match scripts once more.
*Now in:* BRD assumptions, QA Test Plan section 5. *Test:* TC-68.

**6. With last man stands on, a side can never be all out. How is net run rate calculated?**
A side can still be all out: with last man stands on, it's all out when its last batter is dismissed. It is then charged its full overs, exactly as without last man stands.
*Now in:* BRD FR-04 and glossary, UC-11, Handbook glossary. *Test:* TC-68.

**7. If the chasing side wins early, does net run rate count only the overs faced?**
Yes. Net run rate uses the overs each side actually faced; only a side that is all out is charged its full overs. Super overs don't count, and a no result gives points but no net run rate. Match script MS-1 shows it: the chase counts 3.3 overs.
*Now in:* BRD FR-04, UC-11, Handbook glossary. *Test:* TC-41.

**8. Scoring allows 0 to 7 runs. Where does 7 come from?**
From overthrows: for example 3 runs plus 4 overthrows. The handbook's key list already said so, and the BRD now explains it too, with a glossary entry.
*Now in:* BRD FR-05 and glossary, Release Notes.

**9. In very short matches, how do win chances behave if they start "from the second over"?**
Win chances are part of the ACOS 1.1 AI add-ons, which aren't built, so don't test them. As written (AI-4.3), they're offered from the second over of a chase, so a one-over chase such as a super over never shows them. This will be confirmed when 1.1 is designed.

**10. If a six also brings up a batter's fifty, do both flashes play?**
Yes, one after the other: SIX first, then FIFTY. A wicket shows only the wicket flash.
*Now in:* BRD FR-13, Handbook "Presenting", Release Notes. *Test:* TC-69.

**11. What exactly counts as a "result by decision"?**
Three kinds, recorded with Result… in the Scorer screen:
- **A winner named by the officials,** with the reason in words, for example "won by walkover". It counts as a win.
- **No result, or abandoned.** One point each, and no net run rate.
- **A tie accepted as final,** in the group stage only. One point each. A knockout tie goes to a super over.

Points are 2 for a win, 1 for a tie and 1 for a no result by default, and can be changed.
*Now in:* BRD FR-10 and glossary, UC-11, Handbook "Scoring". *Test:* TC-16, TC-24.

**12. Can an old password be reused, or is only the current one blocked?**
Only the current password is refused as the new one; earlier passwords can be used again. ACOS keeps no password history, because each role is one shared account (see 18).
*Now in:* BRD FR-27, UC-22, Release Notes, Deployment Guide, Handbook. *Test:* TC-61, TC-71.

**13. If the admin resets a password twice within 24 hours, does the first one-time password still work?**
No. A new reset replaces any earlier one-time password, which stops working at once. Only the newest one works.
*Now in:* BRD FR-28, UC-23, Release Notes, Deployment Guide, Handbook. *Test:* TC-70.

**14. When an API key is revoked, do its ticker messages get removed?**
No, and that's intended. Revoking stops the key at once; messages it already added stay in the queue until they play out, expire or the presenter removes them in On air.
*Now in:* BRD FR-24, UC-15, Release Notes, Architecture, API reference. *Test:* TC-53.

**15. Is there a maximum backup file size?**
Yes: a restore accepts files up to 10 MB, and a whole tournament is about 60 KB. The "100 KB" in the Architecture guide is NodeCG's own default body limit, which ACOS deliberately works around for restores. That test proves a backup larger than 100 KB can be restored.
*Now in:* BRD FR-25, UC-16, Release Notes, Architecture. *Test:* TC-54, TC-72.

**16. If the venue's internet fails, what happens to external systems that read scores?**
With ACOS on a venue PC, everything on the venue network keeps working: the crew, the overlay, the lawn screens and any system reading the API there. Systems out on the internet can't reach the venue PC until the internet is back. With ACOS on a cloud server, the venue itself needs the internet (NFR-04).
*Now in:* BRD NFR-04 and risk table.

**17. Are player photos personal details?**
No. NFR-06 explicitly allows players' names, team, role and photo to be published; personal details means anything beyond that, such as phone numbers or employee details. The BRD now also records the assumption that players agreed to their name and photo being shown, and that Comms collects photos with that consent.
*Now in:* BRD NFR-06 and assumptions.

**18. Is each role a shared account, or one login per person?**
One shared account per role. The two scorers share the `scorer` password, and so on. That's why a restart signs everyone out (KL-09), and why the admin resets a role's password when someone in that role leaves.
*Now in:* BRD FR-23, Release Notes KL-09, Deployment Guide.

## System, security and performance questions

**19. Where is the data stored? A real database, or files? What's the risk if the server crashes?**
A real database: NodeCG saves the app's state in an SQLite file, `db/nodecg.sqlite3`, within a tenth of a second of each change. On top of that, ACOS writes the whole tournament to a backup file every 2 minutes while scoring and at every innings break and result, keeping the newest 200. After a crash, ACOS restarts by itself and carries on from the saved state, losing at most the last fraction of a second. If a machine is lost entirely, the latest backup is restored on another one within minutes (AC-06).
*Now in:* Architecture "State: what is stored", BRD NFR-03 and FR-25.

**20. How are passwords and API keys stored? Is it industry standard?**
- **Passwords:** salted scrypt hashes, using OWASP's recommended settings (N=2¹⁵, r=8, p=3, a 16-byte salt per password). Version 1.0 used NodeCG's HMAC-SHA256. Those hashes still sign in, and each is re-stored with scrypt at the account's next sign-in.
- **API keys:** random 192-bit keys, of which only a SHA-256 hash is stored. That's standard for long random keys.
- **Comparisons and sessions:** every comparison is constant-time. Sessions are signed with a random 256-bit secret.

*Now in:* BRD NFR-05, Architecture "Passwords", Deployment Guide, Release Notes. *Test:* TC-66.

**21. Which server or environment will run it on the day, and what's the failover plan?**
The recommended set-up for match day is a venue PC running Docker (NFR-04), with the cloud server used for set-up and testing. DTS confirms the final choice before the dry run.
- **If the PC fails:** ACOS restarts itself. If the machine itself is lost, the admin restores the latest backup on a standby laptop with ACOS installed, which takes minutes (AC-06), and OBS is pointed at that laptop's address. The backup streaming laptop loads the overlay from the same ACOS, so it follows whichever machine is running ACOS.
- **For QA:** test on the QA copy with Docker as the test plan describes, and repeat the capacity test (TC-73) on the event machine at the dry run.

*Now in:* BRD NFR-04 and risk table, QA Test Plan section 5.

**22 and 26. How many users and devices must it support? What load should we test?**
New target, NFR-11, all at the same time:
- up to 10 dashboard sessions
- 4 graphics pages (OBS overlays and big screens)
- 300 standalone screens or API stream clients

NFR-01 must still hold at that load. As a first indication on one PC, 300 stream clients each received every ball within 40 ms, and the dashboard still answered in 3 ms. QA should confirm this on the event machine.
*Now in:* BRD NFR-11 and AC-15, UC-13, QA Test Plan. *Test:* TC-73.

**23. Does the 1.5 s air delay hold under all conditions, or can it grow under load?**
The air delay is a fixed wait chosen by the scorer (0–5 s, 1.5 s by default). It doesn't grow with load. The requirement is NFR-01: each ball appears on air within one second after the delay, at the NFR-11 load. So with the default delay, the limit is 2.5 seconds from the key press.
*Now in:* BRD NFR-01. *Test:* TC-58, TC-73.

**24. Is there rate limiting on the public read API? Should we test abuse?**
ACOS doesn't limit how often the read API and screens are read; that's by design (KL-07). The ticker API, which writes, is limited to 120 changes a minute per key. On a server, the HTTPS proxy limits sign-in and API requests (Deployment Guide, step 5). Test abuse only if the event runs on an internet-facing server, and then test the proxy's limits.
*Now in:* BRD NFR-05, Release Notes KL-07, API reference, Deployment Guide.

**25. Venue network only, or also reachable from the internet?**
Recommended: the dashboard only on the venue network. If it runs on a server, use HTTPS, limit requests at the proxy, and keep the dashboard to the venue's address (NFR-05). The overlay, screens and read API are public and read-only either way. If the dashboard will be reachable from the internet, add tests for HTTPS, the sign-in rate limit, and the dashboard being blocked from outside addresses.
*Now in:* BRD NFR-05, Deployment Guide step 5, Architecture "Security model".

**27. Is a penetration test planned, or part of QA's scope?**
It's not part of QA's scope. QA covers the role, sign-in and password tests. A separate penetration test is arranged only if its aproved by the management.
*Now in:* QA Test Plan section 2.
