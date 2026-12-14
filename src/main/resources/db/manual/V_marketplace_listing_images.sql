
-- CampusBridge: migrate legacy listing_photo records to listing_image.
--
-- Run against PostgreSQL (Aiven) before deploying the backend version
-- that expects the listing_image entity.
--
-- Existing Cloudinary URLs are preserved. Existing public IDs are not
-- reconstructed because the legacy table only stores photo_url.
--
-- Legacy photo ordering cannot be recovered from listing_photo, so
-- photos receive a deterministic order based on photo_url.

BEGIN;

CREATE TABLE listing_image (
                               id            varchar(36) PRIMARY KEY,
                               listing_id    bigint REFERENCES listing(id) ON DELETE CASCADE,
                               owner_email   varchar(255) NOT NULL,
                               owner_subject varchar(255),
                               photo_url     varchar(255) NOT NULL,
                               public_id     varchar(255),
                               position      integer NOT NULL DEFAULT 0,
                               created_at    timestamp(6) with time zone NOT NULL
);

CREATE INDEX idx_listing_image_listing
    ON listing_image (listing_id);

CREATE INDEX idx_listing_image_owner
    ON listing_image (owner_email);

CREATE INDEX idx_listing_image_owner_subject
    ON listing_image (owner_subject);

-- Copy existing listing photos and derive their ownership from listing.
INSERT INTO listing_image (
    id,
    listing_id,
    owner_email,
    owner_subject,
    photo_url,
    public_id,
    position,
    created_at
)
SELECT
    gen_random_uuid()::varchar(36),
    lp.listing_id,
    l.seller_email,
    l.seller_subject,
    lp.photo_url,
    NULL,
    (ROW_NUMBER() OVER (
        PARTITION BY lp.listing_id
        ORDER BY lp.photo_url
    ) - 1)::integer,
            CURRENT_TIMESTAMP
FROM listing_photo lp
         INNER JOIN listing l ON l.id = lp.listing_id
WHERE lp.photo_url IS NOT NULL
  AND TRIM(lp.photo_url) <> '';

-- Abort rather than silently lose legacy photo records.
DO $$
DECLARE
old_count bigint;
    new_count bigint;
BEGIN
SELECT COUNT(*)
INTO old_count
FROM listing_photo
WHERE photo_url IS NOT NULL
  AND TRIM(photo_url) <> '';

SELECT COUNT(*)
INTO new_count
FROM listing_image;

IF old_count <> new_count THEN
        RAISE EXCEPTION
            'Listing photo migration count mismatch: old %, new %',
            old_count,
            new_count;
END IF;
END $$;

-- Remove the old table only after the migration count check succeeds.
DROP TABLE listing_photo;

COMMIT;
