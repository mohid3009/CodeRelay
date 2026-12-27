# Connecting native UI to state

VS Code calls the extension when a command or provider is needed. The extension supplies rows and reacts to events.

## Trace the implementation

- [apps/extension/package.json](../../apps/extension/package.json)
- [apps/extension/src/extension.ts](../../apps/extension/src/extension.ts)
- [apps/extension/src/views.ts](../../apps/extension/src/views.ts)

activate iterates contributed commands, registers Files and Timeline, and puts disposables in context subscriptions. Sidebar.rows derives content from the current state. refresh updates context keys and the status bar.

## Why it works and what it costs

Native tree items and commands inherit keyboard navigation and theme conventions. A webview would allow a richer layout but require a separate rendering model and script security controls.

## Failure to watch for

A missing contribution prevents discoverability. A forgotten disposable can leave a listener responding twice after recreation.

## Exercise

Add a local command that reports the shared file count without exposing names. Test it in both profiles.

## Interview practice

**Is command visibility an authorization check?**

Visibility is a usability aid. A caller can still construct a network request. Session.handle checks the authenticated member before allowing operations regardless of which UI initiated them.

[Back to the codebase guide](../../CODEBASE_GUIDE.md)
