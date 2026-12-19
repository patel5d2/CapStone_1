package com.jonathansoriano.enterprisedevgroupproject;

import com.jonathansoriano.enterprisedevgroupproject.image.CloudinaryClient;
import com.jonathansoriano.enterprisedevgroupproject.community.GroupService;
import com.jonathansoriano.enterprisedevgroupproject.community.GroupType;
import com.jonathansoriano.enterprisedevgroupproject.community.PostService;
import com.jonathansoriano.enterprisedevgroupproject.community.dto.GroupRequest;
import com.jonathansoriano.enterprisedevgroupproject.community.dto.PostRequest;
import com.jonathansoriano.enterprisedevgroupproject.community.dto.PostResponse;
import com.jonathansoriano.enterprisedevgroupproject.identity.Party;
import com.jonathansoriano.enterprisedevgroupproject.marketplace.ListingCategory;
import com.jonathansoriano.enterprisedevgroupproject.marketplace.ListingImage;
import com.jonathansoriano.enterprisedevgroupproject.marketplace.ListingImageRepository;
import com.jonathansoriano.enterprisedevgroupproject.marketplace.ListingService;
import com.jonathansoriano.enterprisedevgroupproject.marketplace.ListingType;
import com.jonathansoriano.enterprisedevgroupproject.marketplace.dto.ListingRequest;
import com.jonathansoriano.enterprisedevgroupproject.marketplace.dto.ListingResponse;
import com.jonathansoriano.enterprisedevgroupproject.messages.MessagingService;
import com.jonathansoriano.enterprisedevgroupproject.messages.dto.ConversationResponse;
import com.jonathansoriano.enterprisedevgroupproject.messages.dto.SendMessageRequest;
import com.jonathansoriano.enterprisedevgroupproject.messages.dto.StartConversationRequest;
import com.jonathansoriano.enterprisedevgroupproject.support.SupportService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Exercises each feature area against PostgreSQL 16 and the Flyway schema rather than
 * mocks. The toggles in particular — unfavorite, unlike, leave, unblock — run
 * Spring Data derived delete queries, which fail at runtime without an active
 * transaction, so a mocked test would not catch a regression there.
 */
@SpringBootTest
class FeatureFlowsIntegrationTest {

    private static final String SELLER = "seller@mail.uc.edu";
    private static final String BUYER = "buyer@xavier.edu";

    // Messaging resolves callers to a Clerk subject plus address (ADR-012).
    private static final Party SELLER_PARTY = new Party("user_seller", SELLER);
    private static final Party BUYER_PARTY = new Party("user_buyer", BUYER);

    @Autowired
    private ListingService listingService;

    @Autowired
    private ListingImageRepository listingImageRepository;

    @Autowired
    private PostService postService;

    @Autowired
    private GroupService groupService;

    @Autowired
    private MessagingService messagingService;

    @Autowired
    private SupportService supportService;

    @MockitoBean
    private CloudinaryClient cloudinaryClient;

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    void listing_createSearchUpdateFavoriteAndDelete() {
        ListingImage photo = stagedPhoto(SELLER_PARTY, "textbook-photo");

        ListingResponse created = listingService.create(ListingRequest.builder()
                .title("Calculus textbook")
                .description("8th edition, light notes")
                .category(ListingCategory.BOOKS)
                .listingType(ListingType.SELL)
                .price(new java.math.BigDecimal("40.00"))
                .courseCode("MATH 1061")
                .photoIds(List.of(photo.getId()))
                .build(), SELLER_PARTY);

        assertThat(created.getId()).isNotNull();
        assertThat(created.getStatus().name()).isEqualTo("AVAILABLE");

        // Search by course code, the textbook path the plan calls for
        assertThat(listingService.search(null, null, null, null, "MATH 1061", null, BUYER_PARTY))
                .extracting(ListingResponse::getId)
                .contains(created.getId());

        // PostgreSQL must also handle unfiltered and case-insensitive text searches.
        // H2 previously hid Hibernate's binary binding for a null LOWER parameter.
        assertThat(listingService.search(null, null, null, null, null, null, BUYER_PARTY))
                .extracting(ListingResponse::getId).contains(created.getId());

        assertThat(listingService.search(null, null, null, null, null, "cAlCuLuS", BUYER_PARTY))
                .extracting(ListingResponse::getId).contains(created.getId());

        assertThat(listingService.search(null, null, null, null, "math 1061", "light NOTES", BUYER_PARTY))
                .extracting(ListingResponse::getId).contains(created.getId());

        assertThat(listingService.search(null, null, null, null, null, "phase-zero-no-match", BUYER_PARTY))
                .extracting(ListingResponse::getId).doesNotContain(created.getId());

        // Editing is restricted to the seller
        ListingRequest edit = ListingRequest.builder()
                .title("Calculus textbook (price drop)")
                .category(ListingCategory.BOOKS)
                .listingType(ListingType.SELL)
                .price(new java.math.BigDecimal("25.00"))
                .photoIds(List.of(photo.getId()))
                .build();

        assertThatThrownBy(() -> listingService.update(created.getId(), edit, BUYER_PARTY))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("403");

        assertThat(listingService.update(created.getId(), edit, SELLER_PARTY).getTitle())
                .isEqualTo("Calculus textbook (price drop)");

        // Favorite toggles both ways — unfavorite is the derived delete query
        listingService.favorite(created.getId(), BUYER_PARTY);

        assertThat(listingService.get(created.getId(), BUYER_PARTY).isFavorited()).isTrue();

        assertThat(listingService.myFavorites(BUYER_PARTY))
                .extracting(ListingResponse::getId)
                .contains(created.getId());

        listingService.unfavorite(created.getId(), BUYER_PARTY);

        assertThat(listingService.get(created.getId(), BUYER_PARTY).isFavorited()).isFalse();

        assertThat(listingService.myFavorites(BUYER_PARTY))
                .extracting(ListingResponse::getId)
                .doesNotContain(created.getId());

        listingService.markSold(created.getId(), SELLER_PARTY);

        assertThat(listingService.get(created.getId(), SELLER_PARTY).getStatus().name())
                .isEqualTo("SOLD");

        listingService.delete(created.getId(), SELLER_PARTY);

        assertThatThrownBy(() -> listingService.get(created.getId(), SELLER_PARTY))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("404");
    }

    @Test
    void listing_photoRecordsPersistWhenCreatedRetrievedAndEdited() {
        ListingImage firstPhoto = stagedPhoto(SELLER_PARTY, "listing-1");
        ListingImage secondPhoto = stagedPhoto(SELLER_PARTY, "listing-2");

        List<String> originalPhotoIds = List.of(firstPhoto.getId(), secondPhoto.getId());

        ListingRequest createRequest = ListingRequest.builder()
                .title("Desk lamp")
                .category(ListingCategory.OTHER)
                .listingType(ListingType.SELL)
                .price(new java.math.BigDecimal("12.00"))
                .photoIds(originalPhotoIds)
                .build();

        ListingResponse created = listingService.create(createRequest, SELLER_PARTY);

        assertThat(created.getPhotos())
                .extracting("id")
                .containsExactlyElementsOf(originalPhotoIds);

        assertThat(listingService.get(created.getId(), BUYER_PARTY).getPhotos())
                .extracting("id")
                .containsExactlyElementsOf(originalPhotoIds);

        assertThat(listingService.search(null, null, null, null, null, "Desk lamp", BUYER_PARTY))
                .filteredOn(listing -> listing.getId().equals(created.getId()))
                .singleElement()
                .satisfies(listing -> assertThat(listing.getPhotos())
                        .extracting("id")
                        .containsExactlyElementsOf(originalPhotoIds));

        ListingRequest editWithoutNewUploads = ListingRequest.builder()
                .title("Desk lamp, updated")
                .category(ListingCategory.OTHER)
                .listingType(ListingType.SELL)
                .price(new java.math.BigDecimal("10.00"))
                .photoIds(originalPhotoIds)
                .build();

        listingService.update(created.getId(), editWithoutNewUploads, SELLER_PARTY);

        assertThat(listingService.get(created.getId(), SELLER_PARTY).getPhotos())
                .extracting("id")
                .containsExactlyElementsOf(originalPhotoIds);

        ListingImage thirdPhoto = stagedPhoto(SELLER_PARTY, "listing-3");

        List<String> appendedPhotoIds = List.of(
                firstPhoto.getId(),
                secondPhoto.getId(),
                thirdPhoto.getId()
        );

        ListingRequest editWithNewUpload = ListingRequest.builder()
                .title("Desk lamp with shade")
                .category(ListingCategory.OTHER)
                .listingType(ListingType.SELL)
                .price(new java.math.BigDecimal("10.00"))
                .photoIds(appendedPhotoIds)
                .build();

        listingService.update(created.getId(), editWithNewUpload, SELLER_PARTY);

        assertThat(listingService.get(created.getId(), BUYER_PARTY).getPhotos())
                .extracting("id")
                .containsExactlyElementsOf(appendedPhotoIds);

        listingService.delete(created.getId(), SELLER_PARTY);
    }

    @Test
    void post_likeUnlikeCommentAndPin() {
        PostResponse post = postService.create(
                PostRequest.builder().content("Anyone else in CS 2021?").build(),
                SELLER_PARTY
        );

        postService.like(post.getId(), BUYER_PARTY);

        assertThat(findPost(post.getId(), BUYER_PARTY).getLikeCount()).isEqualTo(1);
        assertThat(findPost(post.getId(), BUYER_PARTY).isLikedByMe()).isTrue();

        // Derived delete query: fails without a transaction
        postService.unlike(post.getId(), BUYER_PARTY);

        assertThat(findPost(post.getId(), BUYER_PARTY).getLikeCount()).isZero();
        assertThat(findPost(post.getId(), BUYER_PARTY).isLikedByMe()).isFalse();

        postService.comment(
                post.getId(),
                new com.jonathansoriano.enterprisedevgroupproject.community.dto.CommentRequest("Me!"),
                BUYER_PARTY
        );

        assertThat(postService.listComments(post.getId())).hasSize(1);
        assertThat(findPost(post.getId(), BUYER_PARTY).getCommentCount()).isEqualTo(1);

        // Pinning is author-only
        assertThatThrownBy(() -> postService.togglePin(post.getId(), BUYER_PARTY))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("403");

        postService.togglePin(post.getId(), SELLER_PARTY);

        assertThat(findPost(post.getId(), SELLER_PARTY).isPinned()).isTrue();

        postService.delete(post.getId(), SELLER_PARTY);
    }

    @Test
    void group_joinLeaveAndMyGroups() {
        var group = groupService.create(GroupRequest.builder()
                .name("CS 2021 Study Group")
                .type(GroupType.COURSE_STUDY)
                .relatedValue("CS 2021")
                .build(), SELLER_PARTY);

        // The creator is enrolled automatically
        assertThat(groupService.myGroups(SELLER_PARTY))
                .extracting("id")
                .contains(group.getId());

        groupService.join(group.getId(), BUYER_PARTY);

        assertThat(groupService.myGroups(BUYER_PARTY))
                .extracting("id")
                .contains(group.getId());

        assertThat(groupService.search(null, null, null, BUYER_PARTY))
                .filteredOn(g -> g.getId().equals(group.getId()))
                .allMatch(g -> g.isJoined() && g.getMemberCount() == 2);

        assertThat(groupService.search(null, null, "cs 2021", BUYER_PARTY))
                .extracting("id")
                .contains(group.getId());

        assertThat(groupService.search(null, null, "phase-zero-no-match", BUYER_PARTY))
                .extracting("id")
                .doesNotContain(group.getId());

        // Derived delete query: fails without a transaction
        groupService.leave(group.getId(), BUYER_PARTY);

        assertThat(groupService.myGroups(BUYER_PARTY))
                .extracting("id")
                .doesNotContain(group.getId());
    }

    @Test
    @Transactional // rolls back the student profiles it adds; other tests count the seeded ones
    void messaging_startFromListingSendReadBlockAndUnblock() {
        ListingImage photo = stagedPhoto(SELLER_PARTY, "messaging-listing");

        ensureStudentProfile(SELLER, "Seller", "Profile");
        ensureStudentProfile(BUYER, "Buyer", "Profile");

        ListingResponse listing = listingService.create(ListingRequest.builder()
                .title("Mini fridge")
                .category(ListingCategory.FURNITURE)
                .listingType(ListingType.SELL)
                .price(new java.math.BigDecimal("50.00"))
                .photoIds(List.of(photo.getId()))
                .build(), SELLER_PARTY);

        ConversationResponse conversation = messagingService.startConversation(
                StartConversationRequest.builder().listingId(listing.getId()).build(),
                BUYER_PARTY
        );

        assertThat(conversation.getParticipantEmails())
                .containsExactlyInAnyOrder(SELLER, BUYER);

        assertThat(conversation.getParticipantNames())
                .containsExactlyInAnyOrder("Seller Profile", "Buyer Profile");

        assertThat(conversation.getListingId()).isEqualTo(listing.getId());

        assertThat(messagingService.listConversations(BUYER_PARTY))
                .filteredOn(c -> c.getId().equals(conversation.getId()))
                .singleElement()
                .satisfies(c -> assertThat(c.getParticipantNames())
                        .containsExactlyInAnyOrder("Seller Profile", "Buyer Profile"));

        // Starting again reuses the same thread instead of piling up duplicates
        ConversationResponse again = messagingService.startConversation(
                StartConversationRequest.builder().listingId(listing.getId()).build(),
                BUYER_PARTY
        );

        assertThat(again.getId()).isEqualTo(conversation.getId());

        messagingService.sendMessage(
                conversation.getId(),
                new SendMessageRequest("Is this still available?", null),
                BUYER_PARTY
        );

        assertThat(messagingService.listMessages(conversation.getId(), SELLER_PARTY)).hasSize(1);

        // The seller sees it as unread until they open the thread
        assertThat(unreadFor(SELLER_PARTY, conversation.getId())).isEqualTo(1);

        messagingService.markRead(conversation.getId(), SELLER_PARTY);

        assertThat(unreadFor(SELLER_PARTY, conversation.getId())).isZero();

        // Outsiders cannot read someone else's conversation
        assertThatThrownBy(() -> messagingService.listMessages(
                conversation.getId(),
                new Party("user_stranger", "stranger@nku.edu")
        ))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("403");

        // Blocking stops further messages, and unblock (derived delete) restores them
        messagingService.block(SELLER_PARTY, BUYER);

        assertThat(messagingService.listBlocked(SELLER_PARTY)).contains(BUYER);

        assertThatThrownBy(() -> messagingService.sendMessage(
                conversation.getId(),
                new SendMessageRequest("Hello?", null),
                BUYER_PARTY
        ))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("403");

        messagingService.unblock(SELLER_PARTY, BUYER);

        assertThat(messagingService.listBlocked(SELLER_PARTY)).doesNotContain(BUYER);

        assertThat(messagingService.sendMessage(
                conversation.getId(),
                new SendMessageRequest("Still there?", null),
                BUYER_PARTY
        )).isNotNull();

        listingService.delete(listing.getId(), SELLER_PARTY);
    }

    @Test
    void support_resourcesAreSeededAndRequestsStayAnonymous() {
        // The seeder fills in each school's pantry, emergency aid, and counseling
        assertThat(supportService.listResources(null)).isNotEmpty();

        var created = supportService.createRequest(
                com.jonathansoriano.enterprisedevgroupproject.support.dto.AnonymousRequestRequest.builder()
                        .category(com.jonathansoriano.enterprisedevgroupproject.support.SupportCategory.FOOD_PANTRY)
                        .description("Could use groceries this week")
                        .build(),
                BUYER_PARTY
        );

        assertThat(created.getStatus().name()).isEqualTo("OPEN");

        // The public list carries no requester identity — that is what makes it anonymous
        List<?> publicRequests = supportService.listPublicRequests(
                null,
                com.jonathansoriano.enterprisedevgroupproject.support.RequestStatus.OPEN
        );

        assertThat(publicRequests).isNotEmpty();

        assertThat(publicRequests.get(0).getClass().getDeclaredFields())
                .noneMatch(field -> field.getName().toLowerCase().contains("email"));

        // Only the requester sees it under "my requests"
        assertThat(supportService.listMine(BUYER_PARTY))
                .extracting("id")
                .contains(created.getId());

        assertThat(supportService.listMine(SELLER_PARTY))
                .extracting("id")
                .doesNotContain(created.getId());

        supportService.fulfill(created.getId());

        assertThat(supportService.listMine(BUYER_PARTY))
                .filteredOn(r -> r.getId().equals(created.getId()))
                .allMatch(r -> r.getStatus().name().equals("FULFILLED"));
    }

    private PostResponse findPost(Long postId, Party viewer) {
        return postService.list(null, viewer).stream()
                .filter(p -> p.getId().equals(postId))
                .findFirst()
                .orElseThrow();
    }

    private int unreadFor(Party user, Long conversationId) {
        return messagingService.listConversations(user).stream()
                .filter(c -> c.getId().equals(conversationId))
                .findFirst()
                .map(ConversationResponse::getUnreadCount)
                .orElseThrow();
    }

    private ListingImage stagedPhoto(Party owner, String publicId) {
        ListingImage image = new ListingImage();
        image.setOwnerEmail(owner.email());
        image.setOwnerSubject(owner.subject());
        image.setPhotoUrl("https://images.example.test/" + publicId + ".webp");
        image.setPublicId(publicId);
        return listingImageRepository.saveAndFlush(image);
    }

    private void ensureStudentProfile(String email, String firstName, String lastName) {
        Integer count = jdbc.queryForObject(
                "SELECT COUNT(*) FROM student WHERE email = ?",
                Integer.class,
                email
        );

        if (count == null || count == 0) {
            jdbc.update("""
                    INSERT INTO student (first_name, last_name, resident_city, resident_state,
                                         university_id, grade, major, email)
                    VALUES (?, ?, 'Cincinnati', 'OH',
                            (SELECT id FROM university WHERE name = 'University of Cincinnati'),
                            'Senior', 'Computer Science', ?)
                    """, firstName, lastName, email);
        }
    }
}
