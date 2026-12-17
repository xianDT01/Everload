package com.everload.everload.service;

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
        for (int i=0;i<199;i++) {
            var asset = new PersonalChatSticker(); asset.setId("custom-" + UUID.randomUUID()); asset.setLabel("Fixture");
            asset.setDigest(String.format("%064d",i)); asset.setMediaType("image/png"); asset.setImage(new byte[]{1});
            asset.getCollectors().add(alice.getId()); em.persist(asset);
        }
        em.flush();
        assertEquals(original.id(),service.upload(alice,png(32,32),"Original").id());
        var another = png(33,32);
        assertEquals("STICKER_COLLECTION_FULL",assertThrows(ResponseStatusException.class,() -> service.upload(alice,another,"Another")).getReason());
        assertEquals(200,service.list(alice).size());
    }
}
