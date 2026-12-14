# Normalization Notes

The legacy transactional data is separated into entities rather than storing repeated lists in one row.

- **UNF:** A conceptual property/reservation record may contain repeated room, facility, photo, payment, and review details.
- **1NF:** Each stored field is atomic. Photos, rooms, facilities, payments, reviews, and reservations are separate rows.
- **2NF:** The M:N relationship between properties and facilities is resolved by `house_amenities`; its composite key depends on both parent keys. Favorites also use a composite key.
- **3NF:** Descriptive data about users, properties, rooms, and amenities is stored in its own table. Transaction rows reference those entities; repeated historical display fields are retained only as explicit reservation/review snapshots for historical accuracy, not as current master data.

For the final bound report, include a worked attribute-level UNF→1NF→2NF→3NF example based on the actual reservation dataset and validate the final ERD against the live Supabase schema.
