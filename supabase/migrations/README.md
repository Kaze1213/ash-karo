# Active Supabase migrations

Only timestamped, additive migrations belong in this directory.

The old numbered files are intentionally kept in `../bootstrap-reference/`.
They describe a clean-room schema that does not match the existing ASH project and
must not be applied to it. Do not add them back here or run them through the SQL Editor.

The current active migration adds only the compatibility fields and admin support
tables required by the existing-project code adapter. The remaining commerce RPC
compatibility is gated on the one-shot report in
`../EXISTING_PROJECT_PREFLIGHT.sql`.
