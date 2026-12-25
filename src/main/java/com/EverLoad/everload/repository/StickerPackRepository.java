package com.everload.everload.repository;

import com.everload.everload.model.StickerPack;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;
import java.util.List;
import java.util.Optional;

public interface StickerPackRepository extends JpaRepository<StickerPack, Long> {
    @Query("select distinct p from StickerPack p left join fetch p.stickers where p.userId = :user order by p.sortOrder, p.id")
    List<StickerPack> library(@Param("user") Long user);

    @Query("select p from StickerPack p join p.stickers s where p.userId = :user and s = :sticker")
    Optional<StickerPack> containing(@Param("user") Long user, @Param("sticker") String sticker);

    Optional<StickerPack> findByIdAndUserId(Long id, Long userId);
}
