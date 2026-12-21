package com.everload.everload.service;

import com.everload.everload.dto.UpdateUserRequest;
import com.everload.everload.dto.UserDto;
import com.everload.everload.model.User;
import com.everload.everload.model.UserStatus;
import com.everload.everload.repository.UserRepository;
import com.everload.everload.repository.UserDeletionRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@RequiredArgsConstructor
public class UserService {

    private static final String USER_NOT_FOUND = "Usuario no encontrado";

    private final UserRepository userRepository;
    private final PresenceService presenceService;
    private final UserDeletionRepository userDeletionRepository;

    public List<UserDto> getPendingUsers() {
        return userRepository.findByStatus(UserStatus.PENDING)
                .stream().map(this::toDto).toList();
    }

    public List<UserDto> getActiveUsers() {
        return userRepository.findByStatus(UserStatus.ACTIVE)
                .stream().map(this::toDto).toList();
    }

    public List<UserDto> getAllUsers() {
        return userRepository.findAll()
                .stream().map(this::toDto).toList();
    }

    public UserDto updateUser(Long id, UpdateUserRequest request) {
        User user = userRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException(USER_NOT_FOUND));

        if (request.getRole() != null) {
            user.setRole(request.getRole());
        }
        if (request.getStatus() != null) {
            user.setStatus(request.getStatus());
        }

        return toDto(userRepository.save(user));
    }

    public void revokeAccess(Long id) {
        User user = userRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException(USER_NOT_FOUND));
        user.setStatus(UserStatus.REJECTED);
        userRepository.save(user);
    }

    public String getUsernameById(Long id) {
        return userRepository.findById(id)
                .map(User::getUsername)
                .orElseThrow(() -> new IllegalArgumentException(USER_NOT_FOUND));
    }

    @Transactional
    public void deleteUser(Long id) {
        User user = userRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException(USER_NOT_FOUND));
        if (user.getRole() == com.everload.everload.model.Role.ADMIN && user.getStatus() == UserStatus.ACTIVE
                && userRepository.countByRoleAndStatus(com.everload.everload.model.Role.ADMIN, UserStatus.ACTIVE) < 2) {
            throw new IllegalArgumentException("No se puede eliminar al ultimo administrador activo");
        }
        userDeletionRepository.deleteDependencies(id);
        userRepository.hardDeleteById(id);
    }

    private UserDto toDto(User user) {
        return UserDto.builder()
                .id(user.getId())
                .username(user.getUsername())
                .email(user.getEmail())
                .role(user.getRole())
                .status(user.getStatus())
                .avatarUrl(buildAvatarUrl(user.getAvatarFilename()))
                .createdAt(user.getCreatedAt())
                .updatedAt(user.getUpdatedAt())
                .online(presenceService.isOnline(user.getUsername()))
                // Admin view: always include lastSeen for full visibility
                .lastSeen(user.getLastSeen())
                .showLastSeen(!Boolean.FALSE.equals(user.getShowLastSeen()))
                .floatingPlayerStyle(user.getFloatingPlayerStyle())
                .build();
    }

    private String buildAvatarUrl(String filename) {
        return (filename != null && !filename.isBlank())
                ? "/api/user/avatar/img/" + filename
                : null;
    }
}
