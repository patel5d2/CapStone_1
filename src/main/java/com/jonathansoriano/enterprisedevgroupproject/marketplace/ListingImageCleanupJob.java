
package com.jonathansoriano.enterprisedevgroupproject.marketplace;

import com.jonathansoriano.enterprisedevgroupproject.image.CloudinaryClient;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;

@Component
@Profile("!test")
public class ListingImageCleanupJob {

    private static final Logger log =
            LoggerFactory.getLogger(ListingImageCleanupJob.class);

    private final CloudinaryClient cloudinary;
    private final ListingImageRepository imageRepository;

    public ListingImageCleanupJob(
            CloudinaryClient cloudinary,
            ListingImageRepository imageRepository) {
        this.cloudinary = cloudinary;
        this.imageRepository = imageRepository;
    }

    @Scheduled(fixedDelayString = "${marketplace.images.cleanup-interval-ms:3600000}")
    @Transactional
    public void cleanupStaleImages() {
        if (!cloudinary.configured()) {
            return;
        }

        Instant cutoff = Instant.now().minus(24, ChronoUnit.HOURS);

        List<ListingImage> staleImages =
                imageRepository.findAllByListingIsNullAndCreatedAtBefore(cutoff);

        for (ListingImage image : staleImages) {
            try {
                if (image.getPublicId() != null
                        && !image.getPublicId().isBlank()) {
                    cloudinary.delete(image.getPublicId());
                }

                imageRepository.delete(image);

            } catch (Exception ex) {
                log.warn(
                        "Could not clean up stale listing image {}",
                        image.getId(),
                        ex
                );
            }
        }

        if (!staleImages.isEmpty()) {
            log.info("Cleaned up {} stale unattached listing images.",
                    staleImages.size());
        }
    }
}

