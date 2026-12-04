# Grammeron

Grammeron is a local-first desktop writing assistant and translator with explicit user-approved edits and configurable local or cloud backends.

## Language

**Provider Registry**:
The canonical catalog of supported checking and translation providers, their capabilities, and their configuration descriptors.
_Avoid_: Provider config map, backend list

**Provider Dispatch**:
The central routing layer that executes checking, translation, connection tests, and language discovery while enforcing cross-cutting policies.
_Avoid_: Provider service, router

**Check Adapter**:
An execution backend that inspects a draft and returns spelling, grammar, punctuation, style, or synonym suggestions.
_Avoid_: Grammar service, checker handler

**Translate Adapter**:
An execution backend that translates source text between a source and target language.
_Avoid_: Translator service, translation handler

**Offline-Only Mode**:
The privacy constraint that blocks all external network calls and restricts execution to on-device or loopback adapters.
_Avoid_: Airplane mode, local mode
