package com.everload.everload.repository;

import com.everload.everload.model.PersonalChatSticker;
import com.everload.everload.dto.PersonalStickerDto;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.util.List;
import java.util.Optional;

public interface PersonalChatStickerRepository extends JpaRepository<PersonalChatSticker, String> {
    Optional<PersonalChatSticker> findByDigest(String digest);

    @Query("select new com.everload.everload.dto.PersonalStickerDto(s.id, s.label, concat('/api/chat/stickers/media/', s.id)) " +
           "from PersonalChatSticker s join s.collectors u where u = :user order by s.label, s.id")
    List<PersonalStickerDto> collection(@Param("user") Long user);

    long countByIdStartingWith(String prefix);

    // Native writes: memberships change without loading every image.
    @Modifying(flushAutomatically = true)
    @Query(value = "insert into chat_sticker_collectors(sticker_id, user_id) select s.id, :user from personal_chat_stickers s " +
           "where s.id in (:ids) and not exists (select 1 from chat_sticker_collectors c where c.sticker_id = s.id and c.user_id = :user)", nativeQuery = true)
    int addAll(@Param("user") Long user, @Param("ids") List<String> ids);

    @Modifying(flushAutomatically = true)
    @Query(value = "delete from chat_sticker_collectors where user_id = :user and sticker_id in (:ids)", nativeQuery = true)
    int removeAll(@Param("user") Long user, @Param("ids") List<String> ids);

    @Query("select count(s) from PersonalChatSticker s join s.collectors u where u = :user")
    long collectionSize(@Param("user") Long user);

    @Query("select count(s) > 0 from PersonalChatSticker s join s.collectors u where s.id = :id and u = :user")
    boolean collected(@Param("id") String id, @Param("user") Long user);
}
