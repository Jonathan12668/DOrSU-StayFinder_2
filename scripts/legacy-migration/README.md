# Legacy data migration utility

The archive does not include a MySQL database dump, so no automatic record import is possible yet. Export tables to CSV and follow `docs/DATA_MIGRATION_PLAN.md`. A safe migration requires a legacy integer-ID → UUID crosswalk for every referenced entity. Do not import without a verified backup and staging run.
