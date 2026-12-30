package com.everload.everload.repository;

import com.everload.everload.model.ChatGroup;
import com.everload.everload.model.ChatMessage;
import com.everload.everload.model.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

public interface ChatMessageRepository extends JpaRepository<ChatMessage, Long> {

    List<ChatMessage> findByGroupOrderBySentAtAscIdAsc(ChatGroup group);

    List<ChatMessage> findTop100ByGroupOrderBySentAtDescIdDesc(ChatGroup group);

    List<ChatMessage> findTop100ByGroupAndIdLessThanOrderByIdDesc(ChatGroup group, Long id);

    Optional<ChatMessage> findFirstByGroupOrderBySentAtDescIdDesc(ChatGroup group);

    long countByGroup(ChatGroup group);

    long countByGroupAndSenderNotAndSentAtAfter(ChatGroup group, User sender, LocalDateTime since);

    void deleteByGroup(ChatGroup group);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("update ChatMessage m set m.replyTo = null where m.replyTo.id = :messageId")
    void detachReplies(@Param("messageId") Long messageId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("update ChatMessage m set m.replyTo = null where m.replyTo.id in (select target.id from ChatMessage target where target.group.id = :groupId)")
    void detachRepliesToGroup(@Param("groupId") Long groupId);

    List<ChatMessage> findByGroupAndContentContainingIgnoreCaseOrderBySentAtDesc(ChatGroup group, String query);
}
