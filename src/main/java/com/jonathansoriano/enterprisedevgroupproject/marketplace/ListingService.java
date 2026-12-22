
package com.jonathansoriano.enterprisedevgroupproject.marketplace;

import com.jonathansoriano.enterprisedevgroupproject.identity.Party;
import com.jonathansoriano.enterprisedevgroupproject.marketplace.dto.ListingImageResponse;
import com.jonathansoriano.enterprisedevgroupproject.marketplace.dto.ListingRequest;
import com.jonathansoriano.enterprisedevgroupproject.marketplace.dto.ListingResponse;
import com.jonathansoriano.enterprisedevgroupproject.marketplace.dto.ReportRequest;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Listings, favorites and reports, owned by the Clerk subject (ADR-012, marketplace slice).
 * Every caller is a Party from CallerIdentity#caller; ownership is decided
 * by Party#owns on the stored subject, never by address.
 */
@Service
public class ListingService {

    private static final int LISTING_PAGE_SIZE = 50;

    private final ListingRepository listingRepository;
    private final ListingFavoriteRepository favoriteRepository;
    private final ListingReportRepository reportRepository;
    private final ListingImageRepository imageRepository;
    private final ListingImageCleanupService imageCleanupService;

    public ListingService(
            ListingRepository listingRepository,
            ListingFavoriteRepository favoriteRepository,
            ListingReportRepository reportRepository,
            ListingImageRepository imageRepository,
            ListingImageCleanupService imageCleanupService) {

        this.listingRepository = listingRepository;
        this.favoriteRepository = favoriteRepository;
        this.reportRepository = reportRepository;
        this.imageRepository = imageRepository;
        this.imageCleanupService = imageCleanupService;
    }

    @Transactional(readOnly = true)
    public List<ListingResponse> search(
            ListingCategory category,
            ListingType listingType,
            ListingStatus status,
            Long schoolId,
            String courseCode,
            String keyword,
            Party requester) {

        Pageable pageable = PageRequest.of(0, LISTING_PAGE_SIZE);

        long start = System.nanoTime();

        Page<Listing> page = listingRepository.search(
                category,
                listingType,
                status,
                schoolId,
                courseCode,
                keyword,
                pageable
        );

        System.out.println(
                "MARKETPLACE SEARCH: repository returned "
                        + page.getNumberOfElements()
                        + " of " + page.getTotalElements()
                        + " listings in "
                        + ((System.nanoTime() - start) / 1_000_000)
                        + " ms"
        );

        Set<Long> favoritedIds = favoritedListingIds(requester);

        long mappingStart = System.nanoTime();

        List<ListingResponse> result = page.getContent().stream()
                .map(listing -> toResponse(listing, favoritedIds))
                .collect(Collectors.toList());

        System.out.println(
                "MARKETPLACE SEARCH: DTO mapping completed in "
                        + ((System.nanoTime() - mappingStart) / 1_000_000)
                        + " ms"
        );

        return result;
    }

    @Transactional(readOnly = true)
    public ListingResponse get(Long id, Party requester) {
        Listing listing = findOrThrow(id);
        return toResponse(listing, favoritedListingIds(requester));
    }

    @Transactional(readOnly = true)
    public List<ListingResponse> myListings(Party seller) {
        Pageable pageable = PageRequest.of(0, LISTING_PAGE_SIZE);

        long start = System.nanoTime();

        Page<Listing> page =
                listingRepository.findBySellerSubjectOrderByCreatedAtDesc(
                        seller.subject(),
                        pageable
                );

        System.out.println(
                "MY LISTINGS: repository returned "
                        + page.getNumberOfElements()
                        + " of " + page.getTotalElements()
                        + " listings in "
                        + ((System.nanoTime() - start) / 1_000_000)
                        + " ms"
        );

        long mappingStart = System.nanoTime();

        Set<Long> favoritedIds = favoritedListingIds(seller);

        List<ListingResponse> result = page.getContent().stream()
                .map(listing -> toResponse(listing, favoritedIds))
                .collect(Collectors.toList());

        System.out.println(
                "MY LISTINGS: DTO mapping completed in "
                        + ((System.nanoTime() - mappingStart) / 1_000_000)
                        + " ms"
        );

        return result;
    }

    @Transactional(readOnly = true)
    public List<ListingResponse> myFavorites(Party user) {
        List<Long> favoritedIds = favoriteRepository
                .findByUserSubjectOrderByCreatedAtDesc(user.subject())
                .stream()
                .map(ListingFavorite::getListingId)
                .collect(Collectors.toList());

        Set<Long> favoritedSet = Set.copyOf(favoritedIds);

        return listingRepository.findAllById(favoritedIds)
                .stream()
                .map(listing -> toResponse(listing, favoritedSet))
                .collect(Collectors.toList());
    }

    @Transactional
    public ListingResponse create(ListingRequest request, Party seller) {
        requireAllowedType(request);

        Listing listing = Listing.builder()
                .sellerEmail(seller.email())
                .sellerSubject(seller.subject())
                .title(request.getTitle())
                .description(request.getDescription())
                .category(request.getCategory())
                .listingType(request.getListingType())
                .status(ListingStatus.AVAILABLE)
                .price(request.getListingType() == ListingType.FREE
                        || request.getListingType() == ListingType.LOOKING_FOR
                        ? null : request.getPrice())
                .courseCode(request.getCourseCode())
                .schoolId(request.getSchoolId())
                .build();

        List<ListingImage> images = resolveImages(
                request.getPhotoIds(),
                seller,
                null,
                request.getListingType()
        );

        for (int i = 0; i < images.size(); i++) {
            ListingImage image = images.get(i);
            image.setPosition(i);
            image.setListing(listing);
            listing.getPhotos().add(image);
        }

        Listing saved = listingRepository.save(listing);

        return toResponse(saved, Set.of());
    }

    @Transactional
    public ListingResponse update(
            Long id,
            ListingRequest request,
            Party requester) {

        Listing listing = findOrThrow(id);
        requireOwner(listing, requester);
        requireAllowedType(request);

        List<ListingImage> newImages = resolveImages(
                request.getPhotoIds(),
                requester,
                id,
                request.getListingType()
        );

        Set<String> retainedIds = newImages.stream()
                .map(ListingImage::getId)
                .collect(Collectors.toSet());

        List<String> removedPublicIds = listing.getPhotos().stream()
                .filter(image -> !retainedIds.contains(image.getId()))
                .map(ListingImage::getPublicId)
                .filter(publicId -> publicId != null && !publicId.isBlank())
                .collect(Collectors.toList());

        listing.setTitle(request.getTitle());
        listing.setDescription(request.getDescription());
        listing.setCategory(request.getCategory());
        listing.setListingType(request.getListingType());
        listing.setPrice(request.getListingType() == ListingType.FREE
                || request.getListingType() == ListingType.LOOKING_FOR
                ? null : request.getPrice());
        listing.setCourseCode(request.getCourseCode());
        listing.setSchoolId(request.getSchoolId());

        // Remove only images that are no longer retained.
        listing.getPhotos().removeIf(
                image -> !retainedIds.contains(image.getId())
        );

        // Add new images only when they are not already attached.
        for (int i = 0; i < newImages.size(); i++) {
            ListingImage image = newImages.get(i);
            image.setPosition(i);

            boolean alreadyAttached = listing.getPhotos().stream()
                    .anyMatch(existing -> existing.getId().equals(image.getId()));

            if (!alreadyAttached) {
                image.setListing(listing);
                listing.getPhotos().add(image);
            }
        }

        // Ensure retained images have the requested order.
        for (int i = 0; i < newImages.size(); i++) {
            newImages.get(i).setPosition(i);
        }

        Listing saved = listingRepository.save(listing);

        // Delete removed remote images only after the database transaction commits.
        imageCleanupService.deleteAfterCommit(removedPublicIds);

        return toResponse(saved, favoritedListingIds(requester));
    }

    @Transactional
    public void delete(Long id, Party requester) {
        Listing listing = findOrThrow(id);
        requireOwner(listing, requester);

        List<String> publicIds = listing.getPhotos().stream()
                .map(ListingImage::getPublicId)
                .filter(publicId -> publicId != null && !publicId.isBlank())
                .collect(Collectors.toList());

        listingRepository.delete(listing);

        // Schedule remote image cleanup after the database transaction commits.
        imageCleanupService.deleteAfterCommit(publicIds);
    }

    @Transactional
    public ListingResponse markSold(Long id, Party requester) {
        Listing listing = findOrThrow(id);
        requireOwner(listing, requester);

        listing.setStatus(ListingStatus.SOLD);

        return toResponse(
                listingRepository.save(listing),
                favoritedListingIds(requester)
        );
    }

    @Transactional
    public void favorite(Long id, Party user) {
        findOrThrow(id);

        if (favoriteRepository
                .findByListingIdAndUserSubject(id, user.subject())
                .isPresent()) {
            return;
        }

        try {
            favoriteRepository.saveAndFlush(
                    ListingFavorite.builder()
                            .listingId(id)
                            .userEmail(user.email())
                            .userSubject(user.subject())
                            .build()
            );
        } catch (DataIntegrityViolationException collision) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "This listing is already saved under your address by a previous account."
            );
        }
    }

    @Transactional
    public void unfavorite(Long id, Party user) {
        favoriteRepository.deleteByListingIdAndUserSubject(id, user.subject());
    }

    public void report(Long id, ReportRequest request, Party reporter) {
        findOrThrow(id);

        reportRepository.save(
                ListingReport.builder()
                        .listingId(id)
                        .reporterEmail(reporter.email())
                        .reporterSubject(reporter.subject())
                        .reason(request.getReason())
                        .build()
        );
    }

    /**
     * Resolves requested image IDs in the requested order.
     * Images must belong to the requesting Clerk identity and must not
     * already be attached to a different listing.
     *
     * LOOKING_FOR listings may have zero photos. All other listing types
     * require at least one photo.
     */
    private List<ListingImage> resolveImages(
            List<String> requestedIds,
            Party requester,
            Long currentListingId,
            ListingType listingType) {

        List<String> photoIds = requestedIds == null
                ? List.of()
                : requestedIds;

        boolean photosRequired = listingType != ListingType.LOOKING_FOR;

        if ((photosRequired && photoIds.size() < ListingRequest.MIN_PHOTOS)
                || photoIds.size() > ListingRequest.MAX_PHOTOS) {

            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    photosRequired
                            ? "A listing must have between 1 and "
                            + ListingRequest.MAX_PHOTOS + " photos."
                            : "A listing cannot have more than "
                            + ListingRequest.MAX_PHOTOS + " photos."
            );
        }

        if (new HashSet<>(photoIds).size() != photoIds.size()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Duplicate photo IDs are not allowed."
            );
        }

        if (photoIds.isEmpty()) {
            return List.of();
        }

        List<ListingImage> found = imageRepository.findAllById(photoIds);

        if (found.size() != photoIds.size()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "One or more photos could not be found."
            );
        }

        Map<String, ListingImage> byId = found.stream()
                .collect(Collectors.toMap(
                        ListingImage::getId,
                        Function.identity()
                ));

        List<ListingImage> ordered = new ArrayList<>();

        for (String imageId : photoIds) {
            ListingImage image = byId.get(imageId);

            if (image == null
                    || !requester.owns(image.getOwnerSubject())) {

                throw new ResponseStatusException(
                        HttpStatus.FORBIDDEN,
                        "You cannot attach a photo uploaded by another user."
                );
            }

            Listing attachedListing = image.getListing();

            if (attachedListing != null
                    && (currentListingId == null
                    || !currentListingId.equals(attachedListing.getId()))) {

                throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "A photo is already attached to another listing."
                );
            }

            ordered.add(image);
        }

        return ordered;
    }

    /** 400 for a combination the category does not allow. */
    private static void requireAllowedType(ListingRequest request) {
        ListingCategory category = request.getCategory();
        ListingType type = request.getListingType();

        if (category != null && type != null && !category.allows(type)) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    category + " listings cannot use listing type " + type
            );
        }
    }

    private Listing findOrThrow(Long id) {
        return listingRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND,
                        "Listing not found: " + id
                ));
    }

    /** Ownership is determined by the stored Clerk subject, never by email. */
    private void requireOwner(Listing listing, Party requester) {
        if (!requester.owns(listing.getSellerSubject())) {
            throw new ResponseStatusException(
                    HttpStatus.FORBIDDEN,
                    "Only the seller can modify this listing"
            );
        }
    }

    private Set<Long> favoritedListingIds(Party user) {
        if (user == null) {
            return Set.of();
        }

        return favoriteRepository
                .findByUserSubjectOrderByCreatedAtDesc(user.subject())
                .stream()
                .map(ListingFavorite::getListingId)
                .collect(Collectors.toSet());
    }

    private ListingResponse toResponse(
            Listing listing,
            Set<Long> favoritedIds) {

        List<ListingImageResponse> photos = listing.getPhotos().stream()
                .map(image -> ListingImageResponse.builder()
                        .id(image.getId())
                        .photoUrl(image.getPhotoUrl())
                        .build())
                .collect(Collectors.toList());

        return ListingResponse.builder()
                .id(listing.getId())
                .sellerEmail(listing.getSellerEmail())
                .title(listing.getTitle())
                .description(listing.getDescription())
                .category(listing.getCategory())
                .listingType(listing.getListingType())
                .status(listing.getStatus())
                .price(listing.getPrice())
                .courseCode(listing.getCourseCode())
                .schoolId(listing.getSchoolId())
                .photos(photos)
                .favorited(favoritedIds.contains(listing.getId()))
                .createdAt(listing.getCreatedAt())
                .updatedAt(listing.getUpdatedAt())
                .build();
    }
}
