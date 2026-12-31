---
type: devlog
day: 82
created: "2026-12-31"
title: "Day 82 — Whole thumbnails, smaller topics"
date: "2026-12-31"
phase: Growth
---

# Day 82 — Whole thumbnails, smaller topics

- A small picture is shown whole. What it leaves of the frame is the same picture, blurred; one within an eighth of the frame's shape fills it (`Thumb`). Used on Home, All clips, Search, Your week and Topics.
- The frame is 88 × 50, near a video's shape, so most pictures fill it.
- A Reddit post with a picture shows it; one without has the Reddit logo on orange.
- Topic badges are 32 high instead of 44, and as easy to tap.

**Learned:** in a browser, react-native-web's `onLoad` comes after the image is decoded, when the event no longer has its `target`: ask `Image.getSize`.
