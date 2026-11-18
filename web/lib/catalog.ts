import { productionCategoryRegistry } from "./category-registry.ts";
import type { CategoryKey, SegmentKey } from "./generated/category-registry.ts";

export type { CategoryKey, SegmentKey } from "./generated/category-registry.ts";

export type CatalogCategory = {
  key: CategoryKey;
  label: string;
  nodeId: string;
  short: string;
  segments: readonly SegmentKey[];
};

const toCatalogCategory = (category: (typeof productionCategoryRegistry.categories)[number]): CatalogCategory => ({
    key: category.categoryKey as CategoryKey,
    label: category.labelZh,
    nodeId: category.nodeId,
    short: category.labelZh,
    segments: category.segments.map(({ key }) => key as SegmentKey),
  });

export const categories = productionCategoryRegistry.categories
  .filter(({ enabled, groupKey }) => enabled && !groupKey)
  .map(toCatalogCategory);

export const overviewCategories = [
  ...categories,
  ...productionCategoryRegistry.categories
    .filter(({ enabled, categoryKey }) => enabled && categoryKey === "garden_hoses")
    .map(toCatalogCategory),
];

export const categoryByKey = Object.fromEntries(
  overviewCategories.map((category) => [category.key, category]),
) as Record<CategoryKey, CatalogCategory>;
