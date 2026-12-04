import { redirect } from "next/navigation";

export default function ManageUsersRedirect() {
  redirect("/account/settings?tab=userManagement");
}
