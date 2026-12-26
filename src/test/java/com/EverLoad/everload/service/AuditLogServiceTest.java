package com.everload.everload.service;

import com.everload.everload.model.AuditLog;
import com.everload.everload.repository.AuditLogRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.domain.Page;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AuditLogServiceTest {
    private final AuditLogRepository repository = mock(AuditLogRepository.class);
    private final AuditLogService audit = new AuditLogService(repository);

    @AfterEach void signOut() { SecurityContextHolder.clearContext(); }

    @Test void recordsWhoDidWhat() {
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken("jefa", null, List.of()));
        audit.log("USER_APPROVED", "User", "ana", "alta");
        SecurityContextHolder.clearContext();
        audit.log("CLEANUP", "Log", "1", null);

        ArgumentCaptor<AuditLog> saved = ArgumentCaptor.forClass(AuditLog.class);
        verify(repository, times(2)).save(saved.capture());
        assertEquals("jefa", saved.getAllValues().get(0).getAdminUsername());
        assertEquals("ana", saved.getAllValues().get(0).getTargetId());
        assertEquals("system", saved.getAllValues().get(1).getAdminUsername());
    }

    @Test void aFailureToRecordDoesNotStopTheAction() {
        when(repository.save(any())).thenThrow(new IllegalStateException("sin base de datos"));
        assertDoesNotThrow(() -> audit.log("X", "Y", "Z", null));
    }

    @Test void searchesOnlyWhenThereIsSomethingToSearch() {
        Page<AuditLog> all = Page.empty(), found = Page.empty(org.springframework.data.domain.PageRequest.of(0, 5));
        when(repository.findAllByOrderByTimestampDesc(any())).thenReturn(all);
        when(repository.findByAdminUsernameContainingIgnoreCaseOrActionContainingIgnoreCaseOrTargetIdContainingIgnoreCase(
                eq("ana"), eq("ana"), eq("ana"), any())).thenReturn(found);
        assertSame(all, audit.getPage(0, 20, " "));
        assertSame(found, audit.getPage(0, 20, "ana"));
    }

    @Test void clearingTellsHowManyThereWere() {
        when(repository.count()).thenReturn(7L);
        assertEquals(7, audit.clearAll());
        verify(repository).deleteAllInBatch();
    }
}
