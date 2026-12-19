package com.everload.everload.controller;

import com.everload.everload.dto.CommunityChartDto;
import com.everload.everload.service.CommunityChartService;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class CommunityChartController {
    private final CommunityChartService charts;
    public CommunityChartController(CommunityChartService charts) { this.charts = charts; }

    @GetMapping("/api/library/discovery")
    @PreAuthorize("hasAnyRole('ADMIN', 'NAS_USER', 'BASIC_USER')")
    public CommunityChartDto discovery(@RequestParam(defaultValue = "week") String period,
                                        @AuthenticationPrincipal UserDetails user) {
        boolean canRead = user.getAuthorities().stream().anyMatch(a ->
                a.getAuthority().equals("ROLE_ADMIN") || a.getAuthority().equals("ROLE_NAS_USER"));
        return charts.charts(period, canRead);
    }
}
