import { requirePermission } from "../../library/auth/rbac.server";
import { getDocuments } from "../../services/document.service";
import { getAllCustomers } from "../../services/crm.service";
import EDocumentationManagement from "../../components/documents/EDocumentationManagement";

export default async function EDocumentationPage() {
  await requirePermission("documents.view");
  const [documents, customers] = await Promise.all([
    getDocuments(),
    getAllCustomers(),
  ]);

  return (
    <EDocumentationManagement
      initialDocuments={documents}
      initialCustomers={customers}
    />
  );
}