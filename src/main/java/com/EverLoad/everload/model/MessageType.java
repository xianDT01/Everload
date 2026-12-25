package com.everload.everload.model;

public enum MessageType {
    TEXT,
    YOUTUBE_SHARE,
    BUZZ,
    STICKER,
    /** An invitation: videoId holds the listening room, content its name. */
    ROOM
}
