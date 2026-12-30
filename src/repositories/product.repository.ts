import { PAGE_SIZE } from './list-page';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  desc,
  count,
  eq,
  getTableColumns,
  ilike,
  inArray,
  like,
  or,
  sql,
} from 'drizzle-orm';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { DrizzleAsyncProvider } from 'src/drizzle/drizzle.provider';
import * as schema from 'src/drizzle/schema';
import { fromMilli, toMilli, today } from 'src/shared/helpers/money';
import { appendStockHistory } from './stock_history.repository';

type ProductIngredient = Omit<schema.Ingredient, 'quantity'> & {
  quantity: number;
};
type ProductReturnType = schema.Product & { ingredients: ProductIngredient[] };

// A group without its own code falls back to letters taken from its name.
function prefixFromName(groupName: string) {
  const nameSplitted = groupName.split(' ');
  if (nameSplitted.length < 3) {
    return groupName.substring(0, 3).toUpperCase();
  }
  return nameSplitted.reduce((acc, curr) => acc + curr[0], '').toUpperCase();
}

@Injectable()
export class ProductRepository {
  constructor(
    @Inject(DrizzleAsyncProvider)
    private db: NodePgDatabase<typeof schema>,
  ) {}

  private table = schema.products;
  private ingredientsTable = schema.ingredients;
  private productGroupTable = schema.productGroups;
  private inventoryTable = schema.inventory;
  private unitTable = schema.units;
  private warehouseTable = schema.warehouses;
  private groupTable = schema.productGroups;

  public async find(where: {
    name?: string;
    id?: number;
  }): Promise<ProductReturnType> {
    const whereQuery = Object.entries(where).map(([key, value]) =>
      eq(this.table[key], value),
    );
    const product = await this.db.query.products.findFirst({
      where: and(...whereQuery),
      with: { group: true, unit: true },
    });
    const ingredients = await this.db.query.ingredients.findMany({
      where: eq(this.ingredientsTable.productId, product.id),
      with: { unit: true, products: true },
    });
    return {
      ...product,
      ingredients: ingredients.map((ingredient) => ({
        ...ingredient,
        quantity: Number(ingredient.quantity),
      })),
    };
  }
  /**
   * Find all users in the database
   */
  public async findAll(
    filter: {
      name?: string;
      searchTerm?: string;
      forSale?: boolean;
      returnable?: boolean;
      fractional?: boolean;
      sku?: string;
      units?: Array<string>;
      groups?: Array<string>;
      warehouses?: Array<string>;
      sortKey?: string;
      sortOrder?: string;
      page?: number;
    } = {},
  ) {
    let where = [];
    if (filter.searchTerm) {
      const pattern = `%${filter.searchTerm}%`;
      where.push(
        or(ilike(this.table.name, pattern), ilike(this.table.sku, pattern)),
      );
    }
    if (filter.name) {
      where.push(like(this.table.name, `%${filter.name}%`));
    }
    if (filter.forSale) {
      where.push(eq(this.table.forSale, filter.forSale));
    }
    if (filter.returnable) {
      where.push(eq(this.table.returnable, filter.returnable));
    }
    if (filter.fractional) {
      where.push(eq(this.table.fractional, filter.fractional));
    }
    if (filter.sku) {
      where.push(like(this.table.sku, `%${filter.sku}%`));
    }
    if (filter.units) {
      where.push(
        inArray(
          this.table.unitId,
          filter.units.map((unit) => Number(unit)),
        ),
      );
    }
    if (filter.groups) {
      where.push(
        inArray(
          this.table.groupId,
          filter.groups.map((group) => Number(group)),
        ),
      );
    }
    if (filter.page) {
      const columns = {
        name: this.table.name,
        sku: this.table.sku,
        forSale: this.table.forSale,
        returnable: this.table.returnable,
        fractional: this.table.fractional,
        group: this.groupTable.name,
        totalStock: sql`coalesce(sum(${this.inventoryTable.quantity}), 0)`,
      };
      const column = Object.prototype.hasOwnProperty.call(
        columns,
        filter.sortKey,
      )
        ? columns[filter.sortKey]
        : this.table.id;
      const [{ total }] = await this.db
        .select({ total: count() })
        .from(this.table)
        .where(and(...where));
      const productJoined = await this.db
        .select({
          ...getTableColumns(this.table),
          unit: {
            id: this.unitTable.id,
            name: this.unitTable.name,
          },
          group: {
            id: this.groupTable.id,
            name: this.groupTable.name,
          },
          inventory: sql`
    COALESCE(
      json_agg(
        json_build_object(
          'warehouseId', ${this.inventoryTable.warehouseId},
          'warehouseName', ${this.warehouseTable.name},
          'quantity', ${this.inventoryTable.quantity}
        )
      ) FILTER (WHERE ${this.inventoryTable.warehouseId} IS NOT NULL),
      '[]'
    )
  `.as('posts'),
          totalStock:
            sql<number>`COALESCE(SUM(${this.inventoryTable.quantity}), 0)`.mapWith(
              Number,
            ),
        })
        .from(this.table)
        .leftJoin(
          this.inventoryTable,
          eq(this.inventoryTable.productId, this.table.id),
        )
        .leftJoin(this.unitTable, eq(this.unitTable.id, this.table.unitId))
        .leftJoin(this.groupTable, eq(this.groupTable.id, this.table.groupId))
        .leftJoin(
          this.warehouseTable,
          eq(this.warehouseTable.id, this.inventoryTable.warehouseId),
        )
        .where(and(...where))
        .groupBy(this.table.id, this.unitTable.id, this.groupTable.id)
        .orderBy(
          filter.sortOrder === 'desc' ? desc(column) : asc(column),
          this.table.id,
        )
        .limit(PAGE_SIZE)
        .offset((filter.page - 1) * PAGE_SIZE);
      return { data: productJoined, totalCount: total };
    }
    const products = await this.db.query.products.findMany({
      where: and(...where),
      with: { group: true, unit: true },
    });

    return { data: products };
  }
  private async skuPrefix(groupId: number | null): Promise<string> {
    if (!groupId) return '';
    const [group] = await this.db
      .select()
      .from(this.productGroupTable)
      .where(eq(this.productGroupTable.id, groupId));
    if (!group) return '';
    return group.skuPrefix?.trim() || prefixFromName(group.name ?? '');
  }

  /**
   * «Կոդ - գեներացվող ապրանքի խմբից»: the group code followed by a running
   * number within the group, the way the ERP numbers them (group 11 gives
   * 1101, 1102, …).
   */
  private async nextSku(
    groupId: number | null,
    productId: number,
  ): Promise<string> {
    const prefix = await this.skuPrefix(groupId);
    if (!prefix) return String(productId);
    const rows = await this.db
      .select({ sku: this.table.sku })
      .from(this.table)
      .where(
        and(
          eq(this.table.groupId, groupId),
          like(this.table.sku, `${prefix}%`),
        ),
      );
    const highest = rows.reduce((max, row) => {
      const suffix = Number(row.sku.slice(prefix.length));
      return Number.isInteger(suffix) && suffix > max ? suffix : max;
    }, 0);
    return `${prefix}${String(highest + 1).padStart(2, '0')}`;
  }

  public async create(
    product: schema.ProductInsert & {
      ingredients: Omit<ProductIngredient, 'ingredientId'>[];
    },
  ) {
    let productCreated;
    try {
      [productCreated] = await this.db
        .insert(this.table)
        .values({ ...product })
        .returning();

      await this.db
        .update(this.table)
        .set({
          sku: await this.nextSku(productCreated.groupId, productCreated.id),
          updatedAt: new Date(),
        })
        .where(eq(this.table.id, productCreated.id));
    } catch (e) {
      console.log(e);
    }
    if (product.ingredients.length) {
      await this.db.insert(schema.ingredients).values(
        product.ingredients.map((ing) => ({
          productId: productCreated.id,
          ingredientId: ing.productId,
          quantity: String(ing.quantity),
          unitId: ing.unitId,
        })),
      );
    }

    return this.find({ id: productCreated.id });
  }
  public async update(
    id: number,
    product: schema.ProductInsert & {
      ingredients: Omit<ProductIngredient, 'ingredientId'>[];
    },
  ) {
    const { ingredients, ...productData } = product;
    const [productUpdated] = await this.db
      .update(this.table)
      .set({ ...productData, updatedAt: new Date() })
      .where(eq(this.table.id, id))
      .returning();

    // The code only changes when the product moves to another group; an
    // ordinary edit must not renumber it.
    try {
      const prefix = await this.skuPrefix(productUpdated.groupId);
      if (!productUpdated.sku || !productUpdated.sku.startsWith(prefix)) {
        await this.db
          .update(this.table)
          .set({
            sku: await this.nextSku(productUpdated.groupId, productUpdated.id),
            updatedAt: new Date(),
          })
          .where(eq(this.table.id, productUpdated.id));
      }
    } catch (e) {
      console.log(e);
    }

    await this.db
      .delete(schema.ingredients)
      .where(eq(schema.ingredients.productId, id));

    if (ingredients && ingredients.length) {
      await this.db.insert(schema.ingredients).values(
        ingredients.map((ing) => ({
          productId: productUpdated.id,
          ingredientId: ing.productId,
          quantity: String(ing.quantity),
          unitId: ing.unitId,
        })),
      );
    }

    return this.find({ id: productUpdated.id });
  }
  async delete(id: number) {
    await this.db
      .delete(schema.ingredients)
      .where(eq(schema.ingredients.productId, id));
    const prod = await this.db
      .delete(schema.products)
      .where(eq(schema.products.id, id));
  }
  async move(
    body: {
      warehouseId: number;
      products: { productId: number | string; quantity: number }[];
    },
    tenantId: number,
  ) {
    const warehouseId = Number(body.warehouseId);
    if (
      !Number.isInteger(warehouseId) ||
      warehouseId < 1 ||
      !Array.isArray(body.products)
    ) {
      throw new BadRequestException('A warehouse and products are required');
    }
    const products = body.products
      .map((product) => {
        const productId = Number(product.productId);
        const quantity = String(product.quantity).trim();
        if (
          !Number.isInteger(productId) ||
          productId < 1 ||
          !quantity ||
          !Number.isFinite(Number(quantity)) ||
          Number(quantity) < 0
        ) {
          throw new BadRequestException(
            'Invalid product or warehouse quantity',
          );
        }
        return { productId, quantity };
      })
      .sort((a, b) => a.productId - b.productId);
    if (
      new Set(products.map(({ productId }) => productId)).size !==
      products.length
    ) {
      throw new BadRequestException('A product may only appear on one line');
    }
    if (!products.length) return;

    await this.db.transaction(async (tx) => {
      const history: (typeof schema.stockHistory.$inferInsert)[] = [];
      const documentDate = today();
      for (const { productId, quantity } of products) {
        // Initialize missing balances so concurrent adjustments and transfers
        // contend on the same inventory row.
        await tx
          .insert(schema.inventory)
          .values({ warehouseId, productId, quantity: '0' })
          .onConflictDoNothing();
        const key = and(
          eq(schema.inventory.productId, productId),
          eq(schema.inventory.warehouseId, warehouseId),
        );
        const [current] = await tx
          .select({ quantity: schema.inventory.quantity })
          .from(schema.inventory)
          .where(key)
          .for('update');
        const [{ quantity: afterQuantity }] = await tx
          .update(schema.inventory)
          .set({ quantity })
          .where(key)
          .returning({ quantity: schema.inventory.quantity });
        const delta = toMilli(afterQuantity) - toMilli(current.quantity);
        if (delta === 0n) continue;
        history.push({
          tenantId,
          productId,
          kind: 'ADJUSTMENT',
          documentDate,
          quantity: fromMilli(delta < 0n ? -delta : delta),
          beforeQuantity: current.quantity,
          afterQuantity,
          fromWarehouseId: delta < 0n ? warehouseId : null,
          toWarehouseId: delta > 0n ? warehouseId : null,
        });
      }
      await appendStockHistory(tx, history);
      await tx
        .update(this.table)
        .set({ updatedAt: sql`now()` })
        .where(
          inArray(
            this.table.id,
            products.map(({ productId }) => productId),
          ),
        );
    });
  }
}
