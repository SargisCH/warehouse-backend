import { readPage } from './list-page';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq } from 'drizzle-orm';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { DrizzleAsyncProvider } from 'src/drizzle/drizzle.provider';
import * as schema from 'src/drizzle/schema';

@Injectable()
export class ProductGroupsRepository {
  constructor(
    @Inject(DrizzleAsyncProvider)
    private db: NodePgDatabase<typeof schema>,
  ) {}

  private table = schema.productGroups;

  async find(where: {
    name?: string;
    id?: number;
  }): Promise<schema.ProductGroup> {
    const whereQuery = Object.keys(where).map((key) =>
      eq(this.table[key], where[key]),
    );
    const baseQuery = this.db
      .select()
      .from(this.table)
      .where(and(...whereQuery));
    const [productGroup] = await baseQuery;
    return productGroup;
  }

  async findAll(page?: number, sortOrder?: string) {
    const query = this.db.select().from(this.table);
    if (!page) return query;
    const byName = sortOrder === 'desc' ? desc(this.table.name) : asc(this.table.name);
    return readPage(this.db, query.orderBy(byName, this.table.id), page);
  }
  async create(productGroup: schema.ProductGroupInsert) {
    return this.db
      .insert(this.table)
      .values({ ...productGroup })
      .returning();
  }
}
