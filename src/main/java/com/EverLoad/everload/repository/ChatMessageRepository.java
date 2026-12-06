package com.everload.everload.repository;

import com.everload.everload.model.ChatGroup;
import com.everload.everload.model.ChatMessage;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface ChatMessageRepository extends JpaRepository<ChatMessage, Long> {

    List<ChatMessage> findByGroupOrderBySentAtAsc(ChatGroup group);

    List<ChatMessage> findTop100ByGroupOrderBySentAtDesc(ChatGroup group);

    long countByGroup(ChatGroup group);

    void deleteByGroup(ChatGroup group);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("update ChatMessage m set m.replyTo = null where m.replyTo.id = :messageId")
    void detachReplies(@Param("messageId") Long messageId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("update ChatMessage m set m.replyTo = null where m.replyTo.id in (select target.id from ChatMessage target where target.group.id = :groupId)")
    void detachRepliesToGroup(@Param("groupId") Long groupId);

    List<ChatMessage> findByGroupAndContentContainingIgnoreCaseOrderBySentAtDesc(ChatGroup group, String query);
}
