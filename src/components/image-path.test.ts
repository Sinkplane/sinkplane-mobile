import { imagePath, imageSource } from '@/components/image-path';

describe('imagePath', () => {
  it('returns the path of an image', () => {
    expect(imagePath({ path: 'https://example.com/a.jpg' })).toBe('https://example.com/a.jpg');
  });

  it('returns undefined for a missing image or path', () => {
    expect(imagePath(undefined)).toBeUndefined();
    expect(imagePath(null)).toBeUndefined();
    expect(imagePath({ path: null })).toBeUndefined();
    expect(imagePath({})).toBeUndefined();
    expect(imagePath({ path: '' })).toBeUndefined();
  });
});

describe('imageSource', () => {
  it('passes a saved url through', () => {
    expect(imageSource('https://example.com/a.jpg')).toBe('https://example.com/a.jpg');
  });

  it('is null for a missing or empty url', () => {
    expect(imageSource(undefined)).toBeNull();
    expect(imageSource('')).toBeNull();
  });
});
