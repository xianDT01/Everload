package com.everload.everload.repository;

import com.everload.everload.model.Playlist;
import com.everload.everload.model.PlaylistTrack;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
public interface PlaylistTrackRepository extends JpaRepository<PlaylistTrack, Long> {
    int countByPlaylist(Playlist playlist);
    boolean existsByPlaylistAndTrackPathAndNasPathId(Playlist playlist, String trackPath, Long nasPathId);
    java.util.Optional<PlaylistTrack> findByPlaylistAndTrackPathAndNasPathId(Playlist playlist, String trackPath, Long nasPathId);
    java.util.Optional<PlaylistTrack> findByIdAndPlaylist(Long id, Playlist playlist);

    /** Playlists that already had the other copy do not need two. */
    @Modifying
    @Query("DELETE FROM PlaylistTrack pt WHERE pt.nasPathId = :nasPathId AND pt.trackPath = :from AND pt.source = 'nas' " +
            "AND pt.playlist.id IN (SELECT other.playlist.id FROM PlaylistTrack other WHERE other.nasPathId = :nasPathId AND other.trackPath = :to)")
    int removeWhereBoth(@Param("nasPathId") Long nasPathId, @Param("from") String from, @Param("to") String to);

    @Modifying
    @Query("UPDATE PlaylistTrack pt SET pt.trackPath = :to WHERE pt.nasPathId = :nasPathId AND pt.trackPath = :from AND pt.source = 'nas'")
    int moveTrack(@Param("nasPathId") Long nasPathId, @Param("from") String from, @Param("to") String to);

    @Modifying
    @Transactional
    @Query("UPDATE PlaylistTrack pt " +
            "SET pt.trackPath = CONCAT(:newPrefix, SUBSTRING(pt.trackPath, :cutLen + 1)) " +
            "WHERE pt.nasPathId = :nasPathId AND pt.source = 'nas' " +
            "AND (pt.trackPath = :exactOld OR pt.trackPath LIKE :likePrefix ESCAPE '!')")
    int renamePathPrefix(@Param("nasPathId") Long nasPathId,
                         @Param("exactOld") String exactOld,
                         @Param("likePrefix") String likePrefix,
                         @Param("cutLen") int cutLen,
                         @Param("newPrefix") String newPrefix);

    @Modifying
    @Transactional
    @Query("UPDATE PlaylistTrack pt SET pt.title = :title, pt.artist = :artist, pt.album = :album " +
            "WHERE pt.trackPath = :trackPath AND pt.nasPathId = :nasPathId AND pt.source = 'nas'")
    int updateMetadataByTrack(@Param("nasPathId") Long nasPathId,
                              @Param("trackPath") String trackPath,
                              @Param("title") String title,
                              @Param("artist") String artist,
                              @Param("album") String album);

    @Modifying
    @Transactional
    @Query("DELETE FROM PlaylistTrack pt WHERE pt.playlist = :playlist AND pt.trackPath = :trackPath AND pt.nasPathId = :nasPathId")
    int deleteByPlaylistAndTrackPathAndNasPathId(
            @Param("playlist") Playlist playlist,
            @Param("trackPath") String trackPath,
            @Param("nasPathId") Long nasPathId);
}
