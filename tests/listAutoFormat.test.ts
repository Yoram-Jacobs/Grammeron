import { describe, expect, it } from 'vitest';
import { handleListAutoFormatEnter } from '../src/shared/listAutoFormat';

describe('listAutoFormat', () => {
  it('increments numeric and alphabetic lists on Enter', () => {
    expect(handleListAutoFormatEnter('1. First point', 14, 14)).toEqual({
      nextText: '1. First point\n2. ',
      nextCursor: 18,
    });

    expect(handleListAutoFormatEnter('1. First\n2. Second', 18, 18)).toEqual({
      nextText: '1. First\n2. Second\n3. ',
      nextCursor: 22,
    });

    expect(handleListAutoFormatEnter('2) Parenthesized item', 21, 21)).toEqual({
      nextText: '2) Parenthesized item\n3) ',
      nextCursor: 25,
    });

    expect(handleListAutoFormatEnter('A. Upper letter', 15, 15)).toEqual({
      nextText: 'A. Upper letter\nB. ',
      nextCursor: 19,
    });

    expect(handleListAutoFormatEnter('b) Lower letter', 15, 15)).toEqual({
      nextText: 'b) Lower letter\nc) ',
      nextCursor: 19,
    });

    expect(handleListAutoFormatEnter('א. סעיף ראשון', 13, 13)).toEqual({
      nextText: 'א. סעיף ראשון\nב. ',
      nextCursor: 17,
    });
  });

  it('continues dashes, asterisks, dot bullets, checklists, and indentation', () => {
    expect(handleListAutoFormatEnter('- Dash bullet', 13, 13)).toEqual({
      nextText: '- Dash bullet\n- ',
      nextCursor: 16,
    });

    expect(handleListAutoFormatEnter('* Star bullet', 13, 13)).toEqual({
      nextText: '* Star bullet\n* ',
      nextCursor: 16,
    });

    expect(handleListAutoFormatEnter('  • Indented dot', 16, 16)).toEqual({
      nextText: '  • Indented dot\n  • ',
      nextCursor: 21,
    });

    expect(handleListAutoFormatEnter('- [x] Done task', 15, 15)).toEqual({
      nextText: '- [x] Done task\n- [ ] ',
      nextCursor: 22,
    });
  });

  it('exits list cleanly when pressing Enter on an empty marker and returns null for plain lines', () => {
    expect(handleListAutoFormatEnter('1. First\n2. ', 12, 12)).toEqual({
      nextText: '1. First\n',
      nextCursor: 9,
    });

    expect(handleListAutoFormatEnter('- Item\n- ', 9, 9)).toEqual({
      nextText: '- Item\n',
      nextCursor: 7,
    });

    expect(handleListAutoFormatEnter('Regular paragraph sentence.', 27, 27)).toBeNull();
  });
});
