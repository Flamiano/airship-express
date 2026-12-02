export const INVENTORY_ITEM_FIELDS = [
  "item_code", "item_name", "category", "unit", "description", "about",
  "current_stock", "minimum_stock", "quarantine_stock", "storage_location",
  "warehouse_storage_zone_id", "purchase_price", "supplier", "official_supplier_id", "is_active",
] as const;

export function buildInventoryItemPayload(body: Record<string, unknown>, partial = false) {
  const payload: Record<string, unknown> = {};
  for (const field of INVENTORY_ITEM_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(body, field)) payload[field] = body[field];
  }
  for (const field of ["item_code", "item_name", "category", "unit"] as const) {
    if (payload[field] !== undefined) payload[field] = String(payload[field]).trim();
  }
  const maxLengths: Record<string, number> = { item_code: 50, item_name: 200, category: 100, unit: 50, storage_location: 200, supplier: 200 };
  for (const [field, maxLength] of Object.entries(maxLengths)) {
    if (payload[field] !== undefined && String(payload[field] || "").length > maxLength) {
      return { error: `${field.replaceAll("_", " ")} must be ${maxLength} characters or fewer.` };
    }
  }
  for (const field of ["current_stock", "minimum_stock", "quarantine_stock", "purchase_price"] as const) {
    if (payload[field] !== undefined) payload[field] = Number(payload[field] || 0);
  }
  for (const field of ["storage_location", "supplier", "description", "about"] as const) {
    if (payload[field] !== undefined) payload[field] = String(payload[field] || "").trim() || null;
  }
  for (const field of ["warehouse_storage_zone_id", "official_supplier_id"] as const) {
    if (payload[field] !== undefined) payload[field] = String(payload[field] || "").trim() || null;
  }
  if (!partial) {
    for (const field of ["item_code", "item_name", "category", "unit"] as const) {
      if (!payload[field]) return { error: `${field.replaceAll("_", " ")} is required.` };
    }
    if (payload.current_stock === undefined) payload.current_stock = 0;
    if (payload.minimum_stock === undefined) payload.minimum_stock = 0;
    if (payload.quarantine_stock === undefined) payload.quarantine_stock = 0;
    if (payload.purchase_price === undefined) payload.purchase_price = 0;
    if (payload.is_active === undefined) payload.is_active = true;
  }
  for (const field of ["current_stock", "minimum_stock", "quarantine_stock", "purchase_price"] as const) {
    const value = payload[field];
    if (value !== undefined && (!Number.isFinite(Number(value)) || Number(value) < 0)) return { error: `${field.replaceAll("_", " ")} must be a nonnegative number.` };
  }
  for (const field of ["current_stock", "minimum_stock"] as const) {
    const value = payload[field];
    if (value !== undefined && !Number.isInteger(Number(value))) return { error: `${field.replaceAll("_", " ")} must be a whole number.` };
  }
  return { payload };
}
