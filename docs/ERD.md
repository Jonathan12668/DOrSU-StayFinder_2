# Crow's Foot ERD

Use `supabase/schema.sql` as the source of truth when producing the final graphical ERD in dbdiagram.io or draw.io. Core relationships:

- profiles 1—many boarding_houses
- boarding_houses 1—many rooms
- boarding_houses many—many amenities through house_amenities
- boarding_houses 1—many house_photos
- profiles many—many boarding_houses through favorites
- profiles 1—many reservations; rooms 1—many reservations
- reservations 1—many payments
- reservations 1—zero/one reviews
- rooms 1—many tenant_occupancies
- profiles 1—many reports and notifications

The final ERD should be regenerated from the deployed schema and checked for exact names and cardinalities before printing.
