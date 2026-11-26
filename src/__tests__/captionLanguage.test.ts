import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isCaptionLanguage, languageLabel, suggestLanguageFromName } from '../utils/captionLanguage.ts';

describe('caption language', () => {
  it('suggests Quran Tilawat, Arabic Dua or Punjabi from the file name', () => {
    assert.equal(suggestLanguageFromName('Surah Yaseen beautiful voice.mp4')?.id, 'quran');
    assert.equal(suggestLanguageFromName('tilawat_e_quran_2024.mov')?.id, 'quran');
    assert.equal(suggestLanguageFromName('سورة الرحمن.mp4')?.id, 'quran');
    assert.equal(suggestLanguageFromName("Allahumma innaka 'afuwwun tuhibbul-'afwa, fa'fu 'anna.mp4")?.id, 'ar-dua');
    assert.equal(suggestLanguageFromName('New Naat 2025.mp4')?.id, 'ar-dua');
    assert.equal(suggestLanguageFromName('punjabi-tappe.mp4')?.id, 'pa-Arab');
  });

  it('says why it suggests something', () => {
    assert.match(suggestLanguageFromName('Surah Mulk.mp4')!.why, /surah/);
  });

  it('suggests nothing when the name says nothing', () => {
    assert.equal(suggestLanguageFromName('VID_20251124_201533.mp4'), null);
    assert.equal(suggestLanguageFromName('Sample.mp4'), null);
    // a word that only contains a hint inside it does not count
    assert.equal(suggestLanguageFromName('mysurahouse-vlog.mp4'), null);
  });

  it('knows the saved language ids and names them', () => {
    assert.ok(isCaptionLanguage('quran'));
    assert.ok(isCaptionLanguage('en'));
    assert.ok(isCaptionLanguage('pa'), 'old projects may say pa');
    assert.ok(!isCaptionLanguage('xx'));
    assert.equal(languageLabel('en'), 'English');
    assert.equal(languageLabel('ar-dua'), 'Arabic Dua / Naat');
    assert.equal(languageLabel(undefined), null);
  });
});
