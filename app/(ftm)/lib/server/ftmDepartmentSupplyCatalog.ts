import "server-only";
import type { DepartmentSupplyCatalogItem } from "../incomingTransportTypes";

/** Direct full-catalog browsing of Supply Chain warehouse inventory is disabled for FTM confidentiality. */
export async function fetchDepartmentSupplyCatalog(): Promise<DepartmentSupplyCatalogItem[]> {
  return [];
}
