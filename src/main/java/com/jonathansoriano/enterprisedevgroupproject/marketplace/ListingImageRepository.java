
package com.jonathansoriano.enterprisedevgroupproject.marketplace;

import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;

public interface ListingImageRepository
        extends JpaRepository<ListingImage, String> {

    long countByOwnerSubjectAndListingIsNull(String ownerSubject);

    List<ListingImage> findAllByListingIsNullAndCreatedAtBefore(
            Instant cutoff
    );
}


