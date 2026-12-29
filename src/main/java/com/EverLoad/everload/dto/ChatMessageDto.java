package com.everload.everload.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ChatMessageDto {
    private Long id;
    private Long groupId;
    private String senderUsername;
    private String senderAvatarUrl;
    private String content;
    private String messageType;
    private String videoId;
    private String videoTitle;
    private String thumbnailUrl;
    private String channelTitle;
    private Integer durationSeconds;
    private LocalDateTime sentAt;
    private boolean edited;
    private Long replyToId;
    private String replyToContent;
    private String replyToSender;
    private List<ChatReactionDto> reactions;
}