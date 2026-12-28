import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanArName, cleanEnName, removeArabicDiacritics, normalizeArabicSearch, matchesSurahQuery, getFirstLetterHint } from '../lib/arabic.js';

test('cleanArName and cleanEnName strip prefixes cleanly', () => {
  assert.equal(cleanArName('سُورَةُ النَّاسِ'), 'النَّاسِ');
  assert.equal(cleanArName('سورة الملك'), 'الملك');
  assert.equal(cleanEnName('Al-Munaafiqoon'), 'Munaafiqoon');
  assert.equal(cleanEnName('Surah An-Naas'), 'Naas');
});

test('removeArabicDiacritics and normalizeArabicSearch handle Uthmani marks and Alef Wasla', () => {
  assert.equal(removeArabicDiacritics('إِذَا جَآءَكَ ٱلْمُنَٰفِقُونَ ۗ'), 'إذا جاءك المنفقون');
  assert.equal(normalizeArabicSearch('سُورَةُ الإِخْلَاصِ'), 'سوره الاخلاص');
  assert.equal(normalizeArabicSearch('سُورَةُ النَّاسِ'), 'سوره الناس');
});

test('matchesSurahQuery matches number, transliteration, English meaning, and untashkeeled Arabic', () => {
  const nas = { n: 114, name: 'An-Naas', ar: 'سُورَةُ النَّاسِ', en: 'Mankind' };
  const mulk = { n: 67, name: 'Al-Mulk', ar: 'سُورَةُ المُلْكِ', en: 'The Sovereignty' };
  const ikhlas = { n: 112, name: 'Al-Ikhlaas', ar: 'سُورَةُ الإِخْلَاصِ', en: 'The Sincerity' };
  assert.equal(matchesSurahQuery(nas, ''), true);
  assert.equal(matchesSurahQuery(mulk, '67'), true);
  assert.equal(matchesSurahQuery(mulk, 'mulk'), true);
  assert.equal(matchesSurahQuery(mulk, 'الملك'), true);
  assert.equal(matchesSurahQuery(nas, 'الناس'), true);
  assert.equal(matchesSurahQuery(nas, 'Mankind'), true);
  assert.equal(matchesSurahQuery(ikhlas, 'الاخلاص'), true);
  assert.equal(matchesSurahQuery(nas, 'الملك'), false);
});

test('getFirstLetterHint skips standalone Uthmani waqf and section signs', () => {
  const verse = 'قُلْ أَعُوذُ ۗ بِرَبِّ ۞ ٱلنَّاسِ ۩';
  assert.equal(getFirstLetterHint(verse), 'ق… أ… ب… ٱ…');
  assert.equal(getFirstLetterHint('ۗ ۞ ۩'), '');
});
