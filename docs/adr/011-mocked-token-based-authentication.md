# DEC-011: Mocked Token-Based Authentication

**Status:** Accepted

## Decision

Requests are authenticated with HS256 JWTs carrying `sub`, `role` (`customer` or `staff`), and for Staff, `dealershipId`.

A development-only endpoint `POST /auth/dev-token` issues tokens. It is disabled unless `AUTH_DEV_TOKENS_ENABLED=true`.

The Customer identity used for booking and history access is always taken from the token.

## Consequences

- Authorization rules (BR-013b, BR-015, FR-010) are implemented and testable.
- Real identity management, password handling, and token refresh are out of scope.
