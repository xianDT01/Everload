package com.everload.everload.repository;

import com.everload.everload.model.ChatReaction;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface ChatReactionRepository extends JpaRepository<ChatReaction, Long> {

    List<ChatReaction> findByMessageIdInOrderById(Collection<Long> messageIds);

    Optional<ChatReaction> findByMessageIdAndUserIdAndEmoji(Long messageId, Long userId, String emoji);

    void deleteByMessageId(Long messageId);

    void deleteByGroupId(Long groupId);
}
