package com.everload.everload.service;

import com.everload.everload.dto.PersonalStickerDto;
import com.everload.everload.dto.StickerPackDto;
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
    private final StickerPackRepository packs;
    public static final int MAX_BYTES = 262144;
    public static final int MAX_ANIMATED_BYTES = 524288;
    static final int MAX_COLLECTION = 500;
    private static final int MAX_PACKS = 50;
    private static final int MAX_ASSETS = 3000;
    private static final int MAX_SOUNDS = 500;

    public List<PersonalStickerDto> list(User user) { return stickers.collection(user.getId()); }

    public PersonalStickerDto upload(User user, MultipartFile file, String label) { return upload(user, file, label, null, null); }

    public synchronized PersonalStickerDto upload(User user, MultipartFile file, String label, MultipartFile soundFile, Long packId) {
        if (file.isEmpty() || file.getSize() > MAX_ANIMATED_BYTES) throw invalid("STICKER_SIZE");
        byte[] sound = readSound(soundFile);
        byte[] image;
        String type;
        try {
            byte[] input = file.getBytes();
            if (StickerMedia.isWebp(input)) {
                image = StickerMedia.webp(input);
                type = "image/webp";
            // Read dimensions before decoding; bound animated GIF work as well as file size.
            } else if (input.length > MAX_BYTES) {
                throw invalid("STICKER_SIZE");
            } else try (ImageInputStream stream = ImageIO.createImageInputStream(new ByteArrayInputStream(input))) {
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
                        int w = reader.getWidth(i);
                    int h = reader.getHeight(i);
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
            if (image.length > (type.equals("image/webp") ? MAX_ANIMATED_BYTES : MAX_BYTES)) throw invalid("STICKER_SIZE");
            String clean = label == null ? "Sticker" : label.strip();
            if (clean.isBlank() || clean.length() > 80 || clean.chars().anyMatch(Character::isISOControl)) throw invalid("STICKER_LABEL");
            return mutate(() -> {
                StickerPack pack = packId == null ? null : pack(user, packId);
                PersonalChatSticker sticker = asset(image, type, sound, clean);
                collect(user, sticker);
                if (pack != null) move(user, sticker.getId(), pack);
                return dto(sticker);
            });
        } catch (ResponseStatusException e) { throw e; }
        catch (IllegalArgumentException e) { throw invalid(e.getMessage() != null && e.getMessage().startsWith("STICKER_") ? e.getMessage() : "STICKER_FORMAT"); }
        catch (IOException | IndexOutOfBoundsException e) { throw invalid("STICKER_FORMAT"); }
    }

    public PersonalStickerDto saveReceived(User user, Long messageId) {
        return mutate(() -> {
            ChatMessage message = messages.findById(messageId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            if (!members.existsByGroupAndUser(message.getGroup(), user)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            if (message.getMessageType() != MessageType.STICKER) throw invalid("STICKER_FORMAT");
            PersonalChatSticker sticker = stickers.findById(message.getContent()).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            collect(user, sticker);
            return dto(sticker);
        });
    }

    /** The sender's pack behind a received sticker, if the sender lets it be copied and something is new. */
    public Optional<StickerPackDto.Offer> offer(User user, Long messageId) {
        return Optional.ofNullable(mutate(() -> sharedPack(user, messageId)
                .filter(pack -> pack.getStickers().stream().anyMatch(id -> !stickers.collected(id, user.getId())))
                .map(pack -> new StickerPackDto.Offer(pack.getName(), pack.getStickers().size())).orElse(null)));
    }

    /** Copies the whole pack. Stickers the user already keeps in a pack stay where they are. */
    public StickerPackDto saveReceivedPack(User user, Long messageId) {
        return mutate(() -> {
            StickerPack source = sharedPack(user, messageId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            List<String> ids = source.getStickers().stream()
                    .filter(id -> packs.containing(user.getId(), id).isEmpty()).toList();
            long added = ids.stream().filter(id -> !stickers.collected(id, user.getId())).count();
            if (stickers.collectionSize(user.getId()) + added > MAX_COLLECTION) throw invalid("STICKER_COLLECTION_FULL");
            if (ids.isEmpty()) throw invalid("STICKER_PACK_OWNED");
            StickerPack copy = newPack(user, source.getName(), true);
            stickers.addAll(user.getId(), ids);
            copy.getStickers().addAll(ids);
            return dto(packs.save(copy));
        });
    }

    private Optional<StickerPack> sharedPack(User user, Long messageId) {
        ChatMessage message = messages.findById(messageId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (!members.existsByGroupAndUser(message.getGroup(), user)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        if (message.getMessageType() != MessageType.STICKER || message.getSender().getId().equals(user.getId())) return Optional.empty();
        return packs.containing(message.getSender().getId(), message.getContent()).filter(StickerPack::isShared);
    }

    public List<StickerPackDto> packs(User user) {
        return mutate(() -> packs.library(user.getId()).stream().map(this::dto).toList());
    }

    public StickerPackDto createPack(User user, StickerPackDto.Change request) {
        return mutate(() -> dto(packs.save(newPack(user, name(request.name()), Boolean.TRUE.equals(request.shared())))));
    }

    public StickerPackDto changePack(User user, Long id, StickerPackDto.Change request) {
        return mutate(() -> {
            StickerPack pack = pack(user, id);
            if (request.name() != null) pack.setName(name(request.name()));
            if (request.shared() != null) pack.setShared(request.shared());
            if (request.position() != null) {
                List<StickerPack> all = new ArrayList<>(packs.library(user.getId()));
                all.remove(pack);
                all.add(Math.max(0, Math.min(all.size(), request.position())), pack);
                for (int i = 0; i < all.size(); i++) all.get(i).setSortOrder(i);
            }
            return dto(pack);
        });
    }

    /** Removes the pack and its stickers from the collection; sent messages keep theirs. */
    public void removePack(User user, Long id) {
        mutate(() -> {
            StickerPack pack = pack(user, id);
            if (!pack.getStickers().isEmpty()) stickers.removeAll(user.getId(), List.copyOf(pack.getStickers()));
            packs.delete(pack);
            return true;
        });
    }

    /** A null pack leaves the sticker loose. */
    public void move(User user, String id, Long packId) {
        mutate(() -> {
            owned(user, id);
            move(user, id, packId == null ? null : pack(user, packId));
            return true;
        });
    }

    /** Swaps the sticker for the same image with this sound, or without any, in the same place. */
    public PersonalStickerDto changeSound(User user, String id, MultipartFile soundFile) {
        byte[] sound = readSound(soundFile);
        return mutate(() -> {
            owned(user, id);
            PersonalChatSticker current = stickers.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            PersonalChatSticker changed = asset(current.getImage(), current.getMediaType(), sound, current.getLabel());
            if (changed.getId().equals(id)) return dto(changed);
            StickerPack pack = packs.containing(user.getId(), id).orElse(null);
            stickers.removeAll(user.getId(), List.of(id));
            stickers.addAll(user.getId(), List.of(changed.getId()));
            if (pack != null) {
                move(user, changed.getId(), (StickerPack) null);
                pack.getStickers().set(pack.getStickers().indexOf(id), changed.getId());
            }
            return dto(changed);
        });
    }

    private byte[] readSound(MultipartFile file) {
        if (file == null) return null;
        if (file.isEmpty() || file.getSize() > 500000) throw invalid("STICKER_SOUND_LENGTH");
        try { return StickerMedia.wav(file.getBytes()); }
        catch (IllegalArgumentException e) { throw invalid(e.getMessage().startsWith("STICKER_SOUND") ? e.getMessage() : "STICKER_SOUND_FORMAT"); }
        catch (IOException e) { throw invalid("STICKER_SOUND_FORMAT"); }
    }

    private PersonalChatSticker asset(byte[] image, String type, byte[] sound, String label) {
        String digest = digest(image, sound);
        return stickers.findByDigest(digest).orElseGet(() -> {
            if (stickers.count() >= MAX_ASSETS || sound != null && stickers.countByIdStartingWith(PersonalChatSticker.SOUND_PREFIX) >= MAX_SOUNDS)
                throw new ResponseStatusException(HttpStatus.INSUFFICIENT_STORAGE, "STICKER_STORAGE_FULL");
            PersonalChatSticker sticker = new PersonalChatSticker();
            sticker.setId((sound == null ? "custom-" : PersonalChatSticker.SOUND_PREFIX) + UUID.randomUUID());
            sticker.setLabel(label);
            sticker.setDigest(digest);
            sticker.setImage(image);
            sticker.setMediaType(type);
            sticker.setSound(sound);
            return stickers.save(sticker);
        });
    }

    private String digest(byte[] image, byte[] sound) {
        try {
            MessageDigest sha = MessageDigest.getInstance("SHA-256");
            // The image digest separates both parts; silent stickers keep the digest they always had.
            byte[] value = sha.digest(image);
            if (sound != null) { sha.update(value); value = sha.digest(sound); }
            return HexFormat.of().formatHex(value);
        } catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    private void owned(User user, String id) {
        if (!stickers.collected(id, user.getId())) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    private StickerPack pack(User user, Long id) {
        return packs.findByIdAndUserId(id, user.getId()).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    private StickerPack newPack(User user, String name, boolean shared) {
        List<StickerPack> all = packs.library(user.getId());
        if (all.size() >= MAX_PACKS) throw invalid("STICKER_PACK_LIMIT");
        StickerPack pack = new StickerPack();
        pack.setUserId(user.getId());
        pack.setName(name);
        pack.setShared(shared);
        pack.setSortOrder(all.isEmpty() ? 0 : all.get(all.size() - 1).getSortOrder() + 1);
        return pack;
    }

    private String name(String value) {
        String clean = value == null ? "" : value.strip();
        if (clean.isEmpty() || clean.length() > 60 || clean.chars().anyMatch(Character::isISOControl)) throw invalid("STICKER_PACK_NAME");
        return clean;
    }

    private void move(User user, String id, StickerPack target) {
        StickerPack current = packs.containing(user.getId(), id).orElse(null);
        if (current == target) return;
        if (current != null) {
            current.getStickers().remove(id);
            if (current.getStickers().isEmpty()) packs.delete(current);
        }
        if (target != null) target.getStickers().add(id);
    }

    public void remove(User user, String id) {
        mutate(() -> {
            move(user, id, (StickerPack) null);
            stickers.removeAll(user.getId(), List.of(id));
            // Keep the asset for message history, even after its last collector removes it.
            return true;
        });
    }

    private void collect(User user, PersonalChatSticker sticker) {
        if (stickers.collected(sticker.getId(), user.getId())) return;
        if (stickers.collectionSize(user.getId()) >= MAX_COLLECTION) throw invalid("STICKER_COLLECTION_FULL");
        stickers.addAll(user.getId(), List.of(sticker.getId()));
    }

    // Commit inside the lock: concurrent uploads cannot bypass quotas or digest deduplication.
    private synchronized <T> T mutate(Supplier<T> operation) {
        return transactions.execute(status -> operation.get());
    }

    private PersonalStickerDto dto(PersonalChatSticker sticker) {
        return new PersonalStickerDto(sticker.getId(), sticker.getLabel(), "/api/chat/stickers/media/" + sticker.getId());
    }

    private StickerPackDto dto(StickerPack pack) {
        return new StickerPackDto(pack.getId(), pack.getName(), pack.isShared(), List.copyOf(pack.getStickers()));
    }

    private ResponseStatusException invalid(String reason) { return new ResponseStatusException(HttpStatus.BAD_REQUEST, reason); }
}
