import { readPage } from './list-page';
import { Injectable, Inject } from '@nestjs/common';
import { DrizzleAsyncProvider } from 'src/drizzle/drizzle.provider';
import * as schema from 'src/drizzle/schema';
import { Supplier, SupplierInsert } from 'src/drizzle/schema';
import { and, eq, ilike, asc, desc } from 'drizzle-orm';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';

@Injectable()
export class SupplierRepository {
  constructor(
    @Inject(DrizzleAsyncProvider)
    private db: NodePgDatabase<typeof schema>,
  ) {}

  async findById(id: number): Promise<Supplier> {
    const result = await this.db
      .select()
      .from(schema.supplier)
      .where(eq(schema.supplier.id, id));
    return result[0];
  }

  async findByTenant(
    tenantId: number,
    page?: number,
    searchTerm?: string,
    sortKey?: string,
    sortOrder?: string,
  ) {
    const column =
      sortKey === 'created_at'
        ? schema.supplier.createdAt
        : sortKey === 'updated_at'
        ? schema.supplier.updatedAt
        : schema.supplier.name;
    const query = this.db
      .select()
      .from(schema.supplier)
      .where(
        and(
          eq(schema.supplier.tenantId, tenantId),
          searchTerm
            ? ilike(schema.supplier.name, `%${searchTerm}%`)
            : undefined,
        ),
      )
      .orderBy(
        sortOrder === 'desc' ? desc(column) : asc(column),
        schema.supplier.id,
      );
    return page ? readPage(this.db, query, page) : query;
  }

  async create(data: SupplierInsert): Promise<Supplier> {
    const result = await this.db
      .insert(schema.supplier)
      .values(data)
      .returning();
    return result[0];
  }

  async update(id: number, data: Partial<SupplierInsert>): Promise<Supplier> {
    const result = await this.db
      .update(schema.supplier)
      .set(data)
      .where(eq(schema.supplier.id, id))
      .returning();
    return result[0];
  }

  async delete(id: number): Promise<Supplier> {
    const result = await this.db
      .delete(schema.supplier)
      .where(eq(schema.supplier.id, id))
      .returning();
    return result[0];
  }
}
