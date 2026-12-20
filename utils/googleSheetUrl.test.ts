import { describe, expect, it } from 'vitest';
import { extractGoogleSheetId, isGoogleSheetUrl } from './googleSheetUrl';

describe('extractGoogleSheetId', () => {
  it('reads the id from a Google Sheets link', () => {
    expect(
      extractGoogleSheetId('https://docs.google.com/spreadsheets/d/abc_123-XYZ')
    ).toBe('abc_123-XYZ');
    expect(
      extractGoogleSheetId(
        ' https://docs.google.com/spreadsheets/u/2/d/abcdefghij/edit?usp=sharing#gid=0 '
      )
    ).toBe('abcdefghij');
    expect(
      extractGoogleSheetId(
        'https://docs.google.com/a/example.org/spreadsheets/d/abcdefghij/edit'
      )
    ).toBe('abcdefghij');
  });

  it('refuses other schemes, hosts and paths', () => {
    for (const url of [
      'http://docs.google.com/spreadsheets/d/abcdefghij',
      'https://evil.example/spreadsheets/d/abcdefghij',
      'https://docs.google.com.evil.example/spreadsheets/d/abcdefghij',
      'https://evil.example/x?next=https://docs.google.com/spreadsheets/d/abcdefghij',
      'https://evil.example/spreadsheets/d/abcdefghij#https://docs.google.com',
      'https://user@docs.google.com/spreadsheets/d/abcdefghij',
      'https://docs.google.com:8443/spreadsheets/d/abcdefghij',
      'https://docs.google.com/document/d/abc',
      'https://docs.google.com/a/x/y/spreadsheets/d/abcdefghij',
      'javascript:alert(1)',
      'not a url',
      '',
    ]) {
      expect(extractGoogleSheetId(url), url).toBeNull();
      expect(isGoogleSheetUrl(url), url).toBe(false);
    }
    expect(isGoogleSheetUrl(null)).toBe(false);
  });
});
