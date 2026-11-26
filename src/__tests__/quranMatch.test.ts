import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { arabicKey, buildQuranCorpus, matchQuranLine, matchQuranLines } from '../utils/quranMatch.ts';

// The bundled Tanzil files (public/quran), read as the server reads them
const dir = path.resolve('public', 'quran');
const quranText = fs.readFileSync(path.join(dir, 'quran-uthmani.txt'), 'utf8');
const corpus = buildQuranCorpus(quranText, fs.readFileSync(path.join(dir, 'ur.jalandhry.txt'), 'utf8'));
const ayaLine = (sura: number, aya: number) =>
  quranText.split(/\r?\n/).find((l) => l.startsWith(`${sura}|${aya}|`))!.split('|')[2];

describe('Quran text (Tanzil)', () => {
  it('reads all 6236 ayahs and their translations', () => {
    assert.equal(corpus.ayaStart.size, 6236);
    assert.equal(corpus.translation.size, 6236);
  });

  it('keeps the Bismillah in front of ayah 1 separate', () => {
    const first = corpus.words[corpus.ayaStart.get('2:1')!];
    assert.equal(first.sura, 2);
    assert.equal(first.aya, 1);
    assert.equal(arabicKey(first.text), arabicKey('الم'));
    // Al-Fatiha's Bismillah is its first ayah; At-Tawbah has none
    assert.equal(corpus.words[corpus.ayaStart.get('1:1')!].aya, 1);
    assert.equal(corpus.words[corpus.ayaStart.get('9:1')! - 1].aya, 75, '9:1 follows 8:75 directly (no Bismillah)');
  });

  it('spelling differences do not matter for the lookup key', () => {
    assert.equal(arabicKey('ٱلْعَٰلَمِينَ'), arabicKey('العالمين'));
    assert.equal(arabicKey('ٱلرَّحْمَٰنِ'), arabicKey('الرحمن'));
    assert.equal(arabicKey('الصِّرَٰطَ'), arabicKey('الصراط'));
  });
});

describe('finding a heard line in the Quran', () => {
  it('finds a line written in simple spelling and shows the exact Tanzil text', () => {
    const m = matchQuranLine(corpus, 'الحمد لله رب العالمين')!;
    assert.equal(m.ref, '1:2');
    assert.equal(m.text, `${ayaLine(1, 2)}۝٢`);
    assert.equal(m.plain, ayaLine(1, 2), 'the timing aligner gets the words without the ayah sign');
    assert.match(m.translation, /تعریف/);
  });

  it('finds Surah Al-Ikhlas without any vowel marks', () => {
    assert.equal(matchQuranLine(corpus, 'قل هو الله احد')!.ref, '112:1');
    assert.equal(matchQuranLine(corpus, 'ولم يكن له كفوا احد')!.ref, '112:4');
  });

  it('uses the AI reference only to choose between places with the same words', () => {
    // "Allahu la ilaha illa huwal hayyul qayyum" opens both 2:255 and 3:2
    const kursi = matchQuranLine(corpus, 'الله لا اله الا هو الحي القيوم', { hint: '2:255' })!;
    assert.match(kursi.ref, /^2:255/);
    const imran = matchQuranLine(corpus, 'الله لا اله الا هو الحي القيوم', { hint: '3:2' })!;
    assert.match(imran.ref, /^3:2/);
  });

  it('fixes a wrong AI reference when the words say otherwise', () => {
    assert.equal(matchQuranLine(corpus, 'قل اعوذ برب الفلق', { hint: '114:1' })!.ref, '113:1');
  });

  it('follows a recitation in order and handles an ayah split over two lines', () => {
    const lines = matchQuranLines(corpus, [
      { text: 'بسم الله الرحمن الرحيم' },
      { text: 'الحمد لله رب العالمين' },
      { text: 'الرحمن الرحيم' },
      { text: 'مالك يوم الدين' },
      { text: 'صراط الذين انعمت عليهم' },
      { text: 'غير المغضوب عليهم ولا الضالين' },
    ]);
    assert.deepEqual(lines.map((l) => l.verseRef), ['1:1', '1:2', '1:3', '1:4', '1:7', '1:7']);
    assert.ok(lines.every((l) => l.matched));
    // The two halves of 1:7 together are exactly the Tanzil ayah
    assert.equal(`${lines[4].text} ${lines[5].text}`, ayaLine(1, 7));
    assert.equal(`${lines[4].display} ${lines[5].display}`, `${ayaLine(1, 7)}۝٧`);
    // The ayah sign is joined to the last word, so a line keeps its word count
    assert.equal(lines[5].display!.split(' ').length, lines[5].text.split(' ').length);
  });

  it('labels a Bismillah before another surah as Bismillah, and settles short openings from the next line', () => {
    const lines = matchQuranLines(corpus, [
      { text: 'بسم الله الرحمن الرحيم' },
      { text: 'يس' },
      { text: 'والقرآن الحكيم' },
      { text: 'انك لمن المرسلين' },
    ]);
    assert.deepEqual(lines.map((l) => l.verseRef), ['بسم اللہ', '36:1', '36:2', '36:3']);
    assert.match(lines[0].translation!, /شروع/, 'the Bismillah gets its translation');
  });

  it('never puts a dua, the isti\'adha or "sadaqallah" on a verse', () => {
    assert.equal(matchQuranLine(corpus, 'اللهم انك عفو تحب العفو فاعف عنا'), null);
    assert.equal(matchQuranLine(corpus, 'اعوذ بالله من الشيطان الرجيم'), null);
    assert.equal(matchQuranLine(corpus, 'صدق الله العظيم'), null);
    const [line] = matchQuranLines(corpus, [{ text: 'اللهم انك عفو تحب العفو فاعف عنا', verseRef: '2:286' }]);
    assert.equal(line.matched, false);
    assert.equal(line.verseRef, undefined, 'a guessed reference is dropped');
  });

  it('does not place one or two words anywhere without context', () => {
    assert.equal(matchQuranLine(corpus, 'الرحمن الرحيم'), null);
  });

  it('populates verified English alongside Urdu when an English corpus is loaded', () => {
    const sampleQuran = [
      '1|1|بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ',
      '1|2|ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَـٰلَمِينَ',
    ].join('\n');
    const sampleUr = [
      '1|1|شروع اللہ کے نام سے',
      '1|2|سب تعریفیں اللہ کے لیے ہیں',
    ].join('\n');
    const sampleEn = [
      '1|1|In the name of Allah, the Entirely Merciful, the Especially Merciful.',
      '1|2|[All] praise is [due] to Allah, Lord of the worlds -',
    ].join('\n');
    const biCorpus = buildQuranCorpus(sampleQuran, sampleUr, sampleEn);
    const matched = matchQuranLines(biCorpus, [{ text: 'الحمد لله رب العالمين' }]);
    assert.equal(matched[0].matched, true);
    assert.equal(matched[0].verseRef, '1:2');
    assert.equal(matched[0].translation, 'سب تعریفیں اللہ کے لیے ہیں');
    assert.equal(matched[0].translationEn, '[All] praise is [due] to Allah, Lord of the worlds -');
  });
});
