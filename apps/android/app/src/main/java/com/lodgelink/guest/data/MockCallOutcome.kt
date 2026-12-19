package com.lodgelink.guest.data

/**
 * Developer-only call outcomes driven by the dev menu. It lives in the main source set because the
 * release variant still needs the type, while the mock environment itself stays in src/debug.
 */
enum class MockCallOutcome {
    ACCEPT,
    DECLINE,
    BUSY,
    NO_ANSWER,
    RECONNECTING
}
