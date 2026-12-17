package com.everload.everload.service;

import com.everload.everload.dto.PersonalStickerDto;
import com.everload.everload.model.*;
import com.everload.everload.repository.*;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;
import java.io.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.function.Supplier;

@Service
@RequiredArgsConstructor
public class PersonalStickersService {
    private final PersonalChatStickerRepository stickers;
    private final ChatMessageRepository messages;
    private final GroupMemberRepository members;
    private final TransactionTemplate transactions;
    public static final int MAX_BYTES = 262144;
    private static final int MAX_COLLECTION = 200;
    private static final int MAX_ASSETS = 1000;

    public List<PersonalStickerDto> list(User user) { return stickers.collection(user.getId()); }

    public synchronized PersonalStickerDto upload(User user, MultipartFile file, String label) {
        if (file.isEmpty() || file.getSize() > MAX_BYTES) throw invalid("STICKER_SIZE");
        byte[] image;
        String type;
        try {
            byte[] input = file.getBytes();
            // Read dimensions before decoding; bound animated GIF work as well as file size.
            try (ImageInputStream stream = ImageIO.createImageInputStream(new ByteArrayInputStream(input))) {
                Iterator<ImageReader> readers = ImageIO.getImageReaders(stream);
                if (!readers.hasNext()) throw invalid("STICKER_FORMAT");
                ImageReader reader = readers.next();
                try {
                    reader.setInput(stream);
                    String format = reader.getFormatName().toLowerCase(Locale.ROOT);
                    if (!Set.of("png", "gif", "jpeg", "jpg").contains(format)) throw invalid("STICKER_FORMAT");
                    int frames = reader.getNumImages(true);
                    if (frames < 1 || frames > 120) throw invalid("STICKER_DIMENSIONS");
                    long pixels = 0;
                    for (int i = 0; i < frames; i++) {
                        int w = reader.getWidth(i), h = reader.getHeight(i);
                        pixels += (long) w * h;
                        if (w < 1 || h < 1 || w > 512 || h > 512 || pixels > 16777216) throw invalid("STICKER_DIMENSIONS");
                    }
                    if (format.equals("gif")) {
                        int screenWidth = (input[6] & 255) | ((input[7] & 255) << 8);
                        int screenHeight = (input[8] & 255) | ((input[9] & 255) << 8);
                        if (screenWidth < 1 || screenHeight < 1 || screenWidth > 512 || screenHeight > 512) throw invalid("STICKER_DIMENSIONS");
                        // Fully decode the bounded frames so corrupt animations never enter storage.
                        for (int i = 0; i < frames; i++) reader.read(i);
                        image = input;
                        type = "image/gif";
                    } else {
                        ByteArrayOutputStream output = new ByteArrayOutputStream();
                        ImageIO.write(reader.read(0), "png", output);
                        image = output.toByteArray();
                        type = "image/png";
                    }
                } finally { reader.dispose(); }
            }
            if (image.length > MAX_BYTES) throw invalid("STICKER_SIZE");
            String digest = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(image));
            String clean = label == null ? "Sticker" : label.strip();
            if (clean.isBlank() || clean.length() > 80 || clean.chars().anyMatch(Character::isISOControl)) throw invalid("STICKER_LABEL");
            return mutate(() -> {
                PersonalChatSticker sticker = stickers.findByDigest(digest).orElse(null);
                if (sticker == null) {
                    if (stickers.count() >= MAX_ASSETS) throw new ResponseStatusException(HttpStatus.INSUFFICIENT_STORAGE, "STICKER_STORAGE_FULL");
                    sticker = new PersonalChatSticker();
                    sticker.setId("custom-" + UUID.randomUUID());
                    sticker.setLabel(clean);
                    sticker.setDigest(digest);
                    sticker.setImage(image);
                    sticker.setMediaType(type);
                }
                collect(user, sticker);
                return dto(stickers.save(sticker));
            });
        } catch (ResponseStatusException e) { throw e; }
        catch (IOException | java.security.NoSuchAlgorithmException | IndexOutOfBoundsException e) { throw invalid("STICKER_FORMAT"); }
    }

    public PersonalStickerDto saveReceived(User user, Long messageId) {
        return mutate(() -> {
            ChatMessage message = messages.findById(messageId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            if (!members.existsByGroupAndUser(message.getGroup(), user)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            if (message.getMessageType() != MessageType.STICKER) throw invalid("STICKER_FORMAT");
            PersonalChatSticker sticker = stickers.findById(message.getContent()).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            collect(user, sticker);
            return dto(stickers.save(sticker));
        });
    }

    public void remove(User user, String id) {
        mutate(() -> {
            stickers.findById(id).ifPresent(sticker -> {
                sticker.getCollectors().remove(user.getId());
                stickers.save(sticker);
            });
            // Keep the asset for message history, even after its last collector removes it.
            return true;
        });
    }

    private void collect(User user, PersonalChatSticker sticker) {
        if (sticker.getCollectors().contains(user.getId())) return;
        if (stickers.collectionSize(user.getId()) >= MAX_COLLECTION) throw invalid("STICKER_COLLECTION_FULL");
        sticker.getCollectors().add(user.getId());
    }

    // Commit inside the lock: concurrent uploads cannot bypass quotas or digest deduplication.
    private synchronized <T> T mutate(Supplier<T> operation) {
        return transactions.execute(status -> operation.get());
    }

    private PersonalStickerDto dto(PersonalChatSticker sticker) {
        return new PersonalStickerDto(sticker.getId(), sticker.getLabel(), "/api/chat/stickers/media/" + sticker.getId());
    }

    private ResponseStatusException invalid(String reason) { return new ResponseStatusException(HttpStatus.BAD_REQUEST, reason); }
}
