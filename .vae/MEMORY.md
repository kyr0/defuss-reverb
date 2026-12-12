# Agent memory

<!-- One tagged line per durable fact NOT derivable from code, git or docs:
- VERIFIED[scope] fact BC evidence
- HYPOTHESIS[scope] claim BC observation; falsifier=`cmd`
- UNKNOWN[scope] gap BC missing evidence
[scope] = the narrowest path|module|command|condition the evidence covers, not a topic: the entry decides nothing
outside it, and recurrence inside one subsystem never widens it.
Every line carries its BC and stays within 240 chars. Replace stale lines instead of appending.
Mechanizable lessons belong in tests or .vae/VERIFY.py.
Budget 4 KiB (`vae.py doctor --repo .`); entries are injected at session start. -->
- VERIFIED[make native, macOS CLT 2026-12] ld rejects MacOSX27.0.sdk (tapi: unknown architecture arm64e.x1); SDKROOT=.../MacOSX26.5.sdk in .env links BC observed 2026-12-10
- VERIFIED[make e2e, tests/browser.py, tests/docs.py] bind 127.0.0.1 ports; the Claude Code sandbox denies that (EPERM), so run them unsandboxed BC observed 2026-12-10
- VERIFIED[vendor/] gitignored local CloudSeedCore checkout, reference only; rule build.no-vendor keeps code off it BC clean-clone build failed in tables.py
