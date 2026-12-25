# Chat and floating player

The standalone `/chat` page uses a graphite layout with conversation filters,
profile navigation and a low-contrast music background. The Windows XP Messenger
embeds the same chat with `embedded=true` and retains its existing appearance.

Standalone private-chat, group-creation, group-information and confirmation
dialogs share `chat-dialog.css`. Child dialogs opt in with `modern=true`, so
the embedded Messenger keeps its previous palette. Dialogs trap and restore
keyboard focus, support Escape and keep long forms/member lists scrollable
without losing the header or footer on small screens.

## Emojis And Stickers

The composer shares one expression picker between standalone chat and XP
Messenger. The 418 emojis are grouped into eight categories, searchable by name or
character, with 24 deduplicated recent choices stored locally per username.
The picker respects reduced motion and adapts to narrow screens and XP colors.
Its standalone deferred host loads the picker and emoji catalog only on demand;
they do not increase the initial player bundle with the whole catalog.

EverLoad Mixtape contains 16 original, bundled SVG stickers. No remote sticker
service, tracking, upload endpoint or external image URL is needed. A message
uses `messageType=STICKER` and its catalog ID in `content`; the backend validates
the ID against `ChatStickers`. The frontend only resolves known IDs to bundled
assets, with an unavailable fallback. Replies, sidebar previews, notifications
and existing announcement moderation recognize stickers. Sending one preserves
the text draft; failure preserves the picker and reply for retry.

The idempotent H2 enum initializer adds `STICKER` to older databases without
removing existing message types or records. Deploy the backend and frontend
together; old frontend bundles do not render stickers as images.

Modern's volume and progress handles use the same percentage as their fill,
rather than a fixed right-edge decoration. Native range inputs retain mouse,
touch and keyboard behavior, with a visible keyboard-focus indicator.

The floating player is another view of `MusicService.mainPlayer`, not a separate
playback engine. Clicking its summary expands controls; Escape or an outside
click collapses them. It appears only when a track exists. Other routes retain
their existing mini/full/Modern player presentation.

The island overlays the existing page without reserving vertical space
(`--floating-player-clearance` stays zero). Chat and profile retain their
integrated header placement. On small screens other pages default to the
bottom edge to leave navigation accessible. Its drag handle supports pointer,
touch and arrow-key movement. A lock pins its position; the expanded player
offers a reset button. Position and lock are browser-local preferences, not
account data. Positions are clamped on resize and expansion to stay reachable.

## Account Settings

`/profile` offers playback, account, privacy and security sections. The playback
section previews the island and existing bar without applying draft changes.
Saving persists `floatingPlayerStyle` (`island` or `bar`) in the user profile;
the frontend loads it at sign-in and resets it on account changes or logout.
An unset preference preserves the previous defaults (island in chat, bar on
other ordinary pages). Modern, Windows and DJ retain their own players.

The nullable user column is added by the existing Hibernate schema-update
configuration; it does not rewrite established profile preferences.

## Generated Asset

- File: `everload-front/src/assets/images/chat-music-texture.png`
- Tool: built-in image generation.
- Prompt: "Create a square seamless repeating monochrome music doodle wallpaper tile for a dark chat interface. Thin precise hand-drawn outlines of headphones, vinyl records, cassette tapes, music notes and tiny sound waves, spaced apart with lots of breathing room, no text, no letters, no logos. Flat charcoal #191b1d background with subtle graphite #2b2e30 lines, extremely low contrast, no gradients, no glow, no 3D, no shadows, no color. All shapes roughly same small size, varied rotations, seamless tile, refined understated UI texture. 1024x1024."
# Personal sticker collections

Collection management and image conversion remain in the on-demand picker chunk.
The initial bundle adds about 1.5 KiB for message rendering and the save action;
its hard budget moves from 1.55 to 1.56 MiB, with the warning budget unchanged.

Stickers live in per-user packs (`chat_sticker_packs`, ordered items in
`chat_sticker_pack_items`); a sticker is in at most one pack per user, and stickers
outside any pack are "loose". Users can create, rename, reorder and remove packs and
move stickers between them. Recents are kept per account in localStorage. Removing a
sticker or pack does not erase it from message history. Standard chat and XP
Messenger use the same picker and APIs.

A pack has a `shared` flag. When it is on, whoever receives one of its stickers can
save the whole pack. Packs imported whole start shared; packs made from the user's own
files start private.

A sticker may carry sound. Its ID then starts with `sounds-` instead of `custom-`, so
messages need no extra field, and `/media/{id}/sound` serves the audio with byte
ranges. Sound never plays by itself: the recipient presses the sticker.

Supported imports, all converted in the browser (`sticker-media.ts`):

- PNG, JPEG, WebP and GIF. Animated WebP and small GIFs are kept as they are; other
  animations become animated WebP where the browser can decode them, else a still.
- MP4, WebM or MOV video: the first 10 seconds become an animated WebP plus sound.
  Safari cannot write WebP and keeps the first frame with the sound.
- An audio file chosen with an image: paired by file name, or directly when there is
  one of each. Sound can also be added to an existing sticker.
- `.wastickers` and `.zip` packs (`sticker-import.ts`), up to 200 stickers.

Telegram TGS files are not accepted; no Telegram token, third-party download service
or server-side URL fetching is involved.

Whole packs can be imported from a Signal link (`signal.art/addstickers`, up to 200
stickers). The user's browser downloads the pack from Signal's public CDN, verifies
and decrypts it with the key in the link, then uploads each image through the normal
endpoint with the same checks. The key is never sent anywhere. This needs HTTPS (or
localhost) because it uses Web Crypto. SigStick pages are behind a bot challenge and
cannot be read; the picker says so and asks for the Signal link instead.

Limits: still images and GIF 256 KiB, animated WebP 512 KiB, 512px per side; GIF up to
120 frames and 16,777,216 cumulative pixels; WebP up to 150 frames. Sound is mono
16-bit PCM WAV up to 24 kHz and 10 seconds. The server checks real content regardless
of extension or MIME type: PNG/JPEG are re-encoded, WebP and WAV containers are parsed
and rebuilt without metadata. Import work is serialized. Accounts hold 500 stickers and
50 packs; an instance holds 3,000 unique assets, 500 of them with sound. Identical
content is deduplicated.

Assets and collector memberships live in H2 (`personal_chat_stickers` and
`chat_sticker_collectors`) and are included in existing database backups. List
queries select metadata only, never every image blob. Imports, collection lists,
removal and saving require authentication. Sending requires collection ownership
and normal conversation send permissions; saving a received sticker checks current
membership of its source conversation. Media use opaque UUID URLs with no listing,
matching the avatar sharing model: anyone with the exact URL can view the image.
They must not contain confidential material. SVG uploads and external URLs are not
accepted; responses have an explicit PNG/GIF/WebP/WAV content type and `nosniff`.
