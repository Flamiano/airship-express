import { requirePermission } from "../../library/auth/rbac.server";
import { getAllCustomers } from "../../services/crm.service";
import CustomerManagement from "../../components/customers/CustomerManagement";

export default async function CustomersPage() {
  await requirePermission("crm.view");
  const customers = await getAllCustomers();

  return (
    <CustomerManagement initialCustomers={customers} />
  );
}