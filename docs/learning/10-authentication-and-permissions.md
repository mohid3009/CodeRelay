# Separating identity and authority

A nickname is for people. A credential proves possession of access, and a server-side role decides which requests are allowed.

## Trace the implementation

- [apps/server/src/session.ts](../../apps/server/src/session.ts)
- [packages/protocol/index.ts](../../packages/protocol/index.ts)
- [apps/extension/src/extension.ts](../../apps/extension/src/extension.ts)

Session.connect checks the temporary link and issues independent random credentials. Session.handle uses the connection-bound member, including its epoch. changed stores the resume token in SecretStorage.

## Why it works and what it costs

Short-lived invitations keep account setup optional. An identity provider would support organizational revocation and auditing but require extra infrastructure.

## Failure to watch for

A removed participant may still possess a valid shared invitation. Revoke it and lock the room if new entries must stop.

## Exercise

Use the session tests to verify that locking blocks a new guest while an existing identity can resume.

## Interview practice

**What makes a replayed role field ineffective?**

The role is looked up in server memory from the authenticated member. New guest roles come from the invitation. Changing the client schema or manipulating a UI context key never changes the server member.

[Back to the codebase guide](../../CODEBASE_GUIDE.md)
