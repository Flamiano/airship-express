import { requirePermission } from "../../library/auth/rbac.server";
import { getComplianceRecords } from "../../services/compliance.service";
import { getAllCustomers } from "../../services/crm.service";

import ComplianceManagement from "../../components/compliance/ComplianceManagement";

export default async function CompliancePage() {
  await requirePermission("compliance.view");
  const [records, customers] = await Promise.all([
    getComplianceRecords(),
    getAllCustomers(),
  ]);

  return (
    <ComplianceManagement
      initialRecords={records}
      initialCustomers={customers}
    />
  );
}