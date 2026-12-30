package com.everload.everload.repository;

import com.everload.everload.model.MixTaste;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

public interface MixTasteRepository extends JpaRepository<MixTaste, Long> {
    List<MixTaste> findByUserIdOrderByChangedAt(Long userId);
    Optional<MixTaste> findByUserIdAndPairHash(Long userId, String pairHash);
    /** First the pairs without any liked mix, from the oldest one. */
    @Query("select t from MixTaste t where t.userId = :userId order by case when t.taste like '%\"liked\":[{%' then 1 else 0 end, t.changedAt")
    List<MixTaste> leastUseful(Long userId, Pageable page);
    long countByUserId(Long userId);
}
