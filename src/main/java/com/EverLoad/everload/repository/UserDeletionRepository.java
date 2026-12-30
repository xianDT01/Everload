package com.everload.everload.repository;

import com.everload.everload.model.*;
import jakarta.persistence.EntityManager;
import org.springframework.stereotype.Repository;
import java.util.List;

@Repository
public class UserDeletionRepository {
    private final EntityManager em;
    public UserDeletionRepository(EntityManager em) { this.em = em; }

    public void deleteDependencies(Long id) {
        transferGroups(id);
        em.flush();
        // Replies belong to other senders: retain them, but detach the removed message.
        mutate("update ChatMessage m set m.replyTo = null where m.replyTo.id in (select sent.id from ChatMessage sent where sent.sender.id = :id)", id);
        mutate("delete from ChatReaction r where r.userId = :id or r.messageId in (select sent.id from ChatMessage sent where sent.sender.id = :id)", id);
        mutate("delete from ChatMessage m where m.sender.id = :id", id);
        mutate("delete from ChatGroupRead r where r.user.id = :id", id);
        mutate("delete from GroupMember m where m.user.id = :id", id);
        mutate("delete from PlaylistCollaborator c where c.user.id = :id or c.playlist.user.id = :id", id);
        mutate("delete from PlaylistTrack t where t.playlist.user.id = :id", id);
        mutate("delete from Playlist p where p.user.id = :id", id);
        mutate("delete from PlaybackHistory h where h.user.id = :id", id);
        mutate("delete from FavoriteTrack f where f.user.id = :id", id);
        mutate("delete from MixTaste t where t.userId = :id", id);
        mutate("delete from SnakeScore s where s.user.id = :id", id);
        mutate("delete from MusicRoom r where r.ownerId = :id", id);
        mutate("delete from Notification n where n.user.id = :id", id);
        mutate("delete from ArtistProfile a where a.user.id = :id", id);
        mutate("delete from PersistentSession s where s.userId = :id", id);
        mutate("delete from AccountSession s where s.userId = :id", id);
        em.createNativeQuery("delete from chat_sticker_pack_items where pack_id in (select id from chat_sticker_packs where user_id = :id)")
                .setParameter("id", id).executeUpdate();
        mutate("delete from StickerPack p where p.userId = :id", id);
        // Sticker assets may still be referenced by shared chat messages.
        em.createNativeQuery("delete from chat_sticker_collectors where user_id = :id")
                .setParameter("id", id).executeUpdate();
    }

    private void mutate(String query, Long id) {
        em.createQuery(query).setParameter("id", id).executeUpdate();
    }

    private void transferGroups(Long id) {
        List<ChatGroup> groups = em.createQuery("select g from ChatGroup g where g.createdBy.id = :id", ChatGroup.class)
                .setParameter("id", id).getResultList();
        if (groups.isEmpty()) return;
        List<User> administrators = em.createQuery("select u from User u where u.id <> :id and u.role = :role and u.status = :status order by u.id", User.class)
                .setParameter("id", id).setParameter("role", Role.ADMIN).setParameter("status", UserStatus.ACTIVE)
                .setMaxResults(1).getResultList();
        for (ChatGroup group : groups) {
            List<GroupMember> members = em.createQuery("select m from GroupMember m join fetch m.user where m.group.id = :group and m.user.id <> :id order by m.id", GroupMember.class)
                    .setParameter("group", group.getId()).setParameter("id", id).getResultList();
            GroupMember successor = members.stream().filter(m -> m.getRole() == MemberRole.ADMIN).findFirst().orElse(null);
            if (group.getType() == GroupType.ANNOUNCEMENT) {
                group.setCreatedBy(administrators.isEmpty() ? null : administrators.get(0));
            } else {
                if (successor == null && !members.isEmpty()) successor = members.get(0);
                group.setCreatedBy(successor == null ? (administrators.isEmpty() ? null : administrators.get(0)) : successor.getUser());
                if (successor != null) successor.setRole(MemberRole.ADMIN);
            }
        }
    }
}
