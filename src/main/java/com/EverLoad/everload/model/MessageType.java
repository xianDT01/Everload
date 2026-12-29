package com.everload.everload.model;

public enum MessageType {
    TEXT,
    YOUTUBE_SHARE,
    BUZZ,
    STICKER,
    /** An invitation: videoId holds the listening room, content its name. */
    ROOM,
    /** A song: content holds its path, videoId its NAS folder or `ytmusic`/`youtube`, videoTitle and channelTitle its title and artist. */
    SONG
}
