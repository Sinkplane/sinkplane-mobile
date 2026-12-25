# TestFlight: "What to Test"

Paste into App Store Connect › TestFlight › the build › Test Details. Update per build.

## 1.0.2

```
New in this build: add videos to Sinkplane TV's play queue from your phone.

Please try:
1. Open the latest Sinkplane TV on the same Wi-Fi, signed in. On the phone, long-press a video in Videos or History: next to "Play on <your TV>" there's now "Add to queue on <your TV>".
2. Add a few videos. Each goes to the end of the TV's play queue and nothing starts by itself; the TV plays them from its Play Queue button, or after the video it's playing now.
3. If the TV can't load a video (for example one your TV's account can't watch), the phone says so. A TV running an older Sinkplane TV only offers "Play on".

Known gaps:
- New-post notifications still arrive while the app is open, or from a background check about every 15 minutes.

Found a bug? Take a screenshot in the app and TestFlight will offer to send it with a comment, or file it at https://github.com/Sinkplane/sinkplane-mobile/issues (please leave out your password and session token).
```

## 1.0.1

```
New in this build: a play queue, and Sinkplane TV on your Wi-Fi.

Please try:
1. Play queue: long-press a video and choose Add to queue. With nothing playing it starts in the mini player while you keep browsing. Add a few more, then open the Queue tab to see what's up next. Long-press a row there to move or remove it.
2. When a video ends, the next queued one plays by itself, in the mini player or on the video page. The mini player's skip button plays the next one now.
3. Lock the phone or go to the Home Screen with videos queued: the next one should still start when the current one ends.
4. Offline library: if you turned on offline support, its videos can be queued too (downloaded ones play without a connection).
5. Sinkplane TV: with the Sinkplane TV app open on the same Wi-Fi, the phone offers to sign the TV in, and long-pressing a video offers "Play on <your TV>". iOS asks for local network access the first time; allow it.

Known gaps:
- New-post notifications still arrive while the app is open, or from a background check about every 15 minutes.

Found a bug? Take a screenshot in the app and TestFlight will offer to send it with a comment, or file it at https://github.com/Sinkplane/sinkplane-mobile/issues (please leave out your password and session token).
```

## First build

```
Thanks for testing Sinkplane! You'll need a Floatplane account with an active subscription.

Please try:
1. Sign in with your Floatplane username and password (and your 2FA code if you use one). The "verify you are human" check usually passes on its own.
2. Videos: scroll the feed, switch channels, change the sort order, pull to refresh.
3. Playing a video: double-tap left/right to skip 15s, press and hold for 2× speed, try the speed menu, rotate the phone for fullscreen, seek with the bar.
4. Leave a video halfway and reopen it: it should resume where you stopped (also from the History tab).
5. Tap the down arrow in the player: the video keeps playing in the mini player. Drag it to another corner, tap it to go back.
6. Lock the phone or go to the Home Screen while a video plays: it should keep playing (picture-in-picture or audio).
7. Live tab: open a creator who is live.
8. Settings: switch the theme, turn on notifications, download a video, then turn on Airplane Mode and play it from the Videos tab.
9. On iPad: rotate it, and check the grid layouts.

Known gaps:
- New-post notifications arrive while the app is open, or from a background check about every 15 minutes (iOS decides when). They're not instant push notifications.

Found a bug? Take a screenshot in the app and TestFlight will offer to send it with a comment, or file it at https://github.com/Sinkplane/sinkplane-mobile/issues (please leave out your password and session token).
```
