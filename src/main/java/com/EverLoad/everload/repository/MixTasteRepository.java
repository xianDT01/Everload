package com.everload.everload.repository;

import com.everload.everload.model.MixTaste;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface MixTasteRepository extends JpaRepository<MixTaste, Long> {
    List<MixTaste> findByUserIdOrderByChangedAt(Long userId);
    Optional<MixTaste> findByUserIdAndPairHash(Long userId, String pairHash);
    Optional<MixTaste> findFirstByUserIdOrderByChangedAt(Long userId);
    long countByUserId(Long userId);
}
