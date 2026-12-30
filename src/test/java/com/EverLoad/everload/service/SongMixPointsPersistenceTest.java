package com.everload.everload.service;

import com.everload.everload.model.MixMoment;
import com.everload.everload.model.SongMixPoints;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.boot.test.autoconfigure.orm.jpa.TestEntityManager;

import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

@DataJpaTest(showSql = false)
class SongMixPointsPersistenceTest {
    @Autowired
    private TestEntityManager entityManager;

    @Test
    void theMomentsOfASongSurviveAReload() {
        List<MixMoment> five = Collections.nCopies(5, new MixMoment(128.02, 1234.567, 12.5, "012345678909"));
        Long id = entityManager.persistAndGetId(SongMixPoints.builder().nasPathId(1L).relativePath("a.mp3").rises(five).falls(List.of()).build(), Long.class);
        entityManager.flush();
        entityManager.clear();
        SongMixPoints loaded = entityManager.find(SongMixPoints.class, id);
        assertEquals(five, loaded.getRises());
        assertTrue(loaded.getFalls().isEmpty());
    }
}
