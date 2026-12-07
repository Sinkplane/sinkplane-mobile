import { searchMatch } from './search-query';

describe('searchMatch', () => {
  it('has no match expression for empty input', () => {
    expect(searchMatch(undefined)).toBeUndefined();
    expect(searchMatch('')).toBeUndefined();
    expect(searchMatch('   \t ')).toBeUndefined();
  });

  it('quotes a word and makes it a prefix', () => {
    expect(searchMatch('linux')).toBe('"linux"*');
  });

  it('requires every word, splitting on any whitespace', () => {
    expect(searchMatch('  linux\t  kernel\nnews ')).toBe('"linux"* "kernel"* "news"*');
  });

  it('doubles quotes so they stay literal', () => {
    expect(searchMatch('say "hi"')).toBe('"say"* """hi"""*');
  });

  it('leaves FTS operators and punctuation inside the quotes', () => {
    expect(searchMatch('NOT a* OR (b)')).toBe('"NOT"* "a*"* "OR"* "(b)"*');
  });
});
