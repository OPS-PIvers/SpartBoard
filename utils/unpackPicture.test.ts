import { describe, expect, it } from 'vitest';
import { fitImage, youTubeId } from './unpackPicture';

describe('fitImage', () => {
  const natural = { w: 200, h: 100 };
  const box = { w: 100, h: 100 };

  it('contains by default, centred', () => {
    expect(fitImage('contain', natural, box)).toEqual({
      left: 0,
      top: 25,
      width: 100,
      height: 50,
    });
  });

  it('covers, cutting the sides', () => {
    expect(fitImage('cover', natural, box)).toEqual({
      left: -50,
      top: 0,
      width: 200,
      height: 100,
    });
  });

  it('fills, stretching to the box', () => {
    expect(fitImage('fill', natural, box)).toEqual({
      left: 0,
      top: 0,
      width: 100,
      height: 100,
    });
  });

  it('never grows a small picture with scale-down', () => {
    expect(fitImage('scale-down', { w: 20, h: 10 }, box)).toEqual({
      left: 40,
      top: 45,
      width: 20,
      height: 10,
    });
  });
});

describe('youTubeId', () => {
  it('reads the id of an embedded player only', () => {
    expect(youTubeId('https://www.youtube.com/embed/f-ldPgEfAHI?start=0')).toBe(
      'f-ldPgEfAHI'
    );
    expect(youTubeId('https://www.youtube-nocookie.com/embed/abc123XYZ')).toBe(
      'abc123XYZ'
    );
    expect(youTubeId('https://example.com/embed/abc123XYZ')).toBeUndefined();
  });
});
