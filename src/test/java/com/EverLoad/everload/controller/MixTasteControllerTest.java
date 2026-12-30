package com.everload.everload.controller;

import com.everload.everload.model.MixTaste;
import com.everload.everload.model.Role;
import com.everload.everload.model.UserStatus;
import com.everload.everload.repository.MixTasteRepository;
import com.everload.everload.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetails;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

@DataJpaTest(showSql = false)
class MixTasteControllerTest {
    private static final ObjectMapper JSON = new ObjectMapper();
    @Autowired private MixTasteRepository repository;
    @Autowired private UserRepository users;
    private MixTasteController controller;
    private UserDetails ana;
    private UserDetails leo;

    @BeforeEach
    void start() {
        controller = new MixTasteController(repository, users);
        ana = person("mix-ana");
        leo = person("mix-leo");
    }

    private UserDetails person(String name) {
        users.save(com.everload.everload.model.User.builder().username(name).email(name + "@example.test")
                .password("test-only-hash").role(Role.BASIC_USER).status(UserStatus.ACTIVE).build());
        return User.withUsername(name).password("x").roles("BASIC_USER").build();
    }

    private int save(UserDetails person, String pair, String taste) throws Exception {
        return controller.save(person, new MixTasteController.Judged(pair, taste == null ? null : JSON.readTree(taste))).getStatusCode().value();
    }

    @Test
    void eachPersonHasTheirOwnTaste() throws Exception {
        String pair = "1:" + "a".repeat(1500) + ".mp3>1:ñ.mp3";
        assertEquals(204, save(ana, pair, "{\"liked\":[{\"id\":\"1>2\"}]}"));
        assertEquals(204, save(leo, pair, "{\"disliked\":[]}"));
        assertEquals(204, save(ana, pair, "{\"liked\":[]}"));
        List<MixTaste> hers = controller.list(ana);
        assertEquals(1, hers.size());
        assertEquals("{\"pair\":\"" + pair + "\",\"taste\":{\"liked\":[]}}", JSON.writeValueAsString(hers.get(0)));
        assertEquals("{\"disliked\":[]}", controller.list(leo).get(0).getTaste());
        assertEquals(204, save(ana, pair, "{}"));
        assertEquals(204, save(ana, pair, "{}"));
        assertTrue(controller.list(ana).isEmpty());
        assertEquals(1, controller.list(leo).size());
    }

    @Test
    void theLikedMixesAreTheLastOnesToGo() throws Exception {
        save(ana, "liked", "{\"liked\":[{\"id\":\"1>2\"}],\"disliked\":[]}");
        save(ana, "not liked", "{\"liked\":[],\"disliked\":[{\"id\":\"1>2\"}]}");
        save(leo, "other", "{\"liked\":[]}");
        Long id = users.findByUsername("mix-ana").orElseThrow().getId();
        assertEquals(List.of("not liked", "liked"), repository.leastUseful(id, PageRequest.of(0, 5)).stream().map(MixTaste::getPair).toList());
    }

    @Test
    void refusesWhatIsNotATaste() throws Exception {
        assertEquals(400, save(ana, null, "{}"));
        assertEquals(400, save(ana, " ", "{}"));
        assertEquals(400, save(ana, "a".repeat(5000), "{\"a\":1}"));
        assertEquals(400, save(ana, "a>b", null));
        assertEquals(400, save(ana, "a>b", "[1]"));
        assertEquals(400, save(ana, "a>b", "{\"a\":\"" + "x".repeat(32_000) + "\"}"));
    }
}
