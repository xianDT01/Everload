package com.everload.everload.repository;

import com.everload.everload.model.PersonalChatSticker;
import com.everload.everload.dto.PersonalStickerDto;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.util.List;
import java.util.Optional;

public interface PersonalChatStickerRepository extends JpaRepository<PersonalChatSticker, String> {
    Optional<PersonalChatSticker> findByDigest(String digest);

    @Query("select new com.everload.everload.dto.PersonalStickerDto(s.id, s.label, concat('/api/chat/stickers/media/', s.id)) " +
           "from PersonalChatSticker s join s.collectors u where u = :user order by s.label, s.id")
    List<PersonalStickerDto> collection(@Param("user") Long user);

    @Query("select count(s) from PersonalChatSticker s join s.collectors u where u = :user")
    long collectionSize(@Param("user") Long user);

    @Query("select count(s) > 0 from PersonalChatSticker s join s.collectors u where s.id = :id and u = :user")
    boolean collected(@Param("id") String id, @Param("user") Long user);
}
