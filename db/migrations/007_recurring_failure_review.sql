ALTER TABLE recurrence_occurrences
 ADD COLUMN closed_without_verification_at timestamptz,
 ADD CONSTRAINT recurrence_failure_review_linked
 CHECK (closed_without_verification_at IS NULL OR state = 'linked');
