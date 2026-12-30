import { listPage, readPage } from './list-page';
import { drizzle } from 'drizzle-orm/node-postgres';
import { pgTable, integer, numeric } from 'drizzle-orm/pg-core';
import { eq } from 'drizzle-orm';

describe('list pagination', () => {
  it('keeps unpaged lookups optional and rejects invalid pages', () => {
    expect(listPage()).toBeUndefined();
    expect(listPage('2')).toEqual(2);
    for (const value of ['0', '-1', '1.5', 'NaN', '1000001']) {
      expect(() => listPage(value)).toThrow();
    }
  });
  it('counts the entire filtered query and limits only the rows', async () => {
    const table = pgTable('entries', {
      id: integer('id'),
      amount: numeric('amount'),
    });
    const calls: { text: string; values: unknown[] }[] = [];
    const client = {
      query: async ({ text }, values) => {
        calls.push({ text, values });
        return {
          rows: text.includes('count(*)')
            ? [{ count: '11', amount: '22.00' }]
            : [[11, '2.00']],
        };
      },
    };
    const db = drizzle(client as any);
    const query = db
      .select()
      .from(table)
      .where(eq(table.amount, '2.00'))
      .orderBy(table.id);
    const result = await readPage(db as any, query, 2, true);
    expect(result.totals).toEqual({ count: 11, amount: '22.00' });
    expect(result.rows).toEqual([{ id: 11, amount: '2.00' }]);
    expect(calls.find((c) => c.text.includes('count(*)')).text).not.toContain(
      'limit',
    );
    expect(calls.find((c) => c.text.includes('limit')).values).toEqual([
      '2.00',
      10,
      10,
    ]);
  });
});
