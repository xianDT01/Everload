# Modern: discovery

`/modern/discover` replaces the unused Flow view. Old `/modern/flow` links
redirect there. The existing player, queue and theme preferences are retained.

## Community

`GET /api/library/discovery?period=week|month|all` aggregates completed NAS
playback history. It does not include browser-local YouTube Music history.
Only currently available files are eligible. NAS access is required for results;
basic accounts receive empty lists.

Songs, artists and albums rank by total completed plays in the selected period,
including activity from a single listener. There is no minimum listener count
or per-listener contribution cap. Exact counts and listener identities are never
returned. Artist and album artwork references an available ranked song.
Artist cards give priority to saved artist
profile photos (including aliases), even without a published song; they do not
start new external image searches. This is aggregate discovery, not a formal
statistical anonymity guarantee. Historical results cover retained history.

## World

`GET /api/ytmusic/discover/regional?country=ES` requests public YouTube Music
charts for an ISO country code (`ZZ` means global). Responses are cached per
country using the existing YouTube Music cache configuration (ten minutes by
default). The browser remembers the selected country.

The interface presents the categories actually returned by the source, such as
music-video chart playlists and popular artists, without inventing song ranks.
Public provider responses can change or become unavailable. A failed refresh
keeps the previous in-session result and timestamp, with an error notice.

## Verification

Focused backend tests cover aggregation, single-listener results, play-based ranking,
artwork, unavailable files, authorization decisions, repository grouping,
regional request payloads and country-specific caching. Modern frontend tests
cover navigation, cancellation, periods, playback and country restoration.
Browser checks exercise normal login, real NAS audio, album playback, queue,
regional navigation, failure fallback and desktop/mobile layouts.

The local preview uses a separate H2 database and synthetic demonstration
accounts, audio and listening history. Those fixtures are not production data.
