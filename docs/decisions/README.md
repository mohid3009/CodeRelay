# Accepted architecture decisions

## 001 — Virtual copies

Direct write-through would turn an editor action into a local disk modification. Files uses a virtual provider and explicit exports. This sacrifices transparent project builds and requires Save As.

## 002 — One CRDT per stable identity

A single project document would simplify snapshots but force unrelated file transfers. Separate documents allow lazy subscriptions. A versioned tree serializes namespace changes. Renames retain causal history.

## 003 — Second replica for the editor

A single mutable replica can lose the meaning of cursor offsets while an edit is pending. The mirror preserves the observed version. The cost is memory for another copy and extra event handling.

## 004 — Whole-session snapshots

Simple upserts keep SQLite and PostgreSQL logically equivalent. Persistent mode now holds responses until the database succeeds. A dedicated PostgreSQL connection holds the advisory writer lock and optional Redis coordinates standby selection. Whole-room updates increase write amplification and cross-room latency under load.

## 005 — Native interface

Tree views, quick picks and content providers support themes and keyboard access without browser scripts. Chat snippets remain plain text. Native views have limited control over typography and timeline layout.
