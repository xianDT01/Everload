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

## Discover and YouTube Music

The two pages do different jobs. Discover answers "what is playing": Community, Around the
world and New. YouTube Music is the search of the public catalogue, with recent songs and
genres as its start page.

Artists, albums and playlists use one shared view (`app-yt-detail`). It opens inside the page
that was in use, through the `artist`, `album` or `playlist` query param, so browser back,
reload and shared links work and the list behind keeps its position. Searches (`q`) and genres
(`mood`) are in the address too. Older `/modern/ytmusic?playlist=…` links keep working.

YouTube Music is always queried in English because the parsers depend on it; the fixed words
it returns are translated by the `ytLabel` pipe (`YTLABEL.*` keys) and unknown ones are shown
as received.

## World

`GET /api/ytmusic/discover/regional?country=ES` requests public YouTube Music
charts for an ISO country code (`ZZ` means global). Responses are cached per
country using the existing YouTube Music cache configuration (ten minutes by
default). The browser remembers the selected country.

The interface presents the categories actually returned by the source, such as
music-video chart playlists and popular artists. The numbered songs are the first chart
playlist of the country, in the order that playlist gives them, under its own name.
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
