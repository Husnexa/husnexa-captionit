# Quran text and Urdu translation

Both files come from the Tanzil Project (https://tanzil.net) and are kept exactly as downloaded,
each with its own copyright notice at the end. Do not edit them.

- `quran-uthmani.txt`: Tanzil Quran Text (Uthmani, version 1.1), "sura|aya|text" per line.
  Licence: Creative Commons Attribution 3.0. Verbatim copies only; the source (Tanzil Project)
  must be shown in the app with a link to tanzil.net (Help menu → "Quran text: Tanzil Project").
  This export puts the Bismillah in front of the first ayah of every surah except 1 and 9;
  `src/utils/quranMatch.ts` treats that Bismillah as its own line when matching.
- `ur.jalandhry.txt`: Urdu translation by Fateh Muhammad Jalandhry (ur.jalandhry), from
  https://tanzil.net/trans/. Tanzil's translations are for non-commercial use only; other
  use needs the translator's or publisher's permission.
- `en.sahih.txt`: English translation by Sahih International (en.sahih), from
  https://tanzil.net/trans/. Tanzil's translations are for non-commercial use only.

Used by Quran Tilawat mode: the AI only says which ayah is recited; the text and translation
shown in the captions come from these files.
