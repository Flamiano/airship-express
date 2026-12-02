// app/(supplyChain)/api/supplyChain/employee-accounts/route.ts

import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import * as crypto from 'crypto';
import { saveUserAccessRule, DEFAULT_ALLOWED_DAYS, DEFAULT_TIME_START, DEFAULT_TIME_END } from '../../../lib/services/userAccessService';
import { sendSupplyChainEmail } from '../../../lib/email/mailer';

const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_URL || '',
    process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_ANON_KEY || '',
    {
        auth: {
            autoRefreshToken: false,
            persistSession: false,
        },
    }
);

const ALLOWED_ROLES = ['Admin', 'Purchase Officer', 'Operator'] as const;
type AllowedRole = typeof ALLOWED_ROLES[number];

function normalizeAssignedRole(role?: string | null): AllowedRole | null {
    if (!role || typeof role !== 'string') return null;
    const clean = role.trim().toLowerCase();
    if (clean === 'admin') return 'Admin';
    if (clean === 'purchase officer' || clean === 'purchase_officer') return 'Purchase Officer';
    if (clean === 'operator') return 'Operator';
    return null;
}

// Generate a strong, readable password compliant with complexity rules:
// Length 12, uppercase, lowercase, digit, special character
export function generateStrongPassword(): string {
    const uppers = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lowers = 'abcdefghijkmnopqrstuvwxyz';
    const numbers = '23456789';
    const symbols = '!@#$%^&*';
    const all = uppers + lowers + numbers + symbols;

    const chars = [
        uppers[crypto.randomInt(uppers.length)],
        lowers[crypto.randomInt(lowers.length)],
        numbers[crypto.randomInt(numbers.length)],
        symbols[crypto.randomInt(symbols.length)],
    ];

    while (chars.length < 12) {
        chars.push(all[crypto.randomInt(all.length)]);
    }

    for (let i = chars.length - 1; i > 0; i--) {
        const j = crypto.randomInt(i + 1);
        [chars[i], chars[j]] = [chars[j], chars[i]];
    }

    return chars.join('');
}

function validatePasswordStrength(password: string): { valid: boolean; reason?: string } {
    if (!password || password.length < 8) {
        return { valid: false, reason: 'Password must be at least 8 characters long.' };
    }
    if (!/[A-Z]/.test(password)) {
        return { valid: false, reason: 'Password must contain at least 1 uppercase letter.' };
    }
    if (!/[a-z]/.test(password)) {
        return { valid: false, reason: 'Password must contain at least 1 lowercase letter.' };
    }
    if (!/[0-9]/.test(password)) {
        return { valid: false, reason: 'Password must contain at least 1 number.' };
    }
    return { valid: true };
}

function getLoginUrl(request: Request): string {
    const envAppUrl = (process.env.NEXT_PUBLIC_SUPPLYCHAIN_APP_URL || process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/+$/, '');
    const host = request.headers.get('host') || 'sc.airshipexpress.ph';
    const protocol = host.includes('localhost') || host.includes('127.0.0.1') ? 'http' : 'https';
    return envAppUrl ? `${envAppUrl}/scAuth` : `${protocol}://${host}/scAuth`;
}

// GET: Fetch ALL mock_employees joined with users table (no position filter)
export async function GET() {
    try {
        const { data: employees, error: empError } = await supabaseAdmin
            .from('mock_employees')
            .select('*')
            .order('display_name', { ascending: true });

        if (empError) {
            console.error('Error fetching mock_employees:', empError);
            return NextResponse.json({ message: empError.message }, { status: 500 });
        }

        let users: any[] = [];
        let requestAccessColumnExists = true;

        const { data: usersWithReq, error: userError } = await supabaseAdmin
            .from('users')
            .select('id, email, display_name, role, status, created_at, updated_at, can_request_items');

        if (userError) {
            // Gracefully fallback if can_request_items column hasn't been added yet
            if (userError.message?.includes('can_request_items') || userError.code === '42703') {
                requestAccessColumnExists = false;
                const { data: fallbackUsers, error: fallbackErr } = await supabaseAdmin
                    .from('users')
                    .select('id, email, display_name, role, status, created_at, updated_at');
                if (fallbackErr) {
                    console.error('Error fetching users (fallback):', fallbackErr);
                } else {
                    users = fallbackUsers || [];
                }
            } else {
                console.error('Error fetching users:', userError);
            }
        } else {
            users = usersWithReq || [];
        }

        const usersByEmail = new Map<string, any>();
        users.forEach(u => {
            if (u.email) {
                usersByEmail.set(u.email.toLowerCase().trim(), u);
            }
        });

        const allEmployees = (employees || []).map(emp => {
            const emailClean = (emp.email || '').toLowerCase().trim();
            const matchedUser = usersByEmail.get(emailClean);

            return {
                id: emp.id,
                employee_id: emp.employee_id,
                display_name: emp.display_name,
                email: emp.email,
                department: emp.department || 'General',
                position: emp.position || 'Staff',
                role: matchedUser?.role || '',
                raw_employee_role: emp.role,
                status: emp.status || 'Active',
                has_account: !!matchedUser,
                user_id: matchedUser?.id || null,
                account_status: matchedUser ? (matchedUser.status || 'Active') : 'No Account',
                account_created_at: matchedUser?.created_at || null,
                password_hash: emp.password_hash || null,
                has_password: !!emp.password_hash,
                can_request_items: Boolean(matchedUser?.can_request_items),
            };
        });

        return NextResponse.json({
            success: true,
            employees: allEmployees,
            total: allEmployees.length,
            accounts_created: allEmployees.filter(e => e.has_account).length,
            pending_accounts: allEmployees.filter(e => !e.has_account).length,
            request_access_column_exists: requestAccessColumnExists,
        });
    } catch (error: any) {
        console.error('employee-accounts GET error:', error);
        return NextResponse.json(
            { message: error?.message || 'Failed to fetch employee accounts.' },
            { status: 500 }
        );
    }
}

async function provisionSingleAccount(params: {
    employeeId?: string;
    employeeDbId?: string;
    email: string;
    displayName?: string;
    department?: string;
    position?: string;
    role: string;
    password?: string;
    canRequestItems?: boolean;
    loginUrl: string;
    existingAuthUsers?: any[];
}) {
    const {
        employeeDbId,
        email,
        displayName,
        department,
        position,
        role,
        canRequestItems = false,
        loginUrl,
        existingAuthUsers,
    } = params;

    const effectiveRole = normalizeAssignedRole(role);
    if (!effectiveRole) {
        throw new Error(`Assigned role is required and must be Admin, Purchase Officer, or Operator.`);
    }

    let password = params.password;
    if (!password) {
        password = generateStrongPassword();
    }

    const strength = validatePasswordStrength(password);
    if (!strength.valid) {
        throw new Error(strength.reason || 'Invalid password.');
    }

    const cleanEmail = email.trim().toLowerCase();
    let userId: string | null = null;
    let isExistingAuth = false;

    try {
        let authList = existingAuthUsers;
        if (!authList) {
            const { data: authUsers } = await supabaseAdmin.auth.admin.listUsers();
            authList = (authUsers?.users as any[]) || [];
        }
        const foundUser = authList.find((u: any) => (u.email || '').toLowerCase() === cleanEmail);
        if (foundUser && foundUser.id) {
            userId = foundUser.id;
            isExistingAuth = true;
            await supabaseAdmin.auth.admin.updateUserById(foundUser.id, {
                password,
                user_metadata: {
                    display_name: displayName,
                    role: effectiveRole,
                },
            });
        }
    } catch (e) {
        console.warn('Auth user list lookup warning:', e);
    }

    if (!userId) {
        const { data: newUserData, error: createError } = await supabaseAdmin.auth.admin.createUser({
            email: cleanEmail,
            password,
            email_confirm: true,
            user_metadata: {
                display_name: displayName,
                role: effectiveRole,
            },
        });

        if (createError) {
            throw new Error(createError.message || 'Failed to create authentication user.');
        }
        userId = newUserData.user?.id || null;
    }

    if (!userId) {
        throw new Error('Failed to obtain user ID from authentication service.');
    }

    const baseUserPayload: any = {
        id: userId,
        email: cleanEmail,
        display_name: displayName || cleanEmail.split('@')[0],
        role: effectiveRole,
        position: position || 'Staff',
        department: department || 'General',
        status: 'Active',
        updated_at: new Date().toISOString(),
    };

    let { error: userUpsertError } = await supabaseAdmin
        .from('users')
        .upsert({ ...baseUserPayload, can_request_items: Boolean(canRequestItems) }, { onConflict: 'id' });

    if (userUpsertError && (userUpsertError.message?.includes('can_request_items') || userUpsertError.code === '42703')) {
        const retry = await supabaseAdmin.from('users').upsert(baseUserPayload, { onConflict: 'id' });
        userUpsertError = retry.error;
    }

    if (userUpsertError) {
        throw new Error('User created in auth but failed to record profile: ' + userUpsertError.message);
    }

    const empQuery = employeeDbId
        ? supabaseAdmin.from('mock_employees').update({
            password_hash: password,
            role: effectiveRole,
            updated_at: new Date().toISOString(),
        }).eq('id', employeeDbId)
        : supabaseAdmin.from('mock_employees').update({
            password_hash: password,
            role: effectiveRole,
            updated_at: new Date().toISOString(),
        }).eq('email', cleanEmail);

    await empQuery;

    try {
        await saveUserAccessRule({
            email: cleanEmail,
            user_id: userId,
            display_name: displayName,
            role: effectiveRole,
            is_allow: true,
            allowed_days: DEFAULT_ALLOWED_DAYS,
            allowed_time_start: DEFAULT_TIME_START,
            allowed_time_end: DEFAULT_TIME_END,
            auth_requested: false,
        }, 'Admin (Employee Tab)');
    } catch (accessErr) {
        console.warn('Could not initialize access rule:', accessErr);
    }

    try {
        await supabaseAdmin.from('user_activity').insert({
            user_id: userId,
            action: 'ACCOUNT_CREATED',
            module: 'User Management',
            description: `Admin created ${effectiveRole} account for ${displayName} (${cleanEmail})${canRequestItems ? ' with Request Portal access' : ''}`,
            created_at: new Date().toISOString(),
        });
    } catch {
        // non-critical
    }

    let emailSent = false;
    let emailErrorMsg: string | null = null;
    try {
        const emailHtml = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <title>Airship Express Account Credentials</title>
        </head>
        <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b;">
          <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);">
            <div style="background-color: #db2777; padding: 24px; text-align: center; color: #ffffff;">
              <h1 style="margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.3px;">Airship Express Logistics</h1>
              <p style="margin: 4px 0 0 0; font-size: 13px; opacity: 0.95;">Supply Chain Management Portal</p>
            </div>
            <div style="padding: 28px 24px;">
              <h2 style="font-size: 18px; font-weight: 600; color: #0f172a; margin-top: 0;">Welcome, ${displayName || 'Team Member'}!</h2>
              <p style="font-size: 14px; line-height: 1.6; color: #475569;">
                Your Airship Express portal account has been created. You have been designated as <strong>${effectiveRole}</strong>.
              </p>
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 18px; margin: 20px 0;">
                <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                  <tr>
                    <td style="padding: 7px 0; color: #64748b; width: 140px;">Portal Login URL:</td>
                    <td style="padding: 7px 0; font-weight: 600;"><a href="${loginUrl}" style="color: #db2777; text-decoration: none;">${loginUrl}</a></td>
                  </tr>
                  <tr>
                    <td style="padding: 7px 0; color: #64748b;">Login Email:</td>
                    <td style="padding: 7px 0; font-family: monospace; font-size: 14px; font-weight: 600; color: #0f172a;">${cleanEmail}</td>
                  </tr>
                  <tr>
                    <td style="padding: 7px 0; color: #64748b;">Password:</td>
                    <td style="padding: 7px 0; font-family: monospace; font-size: 15px; font-weight: 700; color: #db2777;">${password}</td>
                  </tr>
                  <tr>
                    <td style="padding: 7px 0; color: #64748b;">Assigned Role:</td>
                    <td style="padding: 7px 0; font-weight: 600; color: #7c3aed;">${effectiveRole}</td>
                  </tr>
                  <tr>
                    <td style="padding: 7px 0; color: #64748b;">Position:</td>
                    <td style="padding: 7px 0; font-weight: 500; color: #334155;">${position || 'Staff'}</td>
                  </tr>
                </table>
              </div>
              <p style="font-size: 13px; line-height: 1.5; color: #64748b; margin-top: 18px;">
                <strong>Security Reminder:</strong> For your security, please sign in using the button below and change your password upon your first access. Keep these credentials confidential.
              </p>
              <div style="text-align: center; margin-top: 26px;">
                <a href="${loginUrl}" style="display: inline-block; background-color: #db2777; color: #ffffff; padding: 12px 28px; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 14px;">Sign In to Portal</a>
              </div>
            </div>
            <div style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 14px 24px; text-align: center; font-size: 12px; color: #94a3b8;">
              &copy; ${new Date().getFullYear()} Airship Express Logistics Inc. All rights reserved.
            </div>
          </div>
        </body>
        </html>
        `;

        const mailResult = await sendSupplyChainEmail({
            to: [{ email: cleanEmail, name: displayName }],
            subject: `Your Airship Express Portal Account Credentials (${effectiveRole})`,
            html: emailHtml,
            text: `Welcome to Airship Express!\n\nYour account has been created with role ${effectiveRole}.\n\nLogin URL: ${loginUrl}\nEmail: ${cleanEmail}\nPassword: ${password}\n\nPlease change your password upon your first login.`,
        });

        emailSent = mailResult.success;
        if (!mailResult.success) {
            emailErrorMsg = mailResult.error || 'Failed to dispatch email';
        }
    } catch (mailErr: any) {
        console.error('Credentials email dispatch error:', mailErr);
        emailErrorMsg = mailErr?.message || 'Email delivery exception';
    }

    return {
        user_id: userId,
        email: cleanEmail,
        password,
        role: effectiveRole,
        can_request_items: Boolean(canRequestItems),
        is_new: !isExistingAuth,
        email_sent: emailSent,
        email_error: emailErrorMsg,
    };
}

// POST: Create single OR bulk Supabase Auth user(s) & users table entry
export async function POST(request: Request) {
    try {
        const body = await request.json();
        const loginUrl = getLoginUrl(request);

        // Bulk creation flow
        if (Array.isArray(body.employees)) {
            if (body.employees.length === 0) {
                return NextResponse.json({ message: 'No employees selected for bulk creation.' }, { status: 400 });
            }

            const { data: authUsers } = await supabaseAdmin.auth.admin.listUsers();
            const existingAuthUsers = (authUsers?.users as any[]) || [];

            const results: any[] = [];
            for (const emp of body.employees) {
                try {
                    const res = await provisionSingleAccount({
                        employeeId: emp.employeeId,
                        employeeDbId: emp.employeeDbId,
                        email: emp.email,
                        displayName: emp.displayName,
                        department: emp.department,
                        position: emp.position,
                        role: emp.role,
                        password: emp.password,
                        canRequestItems: Boolean(emp.canRequestItems),
                        loginUrl,
                        existingAuthUsers,
                    });
                    results.push({ ...res, employeeDbId: emp.employeeDbId, displayName: emp.displayName, success: true });
                } catch (err: any) {
                    results.push({
                        employeeDbId: emp.employeeDbId,
                        email: emp.email,
                        displayName: emp.displayName,
                        success: false,
                        error: err?.message || 'Failed to create account',
                    });
                }
            }

            const createdCount = results.filter(r => r.success).length;
            const failedCount = results.filter(r => !r.success).length;

            return NextResponse.json({
                success: createdCount > 0,
                message: `Created ${createdCount} account(s)${failedCount > 0 ? `, ${failedCount} failed` : ''}.`,
                results,
                created_count: createdCount,
                failed_count: failedCount,
            }, { status: createdCount > 0 ? 200 : 400 });
        }

        // Single creation flow
        const { employeeId, employeeDbId, email, displayName, department, position, role, password, canRequestItems } = body;

        if (!email) {
            return NextResponse.json({ message: 'Email is required.' }, { status: 400 });
        }

        const effectiveRole = normalizeAssignedRole(role);
        if (!effectiveRole) {
            return NextResponse.json(
                { message: 'Assigned role is required (Admin, Purchase Officer, or Operator).' },
                { status: 400 }
            );
        }

        const result = await provisionSingleAccount({
            employeeId,
            employeeDbId,
            email,
            displayName,
            department,
            position,
            role: effectiveRole,
            password,
            canRequestItems: Boolean(canRequestItems),
            loginUrl,
        });

        return NextResponse.json({
            success: true,
            message: `Account for ${displayName} successfully created with role ${result.role}!`,
            ...result,
        });
    } catch (error: any) {
        console.error('employee-accounts POST error:', error);
        return NextResponse.json(
            { message: error?.message || 'Failed to create employee account.' },
            { status: 500 }
        );
    }
}

// PATCH: Update password, toggle Request Portal access, or update role
export async function PATCH(request: Request) {
    try {
        const body = await request.json();
        const { action } = body;

        // 1. Toggle Request Portal access (single or bulk)
        if (action === 'toggle_request_access') {
            const { canRequestItems, userId, email, targets } = body;
            const flag = Boolean(canRequestItems);

            if (Array.isArray(targets) && targets.length > 0) {
                let updatedCount = 0;
                for (const t of targets) {
                    const query = t.userId
                        ? supabaseAdmin.from('users').update({ can_request_items: flag, updated_at: new Date().toISOString() }).eq('id', t.userId)
                        : supabaseAdmin.from('users').update({ can_request_items: flag, updated_at: new Date().toISOString() }).eq('email', (t.email || '').trim().toLowerCase());
                    const { error } = await query;
                    if (error) {
                        if (error.message?.includes('can_request_items') || error.code === '42703') {
                            return NextResponse.json({
                                message: 'Column "can_request_items" does not exist in the users table yet. Please run the SQL migration first.',
                                missing_column: true,
                            }, { status: 400 });
                        }
                        throw error;
                    }
                    updatedCount++;
                }

                return NextResponse.json({
                    success: true,
                    message: `${flag ? 'Granted' : 'Revoked'} Request Portal access for ${updatedCount} user(s).`,
                    can_request_items: flag,
                });
            }

            if (!userId && !email) {
                return NextResponse.json({ message: 'User ID or email is required.' }, { status: 400 });
            }

            const cleanEmail = (email || '').trim().toLowerCase();
            const query = userId
                ? supabaseAdmin.from('users').update({ can_request_items: flag, updated_at: new Date().toISOString() }).eq('id', userId)
                : supabaseAdmin.from('users').update({ can_request_items: flag, updated_at: new Date().toISOString() }).eq('email', cleanEmail);

            const { error } = await query;
            if (error) {
                if (error.message?.includes('can_request_items') || error.code === '42703') {
                    return NextResponse.json({
                        message: 'Column "can_request_items" does not exist in the users table yet. Please run the SQL migration first.',
                        missing_column: true,
                    }, { status: 400 });
                }
                return NextResponse.json({ message: error.message }, { status: 400 });
            }

            try {
                await supabaseAdmin.from('user_activity').insert({
                    user_id: userId || '00000000-0000-0000-0000-000000000000',
                    action: 'REQUEST_ACCESS_UPDATED',
                    module: 'User Management',
                    description: `Admin ${flag ? 'granted' : 'revoked'} Request Portal access for ${cleanEmail || userId}`,
                    created_at: new Date().toISOString(),
                });
            } catch {
                // non-critical
            }

            return NextResponse.json({
                success: true,
                message: `Request Portal access ${flag ? 'granted' : 'revoked'}!`,
                can_request_items: flag,
            });
        }

        // 2. Update Assigned Role
        if (action === 'update_role') {
            const { userId, email, employeeDbId, role } = body;
            const effectiveRole = normalizeAssignedRole(role);
            if (!effectiveRole) {
                return NextResponse.json({ message: 'Valid role is required (Admin, Purchase Officer, or Operator).' }, { status: 400 });
            }
            const cleanEmail = (email || '').trim().toLowerCase();
            if (userId) {
                await supabaseAdmin.auth.admin.updateUserById(userId, {
                    user_metadata: { role: effectiveRole },
                }).catch(() => {});
                await supabaseAdmin.from('users').update({ role: effectiveRole, updated_at: new Date().toISOString() }).eq('id', userId);
            } else if (cleanEmail) {
                await supabaseAdmin.from('users').update({ role: effectiveRole, updated_at: new Date().toISOString() }).eq('email', cleanEmail);
            }
            if (employeeDbId) {
                await supabaseAdmin.from('mock_employees').update({ role: effectiveRole, updated_at: new Date().toISOString() }).eq('id', employeeDbId);
            }
            return NextResponse.json({
                success: true,
                message: `Role updated to ${effectiveRole}.`,
                role: effectiveRole,
            });
        }

        // 3. Default: Admin changes/resets password for an employee
        const { email, employeeDbId, userId: providedUserId } = body;
        let newPassword = body.newPassword;

        if (!email && !providedUserId && !employeeDbId) {
            return NextResponse.json({ message: 'User identification (email or ID) is required.' }, { status: 400 });
        }

        if (!newPassword) {
            newPassword = generateStrongPassword();
        }

        const strength = validatePasswordStrength(newPassword);
        if (!strength.valid) {
            return NextResponse.json({ message: strength.reason }, { status: 400 });
        }

        const cleanEmail = (email || '').trim().toLowerCase();
        let targetUserId = providedUserId;

        if (!targetUserId && cleanEmail) {
            const { data: userRec } = await supabaseAdmin
                .from('users')
                .select('id')
                .eq('email', cleanEmail)
                .maybeSingle();

            if (userRec) {
                targetUserId = userRec.id;
            } else {
                const { data: authUsers } = await supabaseAdmin.auth.admin.listUsers();
                const foundAuth = (authUsers?.users as any[])?.find((u: any) => (u.email || '').toLowerCase() === cleanEmail);
                if (foundAuth) targetUserId = foundAuth.id;
            }
        }

        if (targetUserId) {
            const { error: updateAuthError } = await supabaseAdmin.auth.admin.updateUserById(targetUserId, {
                password: newPassword,
            });

            if (updateAuthError) {
                console.error('Error updating Supabase Auth password:', updateAuthError);
                return NextResponse.json({ message: updateAuthError.message }, { status: 400 });
            }

            await supabaseAdmin
                .from('users')
                .update({ updated_at: new Date().toISOString() })
                .eq('id', targetUserId);
        }

        const updateMockQuery = employeeDbId
            ? supabaseAdmin.from('mock_employees').update({
                password_hash: newPassword,
                updated_at: new Date().toISOString(),
            }).eq('id', employeeDbId)
            : supabaseAdmin.from('mock_employees').update({
                password_hash: newPassword,
                updated_at: new Date().toISOString(),
            }).eq('email', cleanEmail);

        const { error: mockUpdateError } = await updateMockQuery;
        if (mockUpdateError) {
            console.error('Error updating mock_employees password_hash:', mockUpdateError);
        }

        try {
            await supabaseAdmin.from('user_activity').insert({
                user_id: targetUserId || '00000000-0000-0000-0000-000000000000',
                action: 'PASSWORD_RESET',
                module: 'User Management',
                description: `Admin changed/reset password for ${cleanEmail || employeeDbId}`,
                created_at: new Date().toISOString(),
            });
        } catch {
            // non-critical
        }

        let emailSent = false;
        if (cleanEmail) {
            try {
                const loginUrl = getLoginUrl(request);
                const emailHtml = `
                <!DOCTYPE html>
                <html>
                <head>
                  <meta charset="utf-8">
                  <title>Airship Express Password Updated</title>
                </head>
                <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b;">
                  <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);">
                    <div style="background-color: #db2777; padding: 24px; text-align: center; color: #ffffff;">
                      <h1 style="margin: 0; font-size: 20px; font-weight: 700;">Airship Express Logistics</h1>
                      <p style="margin: 4px 0 0 0; font-size: 13px; opacity: 0.95;">Security Notification</p>
                    </div>
                    <div style="padding: 28px 24px;">
                      <h2 style="font-size: 18px; font-weight: 600; color: #0f172a; margin-top: 0;">Password Reset Notification</h2>
                      <p style="font-size: 14px; line-height: 1.6; color: #475569;">
                        An administrator has updated the password for your Airship Express portal account.
                      </p>
                      <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 18px; margin: 20px 0;">
                        <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                          <tr>
                            <td style="padding: 7px 0; color: #64748b; width: 140px;">Portal Login URL:</td>
                            <td style="padding: 7px 0; font-weight: 600;"><a href="${loginUrl}" style="color: #db2777; text-decoration: none;">${loginUrl}</a></td>
                          </tr>
                          <tr>
                            <td style="padding: 7px 0; color: #64748b;">Login Email:</td>
                            <td style="padding: 7px 0; font-family: monospace; font-size: 14px; font-weight: 600; color: #0f172a;">${cleanEmail}</td>
                          </tr>
                          <tr>
                            <td style="padding: 7px 0; color: #64748b;">New Password:</td>
                            <td style="padding: 7px 0; font-family: monospace; font-size: 15px; font-weight: 700; color: #db2777;">${newPassword}</td>
                          </tr>
                        </table>
                      </div>
                      <div style="text-align: center; margin-top: 26px;">
                        <a href="${loginUrl}" style="display: inline-block; background-color: #db2777; color: #ffffff; padding: 12px 28px; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 14px;">Sign In Now</a>
                      </div>
                    </div>
                    <div style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 14px 24px; text-align: center; font-size: 12px; color: #94a3b8;">
                      &copy; ${new Date().getFullYear()} Airship Express Logistics Inc. All rights reserved.
                    </div>
                  </div>
                </body>
                </html>
                `;

                const mailResult = await sendSupplyChainEmail({
                    to: [{ email: cleanEmail }],
                    subject: 'Your Airship Express Portal Password Has Been Reset',
                    html: emailHtml,
                    text: `Your Airship Express portal password has been reset.\n\nLogin URL: ${loginUrl}\nEmail: ${cleanEmail}\nNew Password: ${newPassword}`,
                });
                emailSent = mailResult.success;
            } catch (mailErr) {
                console.error('Password reset email notification failed:', mailErr);
            }
        }

        return NextResponse.json({
            success: true,
            message: 'Password changed successfully!',
            email: cleanEmail,
            newPassword,
            email_sent: emailSent,
        });
    } catch (error: any) {
        console.error('employee-accounts PATCH error:', error);
        return NextResponse.json(
            { message: error?.message || 'Failed to update employee account.' },
            { status: 500 }
        );
    }
}

async function removeSingleAccount(params: {
    userId?: string | null;
    email?: string | null;
    employeeDbId?: string | null;
    existingAuthUsers?: any[];
}) {
    const cleanEmail = (params.email || '').trim().toLowerCase();
    let targetUserId = params.userId || null;

    if (!targetUserId && cleanEmail) {
        const { data: userRec } = await supabaseAdmin
            .from('users')
            .select('id')
            .eq('email', cleanEmail)
            .maybeSingle();
        if (userRec?.id) {
            targetUserId = userRec.id;
        } else if (params.existingAuthUsers) {
            const foundAuth = params.existingAuthUsers.find((u: any) => (u.email || '').toLowerCase() === cleanEmail);
            if (foundAuth?.id) targetUserId = foundAuth.id;
        }
    }

    if (targetUserId) {
        await supabaseAdmin.from('sessions').delete().eq('user_id', targetUserId);
        await supabaseAdmin.from('users').delete().eq('id', targetUserId);
        try {
            await supabaseAdmin.auth.admin.deleteUser(targetUserId);
        } catch (authDelErr) {
            console.warn('Auth deleteUser warning:', authDelErr);
        }
    } else if (cleanEmail) {
        await supabaseAdmin.from('sessions').delete().eq('email', cleanEmail);
        await supabaseAdmin.from('users').delete().eq('email', cleanEmail);
    }

    if (params.employeeDbId) {
        await supabaseAdmin
            .from('mock_employees')
            .update({ password_hash: null, role: null, updated_at: new Date().toISOString() })
            .eq('id', params.employeeDbId);
    } else if (cleanEmail) {
        await supabaseAdmin
            .from('mock_employees')
            .update({ password_hash: null, role: null, updated_at: new Date().toISOString() })
            .eq('email', cleanEmail);
    }

    try {
        await supabaseAdmin.from('user_activity').insert({
            user_id: targetUserId || '00000000-0000-0000-0000-000000000000',
            action: 'ACCOUNT_REMOVED',
            module: 'User Management',
            description: `Admin removed portal account for ${cleanEmail || params.employeeDbId}`,
            created_at: new Date().toISOString(),
        });
    } catch {
        // non-critical
    }
}

// DELETE: Remove single OR bulk portal account(s)
export async function DELETE(request: Request) {
    try {
        const body = await request.json();

        if (Array.isArray(body.accounts)) {
            if (body.accounts.length === 0) {
                return NextResponse.json({ message: 'No accounts selected for removal.' }, { status: 400 });
            }
            const { data: authUsers } = await supabaseAdmin.auth.admin.listUsers();
            const existingAuthUsers = (authUsers?.users as any[]) || [];

            let removedCount = 0;
            for (const acc of body.accounts) {
                await removeSingleAccount({
                    userId: acc.userId,
                    email: acc.email,
                    employeeDbId: acc.employeeDbId,
                    existingAuthUsers,
                });
                removedCount++;
            }

            return NextResponse.json({
                success: true,
                message: `Removed ${removedCount} portal account(s).`,
                removed_count: removedCount,
            });
        }

        const { userId, email, employeeDbId } = body;
        if (!userId && !email && !employeeDbId) {
            return NextResponse.json({ message: 'User identification is required.' }, { status: 400 });
        }

        await removeSingleAccount({ userId, email, employeeDbId });

        return NextResponse.json({
            success: true,
            message: `Account for ${email || employeeDbId} removed successfully.`,
        });
    } catch (error: any) {
        console.error('employee-accounts DELETE error:', error);
        return NextResponse.json(
            { message: error?.message || 'Failed to remove employee account.' },
            { status: 500 }
        );
    }
}
