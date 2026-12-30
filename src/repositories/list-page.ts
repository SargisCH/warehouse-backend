import { BadRequestException } from '@nestjs/common';
import { SQLWrapper, sql } from 'drizzle-orm';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type * as schema from 'src/drizzle/schema';

export const PAGE_SIZE = 10;

export function listPage(value?: string | number) {
  if (value === undefined) return undefined;
  const page = Number(value);
  if (!Number.isInteger(page) || page < 1 || page > 1_000_000) {
    throw new BadRequestException('Invalid page');
  }
  return page;
}

// Aggregate the same scoped, filtered selection before applying LIMIT.
export async function readPage<T>(
  db: NodePgDatabase<typeof schema>,
  query: SQLWrapper & {
    limit(size: number): { offset(skip: number): PromiseLike<T[]> };
  },
  page: number,
  money = false,
) {
  const offset = (listPage(page) - 1) * PAGE_SIZE;
  const amount = money
    ? sql`, coalesce(sum(amount), 0) as amount`
    : sql.empty();
  const aggregate = sql`select count(*) as count ${amount} from (${query.getSQL()}) as filtered`;
  const [summary, rows] = await Promise.all([
    db.execute<{ count: string; amount?: string }>(aggregate),
    query.limit(PAGE_SIZE).offset(offset),
  ]);
  const { count, amount: sum } = summary.rows[0];
  return {
    rows,
    totals: { count: Number(count), ...(money && { amount: sum }) },
  };
}
