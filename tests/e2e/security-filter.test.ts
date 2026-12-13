import { expect, test } from '@playwright/test';
import filterData from '../../entrypoints/content/utils/filter_json';
import { isWorkTags, parseFilterJson } from '../../entrypoints/content/utils/filter_bridge';

test('filters nested response arrays without losing nulls, metadata or ads', () => {
  const data = {
    before: null,
    body: {
      data: [
        null, 3, 'metadata',
        { id: '1', userId: 'blocked', tags: [] },
        { id: '2', userId: 'safe', tags: ['quote"tag'] },
        { id: '3', userId: 'safe', tags: ['safe'] },
        { isAdContainer: true, userId: 'blocked', tags: ['quote"tag'] },
        { children: [{ userId: 'blocked' }, { userId: 'safe', tags: null }] },
      ],
    },
  };
  expect(filterData(data, new Set(['blocked']), new Set(['quote"tag']))).toEqual({
    before: null,
    body: {
      data: [null, 3, 'metadata',
        { id: '3', userId: 'safe', tags: ['safe'] },
        { isAdContainer: true, userId: 'blocked', tags: ['quote"tag'] },
        { children: [{ userId: 'safe', tags: null }] },
      ],
    },
  });
});

test('bounds page JSON and validates every tag used to generate UI', () => {
  for (const value of [null, {}, [], [null], { id: '1', tags: [null] }, { id: 1, tags: [] }]) {
    expect(isWorkTags(value)).toBe(false);
  }
  expect(isWorkTags({ id: 'quote"id', tags: ['quote"tag', '\\tag'] })).toBe(true);
  for (const value of [null, {}, 'not json', ' '.repeat(5 * 1024 * 1024 + 1),
    '['.repeat(66) + 'null' + ']'.repeat(66), JSON.stringify(Array(100001).fill(0))]) {
    expect(() => parseFilterJson(value)).toThrow();
  }
  expect(parseFilterJson('{"body":[null,{"tags":["safe"]}]}')).toEqual({ body: [null, { tags: ['safe'] }] });
});
