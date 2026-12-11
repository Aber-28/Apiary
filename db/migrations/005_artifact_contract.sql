-- An optional immutable-by-service, operator-approved artifact contract.
ALTER TABLE tasks ADD COLUMN artifact_contract jsonb;
ALTER TABLE tasks ADD CONSTRAINT artifact_contract_shape CHECK (
 artifact_contract IS NULL OR (
 jsonb_typeof(artifact_contract)='object' AND
 artifact_contract ?& ARRAY['relativePath','expectedSha256','workerId','workspace'] AND
 artifact_contract->>'expectedSha256' ~ '^[0-9a-f]{64}$'
 )
);
