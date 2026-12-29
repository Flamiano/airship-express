import { requirePermission } from "../../library/auth/rbac.server";
import { createClient } from "../../library/supabase/server";
import { mapDeliveryPolicyRow } from "../../types/delivery-policy";
import DeliveryPolicyClient from "../../components/delivery-policies/DeliveryPolicyClient";

export default async function DeliveryPoliciesPage() {
  await requirePermission("sla.view");
  const supabase = await createClient();
  const { data } = await supabase
    .from("delivery_policies")
    .select("*")
    .order("created_at", { ascending: true });

  const policies = data?.map(mapDeliveryPolicyRow) ?? [];

  return <DeliveryPolicyClient Policies={policies} />;
}
