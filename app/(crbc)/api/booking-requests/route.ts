import { NextRequest, NextResponse } from "next/server";
import { isAnyStaff } from "../../library/auth/rbac";
import { createClient } from "../../library/supabase/server";
import { adminCreateClient } from "../../library/supabase/admin";
import { isServiceCall } from "../../library/auth/service-call";
import {
  createBookingRequestForPortal,
  getBookingRequests,
  toBookingRequestApiDto,
} from "../../services/booking-request.service";
import { validatePortalDraft } from "../../library/validation/booking-request.validate";
import {corsOptionsResponse, getCorsHeaders, CORS_METHODS} from "../../library/utils/cors";

export async function OPTIONS() {
  return corsOptionsResponse(CORS_METHODS.GET)
}

export async function GET(request: NextRequest) {
  try {
    const serviceCall = isServiceCall(request);
    const supabase = serviceCall
      ? await adminCreateClient()
      : await createClient();

    let customerUuid: string | undefined;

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

      // Check if user is staff (CRM) or customer
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();

      const isStaff = !profileError && isAnyStaff(profile?.role);

      // Check if user has a customer profile
      const { data: customer, error: customerError } = await supabase
        .from("customers")
        .select("id")
        .eq("auth_user_id", user.id)
        .maybeSingle();
      
      const isCustomer = !customerError && !!customer;

      if (!isStaff && !isCustomer) {
        return NextResponse.json(
          { success: false, error: "Forbidden: No valid role" },
          { status: 403 }
        );
      }

      const searchParams = request.nextUrl.searchParams;

      if (isCustomer && !isStaff) {
        // Customer Portal: only see own requests
        customerUuid = customer!.id;
      } else if (isStaff) {
        // Staff: can optionally filter by customer UUID
        const customerIdParam = searchParams.get("customer_id");
        if (customerIdParam) {
          customerUuid = customerIdParam;
        }
      }
    }

    const searchParams = request.nextUrl.searchParams;
    const status = searchParams.get("status");
    const limit = Math.min(Math.max(parseInt(searchParams.get("limit") || "50", 10) || 50, 1), 100);
    const offset = Math.max(parseInt(searchParams.get("offset") || "0", 10) || 0, 0);

    let countQuery = supabase
      .from("booking_requests")
      .select("*", { count: "exact", head: true });
    if (customerUuid) countQuery = countQuery.eq("customer_id", customerUuid);
    if (status) countQuery = countQuery.eq("status", status);

    const [requests, { count: total }] = await Promise.all([
      getBookingRequests({
        customerUuid,
        status: status || undefined,
        limit,
        offset,
        supabaseClient: supabase, // Pass admin client when service call, normal client otherwise
      }),
      countQuery,
    ]);

    const data = requests.map(toBookingRequestApiDto);

    return NextResponse.json(
      {
        success: true,
        data,
        meta: {
          limit,
          offset,
          count: data.length,
          total: total ?? data.length,
        },
      },
      {
        headers: getCorsHeaders(CORS_METHODS.GET),
      }
    );
  } catch (error) {
    console.error("GET /api/crbc/booking-requests error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Internal server error",
      },
      { status: 500 }
    );
  }
}


export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();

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

    // Check if user has a customer profile
    const { data: customer, error: customerError } = await supabase
      .from("customers")
      .select("id")
      .eq("auth_user_id", user.id)
      .maybeSingle();

    const isCustomer = !customerError && !!customer;

    if (!isCustomer) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Only customers can create shipment requests" },
        { status: 403 }
      );
    }

    const body = await request.json();

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid payload. Expected a booking request object.",
        },
        { status: 400 }
      );
    }

    const { ...portalDraft } = body;

    const validationError = validatePortalDraft({
      ...portalDraft,
      request_channel: "PORTAL",
    });
    if (validationError) {
      return NextResponse.json(
        { success: false, error: validationError },
        { status: 400 }
      );
    }

    const result = await createBookingRequestForPortal(portalDraft, user.id);

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error },
        { status: 400 }
      );
    }

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    console.error("POST /api/crbc/booking-requests error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Internal server error",
      },
      { status: 500 }
    );
  }
}