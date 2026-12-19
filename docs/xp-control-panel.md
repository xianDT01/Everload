# XP Control Panel

Open from the desktop gear icon or Start menu. The property sheet is loaded on
demand; drafts preview in the actual desktop. Apply advances the committed
baseline, OK applies and closes, and Cancel or Escape restores the last applied
values and player geometry. Resets affect only the selected section. Restoring
desktop positions still uses the existing collision-aware viewport fitting.

Preferences are local to the browser and account, under
`everload.windows.account.<encoded username>`. They are not server-synced. Legacy
global wallpaper, icon position, sizing, skin and session-sound values serve as
fallbacks without being overwritten by signed-in users. Existing shortcuts and
dialogs write through the same account store. Saving the panel is one atomic
localStorage write; quota errors preserve the draft and the previous baseline.
Wallpaper bytes and positions are stored only once, not repeated in metadata.

The master sound switch gates desktop effects only, not the music player or OS
audio. Messenger message, sign-in and nudge sounds have separate switches. Muting
nudge audio does not suppress its visual effect. The saver never interrupts a
visible running Snake game, and stays off while this property sheet is open.

The initial bundle hard budget increases from 1.56 to 1.57 MiB for account storage
and desktop bindings. Panel markup, styles and drag handling stay in lazy chunks.
This does not change MiniSE memory settings or require backend/schema changes.
