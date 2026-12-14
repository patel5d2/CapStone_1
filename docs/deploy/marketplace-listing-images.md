
# Marketplace listing image migration

## Before deployment

The marketplace image implementation replaces the legacy `listing_photo`
table with `listing_image`.

Production and development PostgreSQL databases must be migrated before
deploying the backend version that expects the new table.

## Migration steps

1. Back up the PostgreSQL database.
2. Verify that the legacy `listing_photo` table exists and contains
   `listing_id` and `photo_url`.
3. Run `V_marketplace_listing_images.sql` against the target database.
4. Verify that the migration completed successfully.
5. Verify that existing listing photos are now present in `listing_image`.
6. Deploy the backend application.
7. Confirm Hibernate schema validation succeeds.
8. Verify that existing marketplace listings still display their photos.

## Important notes

- Existing Cloudinary URLs are copied without re-uploading the images.
- Existing Cloudinary public IDs cannot be reconstructed from the legacy
  schema and are initially stored as NULL.
- Existing user-selected photo ordering cannot be recovered. Migrated
  photos receive a deterministic order based on their URL.
- Do not deploy the new backend before applying the PostgreSQL migration.
- Keep a database backup until the migrated marketplace has been verified.
