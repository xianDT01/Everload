package com.everload.everload.repository;

import com.everload.everload.model.SongMixPoints;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface SongMixPointsRepository extends JpaRepository<SongMixPoints, Long> {
    Optional<SongMixPoints> findByNasPathIdAndRelativePath(Long nasPathId, String relativePath);
}
