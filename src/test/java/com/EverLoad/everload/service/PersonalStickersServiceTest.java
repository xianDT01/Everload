package com.everload.everload.service;

import com.everload.everload.dto.StickerPackDto;
import com.everload.everload.model.*;
import com.everload.everload.repository.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.boot.test.autoconfigure.orm.jpa.TestEntityManager;
import org.springframework.context.annotation.Import;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import java.awt.image.BufferedImage;
import javax.imageio.ImageIO;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

@DataJpaTest(showSql = false)
@Import(PersonalStickersService.class)
class PersonalStickersServiceTest {
    @Autowired PersonalStickersService service;
    @Autowired PersonalChatStickerRepository stickers;
    @Autowired TestEntityManager em;
    User alice, bob, outsider;

    @BeforeEach void setup() {
        alice = user("sticker-alice"); bob = user("sticker-bob"); outsider = user("sticker-outsider");
    }
    User user(String name) {
        return em.persistFlushFind(User.builder().username(name).email(name + "@example.test")
                .password("test-only-hash").role(Role.BASIC_USER).status(UserStatus.ACTIVE).build());
    }
    MockMultipartFile png(int width, int height) throws Exception {
        var image = new BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB);
        image.setRGB(0,0,0xff44aa99);
        var bytes = new ByteArrayOutputStream(); ImageIO.write(image,"png",bytes);
        return new MockMultipartFile("file","../../sticker.png","image/png",bytes.toByteArray());
    }
    ChatMessage message(String content) {
        var group = em.persist(ChatGroup.builder().name("Sticker chat").type(GroupType.PRIVATE).createdBy(alice).build());
        em.persist(GroupMember.builder().group(group).user(alice).role(MemberRole.MEMBER).build());
        em.persist(GroupMember.builder().group(group).user(bob).role(MemberRole.MEMBER).build());
        return em.persistFlushFind(ChatMessage.builder().group(group).sender(alice).content(content)
                .messageType(MessageType.STICKER).edited(false).build());
    }

    @Test void importsPersistsAndKeepsCollectionsPrivate() throws Exception {
        var sticker = service.upload(alice,png(32,32),"Prueba");
        em.flush(); em.clear();
        assertTrue(sticker.id().matches("custom-[a-f0-9-]{36}"));
        assertEquals("/api/chat/stickers/media/" + sticker.id(),sticker.src());
        assertEquals(List.of(sticker),service.list(alice));
        assertTrue(service.list(bob).isEmpty());
        assertEquals(32,ImageIO.read(new java.io.ByteArrayInputStream(stickers.findById(sticker.id()).orElseThrow().getImage())).getWidth());
        assertTrue(stickers.collected(sticker.id(),alice.getId()));
        assertFalse(stickers.collected(sticker.id(),bob.getId()));
    }
    @Test void deduplicatesAcrossUsersWithoutExposingCollections() throws Exception {
        var first = service.upload(alice,png(32,32),"Prueba");
        var second = service.upload(bob,png(32,32),"Otra etiqueta");
        em.flush(); em.clear();
        assertEquals(first.id(),second.id()); assertEquals(1,stickers.count());
        assertEquals(1,service.list(alice).size()); assertEquals(1,service.list(bob).size());
    }
    @Test void recipientCanSaveResendAndRemoveWithoutBreakingHistory() throws Exception {
        var sticker = service.upload(alice,png(32,32),"Prueba");
        var message = message(sticker.id());
        assertEquals(sticker,service.saveReceived(bob,message.getId()));
        service.saveReceived(bob,message.getId());
        assertEquals(1,service.list(bob).size());
        service.remove(alice,sticker.id());
        assertTrue(service.list(alice).isEmpty());
        assertEquals(1,service.list(bob).size());
        service.remove(bob,sticker.id()); em.flush(); em.clear();
        assertTrue(stickers.existsById(sticker.id()));
        assertEquals(sticker.id(),em.find(ChatMessage.class,message.getId()).getContent());
    }
    @Test void outsiderCannotCollectFromAnotherConversation() throws Exception {
        var sticker = service.upload(alice,png(32,32),"Prueba");
        var message = message(sticker.id());
        assertEquals(403,assertThrows(ResponseStatusException.class,() -> service.saveReceived(outsider,message.getId())).getStatusCode().value());
        assertTrue(service.list(outsider).isEmpty());
    }
    @Test void removalByAnotherUserDoesNotRemoveOwnersCollection() throws Exception {
        var sticker = service.upload(alice,png(32,32),"Prueba");
        service.remove(bob,sticker.id());
        assertEquals(1,service.list(alice).size());
    }
    @Test void rejectsSpoofedMimeScriptsAndEmptyOrLargeFiles() {
        for (byte[] bytes : List.of(new byte[0],new byte[262145],"<svg onload='alert(1)'/>".getBytes(),"<html>bad</html>".getBytes())) {
            assertThrows(ResponseStatusException.class,() -> service.upload(alice,new MockMultipartFile("file","x.png","image/png",bytes),"Prueba"));
        }
        assertEquals(0,stickers.count());
    }
    @Test void rejectsOversizeDecodedDimensionsAndInvalidLabels() throws Exception {
        var tooWide = png(513,1); var image = png(32,32);
        assertThrows(ResponseStatusException.class,() -> service.upload(alice,tooWide,"Prueba"));
        for (String label : List.of(" ","x".repeat(81),"bad\u0000label")) {
            assertThrows(ResponseStatusException.class,() -> service.upload(alice,image,label));
        }
        assertEquals(0,stickers.count());
    }
    @Test void acceptsGifButRejectsHugeLogicalCanvas() {
        byte[] gif = Base64.getDecoder().decode("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7");
        var sticker = service.upload(alice,new MockMultipartFile("file","x.gif","image/gif",gif),"GIF");
        assertEquals("image/gif",stickers.findById(sticker.id()).orElseThrow().getMediaType());
        gif[6] = (byte)255; gif[7] = (byte)255;
        assertThrows(ResponseStatusException.class,() -> service.upload(alice,new MockMultipartFile("file","x.gif","image/gif",gif),"GIF"));
    }
    @Test void enforcesCollectionLimitButDuplicateSavesAreIdempotent() throws Exception {
        var original = service.upload(alice,png(32,32),"Original");
        for (int i=0;i<499;i++) {
            var asset = new PersonalChatSticker(); asset.setId("custom-" + UUID.randomUUID()); asset.setLabel("Fixture");
            asset.setDigest(String.format("%064d",i)); asset.setMediaType("image/png"); asset.setImage(new byte[]{1});
            asset.getCollectors().add(alice.getId()); em.persist(asset);
        }
        em.flush();
        assertEquals(original.id(),service.upload(alice,png(32,32),"Original").id());
        var another = png(33,32);
        assertEquals("STICKER_COLLECTION_FULL",assertThrows(ResponseStatusException.class,() -> service.upload(alice,another,"Another")).getReason());
        assertEquals(500,service.list(alice).size());
    }

    static byte[] chunk(String type, byte[] data) {
        return ByteBuffer.allocate(8 + data.length + data.length % 2).order(ByteOrder.LITTLE_ENDIAN).put(type.getBytes()).putInt(data.length).put(data).array();
    }
    static byte[] join(byte[]... parts) {
        var out = new ByteArrayOutputStream(); for (byte[] part : parts) out.writeBytes(part); return out.toByteArray();
    }
    static byte[] riff(String form, byte[]... chunks) { return chunk("RIFF",join(form.getBytes(),join(chunks))); }
    static MockMultipartFile wav(int channels, int rate, int bytes) {
        byte[] format = ByteBuffer.allocate(16).order(ByteOrder.LITTLE_ENDIAN).putShort((short)1).putShort((short)channels)
                .putInt(rate).putInt(rate * channels * 2).putShort((short)(channels * 2)).putShort((short)16).array();
        return new MockMultipartFile("sound","s.wav","audio/wav",riff("WAVE",chunk("fmt ",format),chunk("LIST",new byte[]{1,2,3}),chunk("data",new byte[bytes])));
    }
    static MockMultipartFile webp(int width, int frames) {
        byte[] header = {0x1a,0,0,0,(byte)(width - 1),(byte)((width - 1) >> 8),0,31,0,0};
        byte[] frame = join(new byte[]{0,0,0,0,0,0,31,0,0,31,0,0,100,0,0,0},chunk("VP8L",new byte[]{0x2f,31,(byte)192,7,0}));
        var all = new ByteArrayOutputStream(); for (int i=0;i<frames;i++) all.writeBytes(chunk("ANMF",frame));
        return new MockMultipartFile("file","a.webp","image/webp",riff("WEBP",chunk("VP8X",header),chunk("ANIM",new byte[6]),all.toByteArray(),chunk("EXIF","secret-gps".getBytes())));
    }
    StickerPackDto pack(User user, String name, boolean shared) { return service.createPack(user,new StickerPackDto.Change(name,shared,null)); }
    void rejected(String reason, org.junit.jupiter.api.function.Executable action) {
        assertEquals(reason,assertThrows(ResponseStatusException.class,action).getReason());
    }

    @Test void keepsPacksApartOrderedAndPrivate() throws Exception {
        var animals = pack(alice,"  Animales ",false); var memes = pack(alice,"Memes",false);
        var one = service.upload(alice,png(20,20),"Uno",null,animals.id()); var two = service.upload(alice,png(21,20),"Dos",null,animals.id());
        var loose = service.upload(alice,png(22,20),"Suelto");
        em.flush(); em.clear();
        assertEquals(List.of("Animales","Memes"),service.packs(alice).stream().map(StickerPackDto::name).toList());
        assertEquals(List.of(one.id(),two.id()),service.packs(alice).get(0).stickers());
        assertTrue(service.packs(bob).isEmpty());
        service.changePack(alice,memes.id(),new StickerPackDto.Change("Risas",true,0));
        service.move(alice,one.id(),memes.id()); service.move(alice,loose.id(),memes.id());
        em.flush(); em.clear();
        var packs = service.packs(alice);
        assertEquals(List.of("Risas","Animales"),packs.stream().map(StickerPackDto::name).toList());
        assertEquals(List.of(one.id(),loose.id()),packs.get(0).stickers()); assertTrue(packs.get(0).shared());
        service.move(alice,two.id(),null); em.flush(); em.clear();
        assertEquals(1,service.packs(alice).size()); assertEquals(3,service.list(alice).size());
        assertThrows(ResponseStatusException.class,() -> service.removePack(bob,memes.id()));
        assertThrows(ResponseStatusException.class,() -> service.move(bob,one.id(),null));
        assertThrows(ResponseStatusException.class,() -> service.upload(bob,png(20,20),"Uno",null,memes.id()));
        service.removePack(alice,memes.id()); em.flush(); em.clear();
        assertTrue(service.packs(alice).isEmpty()); assertEquals(List.of(two.id()),service.list(alice).stream().map(item -> item.id()).toList());
        assertEquals(3,stickers.count());
        rejected("STICKER_PACK_NAME",() -> pack(alice," ",false)); rejected("STICKER_PACK_NAME",() -> pack(alice,"x".repeat(61),false));
    }
    @Test void copiesOnlyPacksTheSenderShares() throws Exception {
        var pack = pack(alice,"Shin-chan",false);
        var one = service.upload(alice,png(20,20),"Uno",null,pack.id()); var two = service.upload(alice,png(21,20),"Dos",null,pack.id());
        var message = message(one.id()).getId();
        assertTrue(service.offer(bob,message).isEmpty());
        assertEquals(404,assertThrows(ResponseStatusException.class,() -> service.saveReceivedPack(bob,message)).getStatusCode().value());
        service.changePack(alice,pack.id(),new StickerPackDto.Change(null,true,null));
        assertEquals(new StickerPackDto.Offer("Shin-chan",2),service.offer(bob,message).orElseThrow());
        assertEquals(403,assertThrows(ResponseStatusException.class,() -> service.offer(outsider,message)).getStatusCode().value());
        assertEquals(403,assertThrows(ResponseStatusException.class,() -> service.saveReceivedPack(outsider,message)).getStatusCode().value());
        service.saveReceived(bob,message);
        assertEquals(List.of(one.id(),two.id()),service.saveReceivedPack(bob,message).stickers());
        em.flush(); em.clear();
        assertEquals(2,service.list(bob).size()); assertEquals(2,service.list(alice).size());
        assertTrue(service.offer(bob,message).isEmpty());
        rejected("STICKER_PACK_OWNED",() -> service.saveReceivedPack(bob,message));
    }
    @Test void addsAndRemovesSoundInPlace() throws Exception {
        var pack = pack(alice,"Pack",false);
        var silent = service.upload(alice,png(20,20),"Uno",null,pack.id()); var last = service.upload(alice,png(21,20),"Dos",null,pack.id());
        var loud = service.changeSound(alice,silent.id(),wav(1,22050,4410)); em.flush(); em.clear();
        assertTrue(loud.id().matches("sounds-[a-f0-9-]{36}"));
        assertEquals(List.of(loud.id(),last.id()),service.packs(alice).get(0).stickers());
        assertFalse(stickers.collected(silent.id(),alice.getId())); assertTrue(stickers.collected(loud.id(),alice.getId()));
        assertEquals(44 + 4410,stickers.findById(loud.id()).orElseThrow().getSound().length);
        assertEquals(loud.id(),service.upload(bob,png(20,20),"Uno",wav(1,22050,4410),null).id());
        assertThrows(ResponseStatusException.class,() -> service.changeSound(outsider,loud.id(),null));
        assertEquals(silent.id(),service.changeSound(alice,loud.id(),null).id());
        assertEquals(List.of(silent.id(),last.id()),service.packs(alice).get(0).stickers());
    }
    @Test void addingSoundThatIsAlreadyInAnotherPackLeavesNoEmptyPack() throws Exception {
        var first = pack(alice,"Uno",false); var second = pack(alice,"Dos",false);
        var loud = service.upload(alice,png(20,20),"Uno",wav(1,22050,4410),first.id()); var silent = service.upload(alice,png(20,20),"Uno",null,second.id());
        service.changeSound(alice,silent.id(),wav(1,22050,4410)); em.flush(); em.clear();
        assertEquals(List.of("Dos"),service.packs(alice).stream().map(StickerPackDto::name).toList());
        assertEquals(List.of(loud.id()),service.packs(alice).get(0).stickers()); assertEquals(1,service.list(alice).size());
    }
    @Test void rejectsLongOrUnexpectedSound() throws Exception {
        var image = png(20,20);
        rejected("STICKER_SOUND_LENGTH",() -> service.upload(alice,image,"Uno",wav(1,8000,8000 * 2 * 10 + 2),null));
        rejected("STICKER_SOUND_FORMAT",() -> service.upload(alice,image,"Uno",wav(2,22050,400),null));
        rejected("STICKER_SOUND_FORMAT",() -> service.upload(alice,image,"Uno",wav(1,48000,400),null));
        rejected("STICKER_SOUND_FORMAT",() -> service.upload(alice,image,"Uno",new MockMultipartFile("sound","s.mp3","audio/mpeg",new byte[]{1,2,3}),null));
        assertEquals(0,stickers.count());
    }
    @Test void keepsAnimatedWebpWithoutMetadata() {
        var saved = stickers.findById(service.upload(alice,webp(32,3),"Animado").id()).orElseThrow();
        assertEquals("image/webp",saved.getMediaType());
        assertFalse(new String(saved.getImage(),java.nio.charset.StandardCharsets.ISO_8859_1).contains("secret-gps"));
        assertEquals(0x12,saved.getImage()[20]);
        rejected("STICKER_DIMENSIONS",() -> service.upload(alice,webp(513,3),"Grande"));
        rejected("STICKER_DIMENSIONS",() -> service.upload(alice,webp(16,3),"Desborda"));
        rejected("STICKER_DIMENSIONS",() -> service.upload(alice,webp(32,151),"Largo"));
        rejected("STICKER_FORMAT",() -> service.upload(alice,new MockMultipartFile("file","a.webp","image/webp",Arrays.copyOf("RIFF1234WEBPVP8X\u00ff\u00ff\u00ff\u007f".getBytes(java.nio.charset.StandardCharsets.ISO_8859_1),40)),"Roto"));
    }
}
