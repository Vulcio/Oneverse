# The phone and tablet apps are native, and run core's own song code

Decided 2026-12-26 (#165, #171), replacing October's plan to write the song logic again in Swift and in Kotlin. The
Songverse app is for musicians: reading, practising and playing, with or without network. Its screens and its sound are
native (Swift and SwiftUI on iPad and iPhone, Kotlin and Compose on Android), because that's where a browser is slow on
old devices and weak in the background.

- **What a song looks like is asked of `@oneverse/core`**, built as one file and run inside the app by JavaScriptCore
  (iOS) or QuickJS (Android): a song goes in as JSON, what to draw comes out. Core changes almost every day; two more
  copies would always be behind. Of the 1,399 shared cases, 1,389 passed in JavaScriptCore as an iOS app runs it, and
  the other 10 only miss `URL`.
- **Making things stays on the web**, opened inside the app already signed in: the song editor first, so editing
  together has one implementation, then sets' editing, teams, calendar, settings and admin.
- **iPad and iPhone first**, Android built from it. The apps live in this repository, so a change to a song's format
  changes them in the same commit.

What core answers too slowly on an old device is written natively, and checked against the shared cases
(`packages/core/conformance/`). The first step, one set on an old iPad, says whether the rest is built.

## Considered Options

- The web app in a wrapper: as slow as the web, and refused by Apple as a repackaged website.
- React Native: shares the most, but the chart and the sound would need native parts anyway.
- Kotlin Multiplatform, or Swift on both: sound, but still a second copy of core.
