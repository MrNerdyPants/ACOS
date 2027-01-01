# ASL 2027 broadcast guide: cameras → live score overlay → YouTube

**For:** the DTS Production lead and the telecast vendor.
**Event:** ASL 2027, Saturday 20 March 2027. One pitch, 15 matches: 12 group games and two semi-finals at 4 overs a side, and a 5-over final.
**App:** `ASL/cricket-overlay`. It is a NodeCG 2.8.2 project (MIT licence, about 1.3k GitHub stars, used for esports and speedrun broadcasts) and the bundle is named `asl-cricket`. It needs Node.js 20 or newer and was tested on Node 26.

This guide covers how the picture gets from the cameras to the switcher, where the score graphics are added, and how the finished programme reaches YouTube and any other platform. It also covers running the graphics on the day and what to do when something breaks.

---

## 1. The whole chain on one page

```mermaid
flowchart LR
  C1["Cam 1 · west tower"] -- "SDI over fibre · ~130 m" --> ATEM
  C2["Cam 2 · SW boundary"] -- "fibre or long-range wireless · ~140 m" --> ATEM
  C3["Cam 3 · NE boundary"] -- "SDI · ~30 m" --> ATEM
  C4["Cam 4 · roaming gimbal"] -- "wireless HDMI · ~150 m line of sight" --> ATEM
  C5["Cam 5 · commentary / podium"] -- "HDMI · ~10 m" --> ATEM
  MICS["Commentary mics (EN + UR), stump mic,<br/>ambience mic, DJ/PA fader"] --> ATEM
  ATEM["ATEM switcher<br/>(PCR tent)"] -- "programme out<br/>SDI or HDMI" --> SPLIT["Splitter"]
  SPLIT --> GPC["Graphics & Stream PC<br/>capture card → OBS<br/>+ overlay Browser Source"]
  SPLIT --> BAK["Backup laptop<br/>capture → OBS<br/>+ same overlay URL"]
  TAB["Scorer tablet<br/>Scorer panel"] -- "PCR LAN / Wi-Fi" --> APP["asl-cricket app (NodeCG)<br/>runs on the Graphics PC · port 9090"]
  APP -. "overlay.html" .-> GPC
  APP -. "overlay.html over the LAN" .-> BAK
  GPC -- "RTMPS" --> BOND["Bonded router<br/>3–4 SIMs (+ fibre if dropped)"]
  BOND --> YTP["YouTube primary ingest"]
  BAK -- "RTMPS over its own 4G" --> YTB["YouTube backup ingest"]
  GPC -- "OBS fullscreen projector<br/>→ HDMI extender" --> LAWN["Two 75-inch lawn screens"]
  APP -. "score screens or bigscreen.html (alternative)" .-> LAWN
```

In words:

1. The five cameras and the audio go into the ATEM switcher in the PCR tent. The director cuts the programme there.
2. The ATEM's programme output is split two ways: to the **Graphics & Stream PC** and to the **backup laptop**.
3. Both machines run OBS. OBS takes the programme from a capture card and puts the app's transparent **overlay** on top as a Browser Source. The overlay carries the scorebug, flashes, lower thirds and full-frame cards.
4. The scorer enters each ball on a tablet in the **Scorer** panel. The overlay follows after a short **air delay** (1.5 s by default, set in the Scorer's top bar), so a mistake undone inside that window never reaches the stream.
5. The Graphics PC streams to YouTube's **primary** ingest through the bonded router. The backup laptop streams the same picture and score to YouTube's **backup** ingest over its own 4G.
6. The lawn screens get the finished programme from OBS's fullscreen projector or, without the video, ACOS's score screens (`/asl-cricket/screens/rotate`) or the `bigscreen.html` scoreboard.

**Power.** The PCR, the Graphics PC, the backup laptop, the network switch and the bonded router run on Genset 2 (about 15 kVA) through the 3 kVA online UPS. Nothing else goes on that circuit: no castle blower and no food warmers.

---

## 2. Cameras to the switcher

| Cam | Position | Job | Link to PCR |
|---|---|---|---|
| 1 | West end, on a 4.2 m scaffold behind the bowler's arm | Wide shot and ball flight | About 130 m: SDI over a fibre converter pair, with wireless as backup |
| 2 | South-west boundary, mid-wicket side, on a tripod | Batter close-ups, running between the wickets | About 140 m: fibre converter or a long-range wireless kit |
| 3 | North-east boundary, cover side, by the dugouts | Close-ups, dugout reactions | About 30 m: SDI |
| 4 | Roaming gimbal | Mascots, crowd, mini-games, Crowd Catch | Wireless HDMI, about 150 m line of sight |
| 5 | Commentary box, then a pre-rigged tripod for ceremonies | Commentary, podium presentations | About 10 m: HDMI. Lay the podium cable in the morning. |

Rules for the links:

- **HDMI is for short runs only,** about 10–15 m with good cable. Use it for Cam 5 and for jumpers inside the tent.
- **SDI carries 1080p reliably to about 100 m** on good coax. Cam 3 is well inside that.
- **Over about 100 m, use fibre.** Cams 1 and 2 need an SDI-to-fibre converter at each end. A wireless kit is the backup link, not the main one.
- **Wireless HDMI needs line of sight.** Keep the receiver high and clear of the marquee and the light towers. Check Cam 4's range all the way round the boundary during the recce.
- **Genlock isn't needed.** ATEM Mini- and Television Studio-class switchers re-sync each input. Confirm this on your model's spec sheet.
- **Use one video format on every camera, the switcher and OBS.** A single camera on a different format shows a black input.

**Choosing the format.** Pakistan's mains is 50 Hz, so lights flicker at 100 Hz, and LED floodlights can make the picture band or flicker on camera.
- If the night test under the ground's lights shows no flicker, use **1080p30** with the shutter at **1/50 or 1/100**.
- If it flickers, use **1080p25** everywhere instead.

Pick one at the night recce and write it on the camera sheet. Don't mix the two.

---

## 3. Where the overlay goes: three supported set-ups

| | Set-up | How | Good | Watch out |
|---|---|---|---|---|
| **A** | **ATEM → OBS adds the overlay and streams (recommended)** | ATEM programme → capture card on the Graphics PC → OBS (programme + overlay Browser Source) → YouTube | Sharp graphics with clean transparency. One machine does graphics, encoding and recording. The backup laptop is an exact copy. | You need a capture card. The ATEM Mini's USB-C webcam output works for a single machine. |
| **B** | **Vendor runs vMix** | In vMix, add a **Web Browser** input with the overlay URL and put it on an overlay channel. | No extra PC. Uses the vendor's own vMix encoder. | The vMix machine has to reach the Graphics PC on the LAN (port 9090). If the vendor prefers native vMix titles, they can read `GET /asl-cricket/api/v1/live` as a JSON Data Source instead (see [API.md](API.md)). |
| **C** | **Hardware switcher keys the graphics (least preferred)** | OBS sends the graphics as a fill signal through a DeckLink card (Tools → Decklink Output), or out of a second HDMI via a fullscreen projector. The switcher luma- or chroma-keys it. | Keeps the vendor's switcher as the last box before the encoder. | Luma and chroma keys soften edges and break on dark or green parts of the design. A true fill + key needs a card and switcher that both support it. |

**Other inputs the same OBS can take:**

- **NDI cameras or an NDI switcher:** install DistroAV (NDI plugin for OBS) and add NDI sources the same way as a capture card.
- **SRT from remote cameras or phones** (for example a camera at the VR finale): add a Media Source with input `srt://0.0.0.0:9000?mode=listener` and send to the Graphics PC's IP on port 9000. Alternatively, receive the feed on MediaMTX and pull it into OBS from there. Open UDP 9000 in the firewall.

---

## 4. OBS set-up, step by step (Graphics PC and backup laptop)

OBS Studio 32.0.1 is already installed on this PC. Do the same set-up on the backup laptop, and give the Graphics PC a fixed IP address (for example `192.168.10.10`) so the backup laptop and the tablet always find it.

**1. Start the app.**
- First time only: `npm install`, then `npm run setup`. Setup creates one password per role (admin, scorer, presenter, editor), prints them once, and writes `cfg/nodecg.json`. See [DEPLOYMENT.md](../DEPLOYMENT.md).
- Every time: `npm start`.
- Open the dashboard at `http://localhost:9090`, or `http://<graphics-pc-ip>:9090` from another device.

**2. The graphic URLs.** The graphics need no login or key. **Backup & settings** lists them all.
- Overlay: `http://localhost:9090/asl-cricket/graphics/overlay.html`
- On the backup laptop, replace `localhost` with the Graphics PC's IP.

**3. Video settings** (Settings → Video): base 1920×1080, output 1920×1080, and the frame rate you chose in section 2 (30 or 25).

**4. Scene "Live":**
- **Capture source:**
  - *Blackmagic Device* for a DeckLink card.
  - *Video Capture Device* for USB capture: ATEM Mini USB, Magewell, Elgato.
  - Set 1920×1080 at the frame rate from section 2. Deinterlacing off.
- **Browser Source**, named "ASL overlay":
  - URL: the overlay URL from step 2.
  - Width 1920, height 1080, custom frame rate 30 (or 25).
  - **Shutdown source when not visible: OFF.**
  - **Refresh browser when scene becomes active: OFF.**
  - Leave Custom CSS empty. The page is already transparent.
  - Put it at the top of the source list, above the capture.

**5. Scene "Break":**
- A holding slate image with the ASL / Abacus artwork.
- The **same** overlay source, added with *Add Existing* rather than as a new Browser Source. One copy keeps the flashes and cards in step and saves CPU.

**6. Optional split layers.** To fade layers separately, add more Browser Sources with `&layers=…`, for example:
- `overlay.html?layers=scorebug,flash`
- `overlay.html?layers=cards,ticker,brand`

Add `&sample=1` (sample data) or `&preview=<scene>` only for design checks. Never use either on air.

**7. Output** (Settings → Output → Output Mode: Advanced → Streaming):

| Setting | Value |
|---|---|
| Encoder | NVIDIA NVENC H.264 or QuickSync H.264 if the PC has them, otherwise x264 at preset **veryfast** |
| Rate control | **CBR** |
| Bitrate | **9,000–14,000 Kbps** at 1080p30, no more than about **60% of the measured sustained upload** (see section 6) |
| Keyframe interval | **2 s** (never more than 4) |
| Profile | high |
| Audio | AAC, **128 kbps**. Set Settings → Audio → Sample Rate to **44.1 kHz**. |

**8. Stream** (Settings → Stream): service **YouTube - RTMPS**. Either use **Connect Account**, or choose **Use Stream Key** and paste the key from YouTube Live Control Room.

**9. Recording.** Record locally while streaming, as MKV or Hybrid MP4; both survive a crash. Use it for highlights and as an archive if the stream fails.

**10. Audio sync.** The commentary and PA normally ride embedded on the ATEM programme, so no offset is needed. If audio comes in separately and runs ahead of the picture, set a delay under Edit → Advanced Audio Properties → Sync Offset (ms).

**11. Monitoring.** Open View → Docks → **Stats** and watch for dropped frames: network, rendering and encoding.

**12. Lawn screens.** Right-click the programme preview → **Fullscreen Projector (Program)** → choose the second HDMI output, then run it to the TVs over an HDMI-over-Cat6 (HDBaseT) extender. The alternative is to show scores without the video. Open `http://<graphics-pc>:9090/asl-cricket/screens/rotate?show=score,table,fixtures,leaders&kiosk=1` (or `…/asl-cricket/graphics/bigscreen.html`) in a browser on a mini-PC or smart TV on the LAN. Neither needs a sign-in.

Don't feed the lawn screens from YouTube: its delay puts the screens 10–30 s behind the field.

---

## 5. Getting to YouTube and other platforms

**In YouTube Live Control Room** (ASL channel, at least a day ahead):

1. **Create → Go live → Stream**, and schedule the event with its title, description and thumbnail. Comms decides public or unlisted. Create a second, **unlisted** test event for the dry run.
2. **Stream settings:**
   - Create a stream key for ASL 2027.
   - Choose **Low latency**, so the stream stays close to the live score. Ultra-low latency is more fragile on a bonded mobile link.
   - Turn **DVR on**, so viewers can rewind a wicket.
3. **Backup:** Control Room shows a **primary** and a **backup** server URL for the key.
   - The Graphics PC uses the primary URL.
   - The backup laptop uses the backup URL with the **same key**.
   - Use identical resolution, frame rate and codec on both machines.
4. Watch **Stream health** in Control Room all day.

**Stream key handling.**
- Keep the key in the password manager, never in screenshots, chats or the run sheet.
- If it leaks, reset it in Control Room and paste the new one into both OBS installs.

**Streaming to more than one platform:**

| Option | How | Cost to venue upload | When to use |
|---|---|---|---|
| obs-multi-rtmp plugin (sorayuki) | OBS sends separate streams to YouTube and the others | **One full stream per destination** (2 platforms ≈ 2× upload) | Only with plenty of upload, such as a fibre line |
| Cloud relay with MediaMTX | OBS sends **one** stream to a small cloud VM, and MediaMTX copies it to every platform without re-encoding | One stream | The best fit for a bonded mobile link |
| Paid restream service | Same idea as the relay, run by a vendor | One stream | If nobody wants to run a VM |

Sample MediaMTX set-up. Only the changed part of `mediamtx.yml` is shown; the keys are placeholders.

```yaml
paths:
  asl:
    # Fan the incoming stream out to each platform without re-encoding.
    runOnReady: >
      ffmpeg -hide_banner -i rtmp://127.0.0.1:1935/asl
      -c copy -f flv rtmps://a.rtmps.youtube.com/live2/<YOUTUBE_STREAM_KEY>
      -c copy -f flv <SECOND_PLATFORM_RTMP_URL>/<SECOND_PLATFORM_KEY>
    runOnReadyRestart: yes
```

- **Sending to the relay:** in OBS, set Stream → Service **Custom**, server `rtmp://<relay-ip>:1935`, stream key `asl`.
- **Lock it down:** set a publish user and password in MediaMTX (`authInternalUsers`) and open only port 1935 on the VM.
- **Keep the backup direct:** the relay is one more hop and one more point of failure, so the backup laptop still streams straight to YouTube's backup ingest.

---

## 6. Bandwidth and failover

YouTube's recommended and minimum video bitrates for H.264:

| Format | Recommended | Minimum |
|---|---|---|
| 720p30 / 720p60 | 8 Mbps | 3 Mbps |
| **1080p30** | **14 Mbps** | **5 Mbps** |
| 1080p60 | 17 Mbps | 6 Mbps |
| 1080p30 in AV1 or HEVC | 10 Mbps | 4 Mbps |

The 25 fps formats sit under the 30 fps row. YouTube's RTMP and RTMPS ingest takes H.264. SRT isn't on YouTube's ingest protocol list, so don't plan on SRT to YouTube. SRT is fine inside the venue or to our own relay.

**Sizing the stream:**

| Measured sustained upload on the bonded link | Stream at |
|---|---|
| 20 Mbps or more | 1080p30 at about 12 Mbps |
| About 15 Mbps | 1080p30 at about 9 Mbps |
| Under about 9 Mbps | 720p30 at 5–6 Mbps |

- Keep guest Wi-Fi off the stream line completely.
- **Test every SIM** on site a week before, at the same time of day as the matches and the final (evening). Test them all together and individually.

**When the primary drops.** YouTube switches to the backup ingest by itself as long as the backup laptop is streaming, and viewers see a short stall rather than an ended stream. Keep the backup streaming **all day**, not only when trouble starts. Meanwhile:
- check the bonding router's status page and the SIMs;
- keep OBS recording;
- restart the primary stream once the link is back.

**If the Graphics PC itself fails.** The backup laptop keeps streaming pictures, but the score graphics freeze because the app runs on the Graphics PC. Restart the PC and run `npm start`. NodeCG saves the scoring data to disk after every entry, so the score carries on from where it stopped; the `backups` folder holds timestamped copies as well. This is why the Graphics PC is on the UPS.

---

## 7. Running the graphics on match day

**Who does what:**

| Role | Where | Job |
|---|---|---|
| Scorer | Laptop or tablet with a keyboard in the PCR, with a clear view of the square, next to the official scorer | Signs in as `scorer`. Enters every ball in the **Scorer** panel. Keys: 0–7 runs (4 and 6 are boundaries); W wide, N no-ball, B bye, L leg-bye (press the extra, then the runs); R then 4 for an all-run four; X wicket (then numbered choices); S swap strike; U or Ctrl+Z undo. Picks the new batter and the next bowler with keys 1–9 when asked. A double press within a third of a second is ignored, and two devices can't record the same ball twice. |
| Graphics operator | Graphics PC, **On air** panel | Signs in as `presenter`. Shows and hides lower thirds and full-frame cards on the director's call, and runs the ticker queue. The look is set before the day in **Design studio** by the editor (Comms and design). |
| Production director | ATEM | Calls shots and graphics. Says when a card can go up, for example after a wicket replay. |
| Stream engineer (vendor) | OBS, Control Room, bonding router | Watches dropped frames, stream health and SIM status, and keeps the backup streaming. |

**Before the day (dry run, T−7):**
- Signed in as `editor`, load all 8 squads, team colours and short names in **Teams & players**.
- In NodeCG's **Assets** tab, upload logos, player photos, the ASL / Abacus marks and any custom fonts. Use only Abacus branding.
- Check the 15 fixtures and the rules in **Matches**: 4 overs for the group games and semis, 5 overs for the final.
- Score one full practice match ball by ball and stream it to the unlisted test event.
- Agree with the Tournament role how a tie is settled, and practise it. When a match ties, the Scorer offers **Start a super over** or **Accept the tie** (group matches, 1 point each).
- Take a JSON backup in **Backup & settings** (Tournament workspace). Take another at lunch and after the final. The app also writes one to the `backups` folder every 2 minutes while scoring and at every innings break.

**10-minute pre-match checklist:**

1. The overlay is loaded in OBS on **both** the Graphics PC and the backup laptop, and both show the same thing.
2. Neither overlay URL contains `preview=` or `sample=`.
3. In **Matches**: the right fixture is **set live**; toss winner and decision are in; both playing XIs are locked; the openers and the opening bowler are chosen.
4. Show the match intro and toss cards from **On air** and check the names and logos.
5. Check the flashes on a practice match, not the real fixture: **Matches → + New match**, go live with it, score a FOUR, a SIX and a WICKET with the overlay hidden in OBS's program (watch OBS's preview), then go live with the real fixture again.
6. The brand bug is on and the ticker has the right text.
7. The tablet is connected (the score updates on the Graphics PC within a second), charged and on its charger.

**Between matches:**
- Show the **Points table** card (with NRR) from **On air**, then the **Coming up** card. Press **Fill knockouts from the table** in Matches once both groups are complete.
- Run the ticker with fan-zone notes, for example: Predict the Final closes 18:30, Crowd Catch, kids' zone times.
- **Never show prize values** on the ticker or any card (last year's lesson).

**The final (5 overs):**
- Set the overs to 5 in **Matches** before the walk-out.
- Show the intro and toss cards during the walk-out and toss.
- Keep the scorebug on throughout and use player lower thirds at the start of each spell.

**Awards:**
- **Result** card, then the **summary** card.
- The **Player of the Match** lower third when that name is called.
- Hide the scorebug before the Chairman's address and keep the screen clean for the whole address.

---

## 8. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Overlay is blank in OBS | Wrong URL, app not running, or port blocked | Copy the URL again from **Backup & settings**. Check that `npm start` is running. On the backup laptop, use the Graphics PC's IP. On the Graphics PC, allow inbound TCP 9090 on the Private profile: `New-NetFirewallRule -DisplayName "ASL overlay 9090" -Direction Inbound -Protocol TCP -LocalPort 9090 -Action Allow -Profile Private` |
| Overlay shows an old score and doesn't move | The NodeCG server stopped, or the PC slept | Restart with `npm start`; the score carries on from disk. Turn off sleep and USB power-saving on the Graphics PC. |
| Score and flashes appear a second or two after the scorer's key | That's the air delay, on purpose | Change it in the Scorer's top bar (0–5 s). **Hold air** freezes the graphics during a review; **Send now** pushes the latest score at once. |
| A flash doesn't appear | Flashes are switched off | Check **4 / 6 / W flashes** in On air and the Flashes section of Design studio. Refreshing the overlay never replays an old flash, by design. |
| Scorer tablet can't connect | Different network, or the Windows firewall | Put the tablet on the PCR Wi-Fi or LAN, not guest Wi-Fi. Browse to `http://<graphics-pc-ip>:9090`. Check the firewall rule above. |
| Wrong ball entered | Mis-key | Last ball: press **Undo** (U or Ctrl+Z), then enter the right one. An older ball: use **Edit**, **+** (insert a missed ball) or **×** in the Scorer's ball log; strike, overs, figures and the result after it are recalculated. If the change wouldn't add up, nothing is changed. **+** takes a missed wide or no-ball anywhere, but a missed legal ball only in the over still being bowled: a finished over already has its 6. |
| Stream stutters or buffers | Upload can't hold the bitrate, or the encoder is overloaded | Check the Stats dock. Network drops mean lower the bitrate by 2–3 Mbps, or drop to 720p30. Encoding lag means switch to NVENC or QuickSync, or use a faster x264 preset. |
| Black input on the ATEM | A camera is on a different format | Set the camera to the agreed format (1080p30 or 1080p25). |
| Picture flickers under the floodlights | Shutter doesn't match 50 Hz lighting | Set the shutter to 1/50 or 1/100, or move everything to 1080p25. |

---

## 9. Sources

- [YouTube Help: choose live encoder settings, bitrates and resolutions](https://support.google.com/youtube/answer/2853702?hl=en): bitrate table, keyframes, CBR, audio.
- [YouTube Live Streaming API: ingestion protocol comparison](https://developers.google.com/youtube/v3/live/guides/ingestion-protocol-comparison): RTMP, RTMPS, HLS and DASH; SRT is not listed.
- [YouTube Live Streaming API: delivering live content via RTMPS](https://developers.google.com/youtube/v3/live/guides/rtmps-ingestion)
- [NodeCG](https://github.com/nodecg/nodecg): MIT, about 1.3k stars. The framework this app is built on.
- [OBS Studio](https://github.com/obsproject/obs-studio): GPL-2.0, about 80.5k stars.
- [obs-websocket](https://github.com/obsproject/obs-websocket): about 4.4k stars, built into OBS 28 and later.
- [MediaMTX](https://github.com/bluenviron/mediamtx): MIT, about 20.8k stars. SRT/RTMP/WebRTC relay and restream.
- [obs-multi-rtmp](https://github.com/sorayuki/obs-multi-rtmp): GPL-2.0, about 5.2k stars.
- [DistroAV](https://github.com/DistroAV/DistroAV): GPL-2.0, about 4.6k stars. NDI for OBS.
- Considered but not used:
  - [CasparCG Server](https://github.com/CasparCG/server): GPL-3.0, about 1.1k stars.
  - [SPX-GC](https://github.com/TuomoKu/SPX-GC): MIT, 441 stars.
  - Cricket-specific overlay repos, for example [BridestoweBelstoneCC/Cricket-Live-Stream](https://github.com/BridestoweBelstoneCC/Cricket-Live-Stream): GPL-3.0, 3 stars, tied to NV Play and PCS Pro. The ones found had 0–3 stars, too little use to build on.

Star counts were checked on 5 December 2026.
