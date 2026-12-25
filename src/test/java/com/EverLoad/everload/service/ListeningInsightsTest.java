package com.everload.everload.service;

import com.everload.everload.model.*;
import com.everload.everload.repository.*;
import org.hibernate.Session;
import org.hibernate.SessionFactory;
import org.hibernate.cfg.Configuration;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.jpa.repository.support.JpaRepositoryFactory;
import org.springframework.transaction.support.*;

import java.nio.file.*;
import java.time.*;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Year summary, automatic playlists and library care, with the real queries. */
class ListeningInsightsTest {
    private static SessionFactory factory;
    @TempDir Path root;
    private Session session;
    private User ana;
    private NasPath music;
    private PlaybackHistoryRepository history;
    private FavoriteTrackRepository favorites;
    private TrackMetadataCacheRepository library;
    private PlaylistTrackRepository playlistTracks;
    private NasPathRepository paths;
    private NasService nas;

    @BeforeAll static void database() {
        Configuration configuration = new Configuration();
        for (Class<?> entity : List.of(User.class, PlaybackHistory.class, FavoriteTrack.class, TrackMetadataCache.class, NasPath.class,
                Playlist.class, PlaylistTrack.class, PlaylistCollaborator.class)) configuration.addAnnotatedClass(entity);
        factory = configuration.setProperty("hibernate.connection.url", "jdbc:h2:mem:insights;DB_CLOSE_DELAY=-1")
                .setProperty("hibernate.connection.username", "sa").setProperty("hibernate.hbm2ddl.auto", "create-drop")
                .setPhysicalNamingStrategy(new org.hibernate.boot.model.naming.CamelCaseToUnderscoresNamingStrategy()).buildSessionFactory();
    }
    @AfterAll static void closeDatabase() { factory.close(); }

    @BeforeEach void open() {
        session = factory.openSession();
        session.beginTransaction();
        ana = person("ana");
        music = NasPath.builder().name("Música").path(root.toString()).build();
        session.persist(music);
        JpaRepositoryFactory repositories = new JpaRepositoryFactory(session);
        history = repositories.getRepository(PlaybackHistoryRepository.class);
        favorites = repositories.getRepository(FavoriteTrackRepository.class);
        library = repositories.getRepository(TrackMetadataCacheRepository.class);
        playlistTracks = repositories.getRepository(PlaylistTrackRepository.class);
        paths = repositories.getRepository(NasPathRepository.class);
        nas = new NasService(paths, favorites, history, library, playlistTracks, mock(ApplicationEventPublisher.class));
    }
    @AfterEach void rollback() { session.getTransaction().rollback(); session.close(); }

    private User person(String name) {
        User user = User.builder().username(name).email(name + "@example.test").password("unused").role(Role.NAS_USER).status(UserStatus.ACTIVE).build();
        session.persist(user);
        return user;
    }
    private void play(User user, String path, String artist, String album, long nasPathId, LocalDateTime at) {
        PlaybackHistory entry = PlaybackHistory.builder().user(user).trackPath(path).title(path).artist(artist).album(album)
                .nasPathId(nasPathId).durationSeconds(180).completed(true).build();
        session.persist(entry); session.flush();
        session.createMutationQuery("update PlaybackHistory h set h.playedAt = :at where h.id = :id").setParameter("at", at).setParameter("id", entry.getId()).executeUpdate();
    }
    private void song(String path, String title, String artist, int seconds, int bytes) throws Exception {
        Files.createDirectories(root.resolve(path).getParent());
        Files.write(root.resolve(path), new byte[bytes]);
        session.persist(TrackMetadataCache.builder().nasPathId(music.getId()).relativePath(path).title(title).artist(artist).duration(seconds).hasCover(false).build());
    }

    @Test void theYearCountsOnlyWhatThisPersonHeardInIt() {
        long nasId = music.getId();
        LocalDateTime march = LocalDateTime.of(2025, 3, 3, 23, 0); // A Monday.
        play(ana, "old", "Known", "", nasId, LocalDateTime.of(2024, 12, 31, 23, 59));
        play(ana, "a", "Known", "Disc", nasId, march); play(ana, "a", "KNOWN", "Disc", nasId, march.plusDays(1));
        play(ana, "video", "Fresh", null, -20, march.plusDays(2)); play(ana, "b", "", null, nasId, march.plusDays(2));
        play(ana, "a", "Known", "Disc", nasId, march.plusDays(9));
        play(person("bea"), "z", "Other", "", nasId, march);
        var recap = new ListeningRecapService(history).recap(ana, 2025);
        assertEquals(List.of(2025, 2024), recap.years());
        assertEquals(5, recap.plays()); assertEquals(15, recap.minutes());
        assertEquals(3, recap.songs()); assertEquals(2, recap.artists()); assertEquals(1, recap.newArtists());
        assertEquals("a", recap.topSongs().get(0).trackPath()); assertEquals(3, recap.topSongs().get(0).plays());
        assertEquals(3, recap.topArtists().get(0).plays()); assertEquals("Disc", recap.topAlbums().get(0).name());
        assertEquals(5, recap.months()[2]); assertEquals(5, recap.hours()[23]); assertEquals(3, recap.weekdays()[2]);
        assertEquals(3, recap.streak()); assertEquals(4, recap.activeDays());
        assertEquals(LocalDate.of(2025, 3, 5), recap.busiestDay().date()); assertEquals("a", recap.first().trackPath());
        assertEquals(2025, new ListeningRecapService(history).recap(ana, null).year());
        assertEquals(0, new ListeningRecapService(history).recap(ana, 2010).plays());
        assertTrue(history.findByUserOrderByPlayedAtDesc(ana, org.springframework.data.domain.PageRequest.of(0, 20)).stream().noneMatch(h -> h.getNasPathId() < 0));
    }

    @Test void playlistsWriteThemselves() throws Exception {
        long id = music.getId();
        LocalDateTime now = LocalDateTime.now();
        for (int i = 0; i < 10; i++) song("queen/" + i + ".mp3", "S" + i, "Queen", 100 + i * 10, 1);
        for (int i = 0; i < 6; i++) {
            for (int n = 0; n <= i; n++) play(ana, "queen/" + i + ".mp3", "Queen", "", id, now.minusDays(2));
            play(ana, "video" + i, "Clip", null, -20, now.minusDays(1));
        }
        play(ana, "gone.mp3", "Queen", "", id, now.minusDays(1));
        Map<String, AutoPlaylistService.AutoPlaylist> lists = new HashMap<>();
        new AutoPlaylistService(history, favorites, library, paths, nas).forUser(ana).forEach(list -> lists.put(list.id(), list));
        var most = lists.get("most").tracks();
        assertEquals("queen/5.mp3", most.get(0).trackPath());
        assertTrue(most.stream().anyMatch(track -> track.source().equals("ytmusic") && track.nasPathId() < 0));
        assertTrue(most.stream().noneMatch(track -> track.trackPath().equals("gone.mp3")));
        assertEquals(10, lists.get("new").tracks().size());
        assertFalse(lists.containsKey("unheard")); // Only four left: too short.
        assertEquals("Queen", lists.get("artist").detail());
        assertFalse(lists.containsKey("again"));
    }

    @Test void keepsTheBestCopyAndMovesWhatPointedToTheOthers() throws Exception {
        long id = music.getId();
        song("a/uno.mp3", "Canción", "Ánge", 200, 10); song("b/uno.flac", "CANCION!", "ange", 201, 5); song("b/uno.mp3", "Canción", "Ánge", 202, 30);
        song("c/live.mp3", "Canción", "Ánge", 260, 9); song("c/remix.mp3", "Canción (Remix)", "Ánge", 200, 9); song("c/x.mp3", null, "Ánge", 200, 9);
        User bea = person("bea");
        session.persist(FavoriteTrack.builder().user(ana).trackPath("a/uno.mp3").title("t").nasPathId(id).build());
        session.persist(FavoriteTrack.builder().user(bea).trackPath("a/uno.mp3").title("t").nasPathId(id).build());
        session.persist(FavoriteTrack.builder().user(bea).trackPath("b/uno.flac").title("t").nasPathId(id).build());
        play(ana, "a/uno.mp3", "x", "", id, LocalDateTime.now());
        Playlist both = Playlist.builder().user(ana).name("both").build(), one = Playlist.builder().user(ana).name("one").build();
        session.persist(both); session.persist(one);
        for (var entry : List.of(Map.entry(both, "a/uno.mp3"), Map.entry(both, "b/uno.flac"), Map.entry(one, "a/uno.mp3")))
            session.persist(PlaylistTrack.builder().playlist(entry.getKey()).trackPath(entry.getValue()).title("t").nasPathId(id).position(0).build());
        session.flush();
        NasTrashService trash = new NasTrashService(paths, nas, mock(ApplicationEventPublisher.class));
        LibraryCareService care = new LibraryCareService(library, favorites, history, playlistTracks, nas, trash, new TransactionTemplate() {
            @Override public <T> T execute(TransactionCallback<T> action) { return action.doInTransaction(null); }
        });

        var report = care.inspect(id);
        assertEquals(6, report.songs()); assertEquals(1, report.duplicates().size());
        assertEquals(List.of("b/uno.flac", "b/uno.mp3", "a/uno.mp3"), report.duplicates().get(0).stream().map(LibraryCareService.Song::path).toList());
        assertEquals(40, report.reclaimable()); assertEquals(1, report.totalUntagged()); assertEquals(6, report.totalWithoutCover());
        assertThrows(IllegalArgumentException.class, () -> care.keep(id, "b/uno.flac", List.of("c/remix.mp3"), "ana"));
        assertThrows(IllegalArgumentException.class, () -> care.keep(id, "b/uno.flac", List.of("b/uno.flac"), "ana"));

        assertEquals(1, care.keep(id, "b/uno.flac", List.of("a/uno.mp3"), "ana"));
        session.flush(); session.clear();
        assertFalse(Files.exists(root.resolve("a/uno.mp3")));
        assertEquals(1, trash.list().size());
        assertTrue(favorites.existsByUserAndTrackPathAndNasPathId(ana, "b/uno.flac", id));
        assertEquals(2, favorites.findByNasPathIdAndTrackPath(id, "b/uno.flac").size());
        assertEquals("b/uno.flac", history.findPlaysBetween(ana, LocalDateTime.now().minusDays(1), LocalDateTime.now().plusDays(1)).get(0)[0]);
        assertEquals(List.of("b/uno.flac", "b/uno.flac"), playlistTracks.findAll().stream().map(PlaylistTrack::getTrackPath).toList());
        assertEquals(2, care.inspect(id).duplicates().get(0).size());
    }
}
