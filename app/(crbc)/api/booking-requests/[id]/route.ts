import { NextRequest, NextResponse } from "next/server";
import { isAnyStaff } from "../../../library/auth/rbac";
import { createClient } from "../../../library/supabase/server";
import { adminCreateClient } from "../../../library/supabase/admin";
import { isServiceCall } from "../../../library/auth/service-call";
import {
  getBookingRequestById,
  toBookingRequestApiDto,
} from "../../../services/booking-request.service";
import {
  corsOptionsResponse,
  getCorsHeaders,
  CORS_METHODS,
} from "../../../library/utils/cors";

const STAFF_ALLOWED_STATUSES = ["ACCEPTED", "REJECTED"] as const;
const CUSTOMER_ALLOWED_STATUSES = ["CANCELLED"] as const;

export async function OPTIONS() {
  return corsOptionsResponse(CORS_METHODS.PATCH);
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const { status } = body ?? {};

    if (!status) {
      return NextResponse.json(
        { success: false, error: "Status is required" },
        { status: 400 }
      );
    }

    const serviceCall = isServiceCall(request);
    const supabase = serviceCall
      ? await adminCreateClient()
      : await createClient();

    let isStaff = false;
    let authUserId: string | null = null;

    if (serviceCall) {
      if (!STAFF_ALLOWED_STATUSES.includes(status)) {
        return NextResponse.json(
          {
            success: false,
            error: `Service calls can only set status to: ${STAFF_ALLOWED_STATUSES.join(", ")}`,
          },
          { status: 400 }
        );
      }
      isStaff = true;
    } else {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError || !user) {
        return NextResponse.json(
          { success: false, error: "Unauthorized" },
          { status: 401 }
        );
      }

      authUserId = user.id;

      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();

      isStaff = isAnyStaff(profile?.role);

      if (isStaff && !STAFF_ALLOWED_STATUSES.includes(status)) {
        return NextResponse.json(
          {
            success: false,
            error: `Staff can only set status to: ${STAFF_ALLOWED_STATUSES.join(", ")}`,
          },
          { status: 400 }
        );
      }

      if (!isStaff && !CUSTOMER_ALLOWED_STATUSES.includes(status)) {
        return NextResponse.json(
          {
            success: false,
            error: `Customers can only set status to: ${CUSTOMER_ALLOWED_STATUSES.join(", ")}`,
          },
          { status: 400 }
        );
      }
    }

    const { data: existing } = await supabase
      .from("booking_requests")
      .select("id, request_id, status, customer_id")
      .eq("request_id", id)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Not found" },
        { status: 404 }
      );
    }

    // Customer ownership check (skip for service calls and staff)
    if (!serviceCall && !isStaff) {
      const { data: customer } = await supabase
        .from("customers")
        .select("id")
        .eq("auth_user_id", authUserId)
        .maybeSingle();

      if (!customer || existing.customer_id !== customer.id) {
        return NextResponse.json(
          { success: false, error: "Forbidden" },
          { status: 403 }
        );
      }
    }

    if (existing.status !== "PENDING") {
      return NextResponse.json(
        { success: false, error: "Only PENDING requests can be updated" },
        { status: 409 }
      );
    }

    const { data: updated, error: updateError } = await supabase
      .from("booking_requests")
      .update({ status, updated_at: new Date().toISOString() })
      .eq("id", existing.id)
      .select("request_id, status, updated_at")
      .single();

    if (updateError || !updated) {
      return NextResponse.json(
        { success: false, error: "Failed to update booking request" },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          request_id: updated.request_id,
          status: updated.status,
          updated_at: updated.updated_at,
        },
      },
      {
        headers: getCorsHeaders(CORS_METHODS.PATCH),
      }
    );
  } catch (error) {
    console.error("PATCH /api/booking-requests/[id] error:", error);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const serviceCall = isServiceCall(request);
    const supabase = serviceCall
      ? await adminCreateClient()
      : await createClient();

    let isStaff = serviceCall;
    let isCustomer = false;
    let customerUuid: string | null = null;

    if (!serviceCall) {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError || !user) {
        return NextResponse.json(
          { success: false, error: "Unauthorized" },
          { status: 401 }
        );
      }

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();

      isStaff = !profileError && isAnyStaff(profile?.role);

      const { data: customer, error: customerError } = await supabase
        .from("customers")
        .select("id")
        .eq("auth_user_id", user.id)
        .maybeSingle();

      isCustomer = !customerError && !!customer;
      customerUuid = customer?.id ?? null;

      if (!isStaff && !isCustomer) {
        return NextResponse.json(
          { success: false, error: "Forbidden: No valid role" },
          { status: 403 }
        );
      }
    }

    const bookingRequest = await getBookingRequestById(id, supabase);

    if (!bookingRequest) {
      return NextResponse.json(
        { success: false, error: "Booking request not found" },
        { status: 404 }
      );
    }

    // Authorization: Customer can only see their own requests
    if (!serviceCall && isCustomer && !isStaff) {
      if (bookingRequest.customer_id !== customerUuid) {
        return NextResponse.json(
          {
            success: false,
            error: "Forbidden: Cannot access this booking request",
          },
          { status: 403 }
        );
      }
    }

    return NextResponse.json(
      {
        success: true,
        data: toBookingRequestApiDto(bookingRequest),
      },
      {
        headers: getCorsHeaders(CORS_METHODS.GET),
      }
    );
  } catch (error) {
    console.error(`GET /api/booking-requests/${(await params).id} error:`, error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Internal server error",
      },
      { status: 500 }
    );
  }
}
