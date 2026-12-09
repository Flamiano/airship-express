import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { createClient } from "@supabase/supabase-js";

const apiKey = process.env.GEMINI_SUPPLYCHAIN_API_KEY;
const supabaseUrl = process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_URL || "";
const serviceRoleKey = process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPPLYCHAIN_SUPABASE_ANON_KEY || "";

const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
        autoRefreshToken: false,
        persistSession: false,
    },
});

const FALLBACK_MODELS = [
    process.env.GEMINI_SUPPLYCHAIN_MODEL || "gemini-3.5-flash-lite",
    "gemini-3.5-flash-lite",
    "gemini-3.8-flash",
    "gemini-2.5-flash",
];

async function generateWithFallback(genAI: any, contents: any[]) {
    let lastError: any = null;
    for (const model of FALLBACK_MODELS) {
        try {
            const response = await genAI.models.generateContent({
                model,
                contents,
            });
            if (response && response.text) {
                return response;
            }
        } catch (err: any) {
            console.warn(`[analyze-document] Model ${model} failed, trying next fallback:`, err?.message || err);
            lastError = err;
        }
    }
    throw lastError || new Error("All Gemini models unavailable");
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const {
            file,
            userPrompt = "",
            mode = "normal",
            role = "User",
            userId = null,
            userName = "User",
            userEmail = ""
        } = body;

        const normalizedRole = (role || "").toLowerCase().trim();
        const isSearchDocMode = mode === "search_document";

        const isManagementRole = /^(admin|super\s*admin|manager|executive|supervisor)$/i.test(normalizedRole);
        const isStaffRole = !isManagementRole; // Staff, Operator, Employee, etc. only see what they inserted

        if (!file || !file.base64) {
            return NextResponse.json(
                { success: false, error: "No document or picture provided." },
                { status: 400 }
            );
        }

        // Clean base64 data
        let pureBase64 = file.base64;
        if (pureBase64.includes(",")) {
            pureBase64 = pureBase64.split(",")[1];
        }

        const mimeType = file.type || "image/png";
        const fileName = file.name || "uploaded_document";

        if (!apiKey) {
            return NextResponse.json({
                success: false,
                error: "Gemini API key is not configured.",
            }, { status: 500 });
        }

        const genAI = new GoogleGenAI({ apiKey });

        const promptText = isSearchDocMode ? `
You are AIRY, the Google Lens Vision & Logistics Intelligence Engine for Airship Express.
The user uploaded an image/file named: "${fileName}" to perform GOOGLE LENS DOCUMENT SEARCH across all system document records.
User message/prompt: "${userPrompt || "Search and identify matching supply chain records for this document/picture like Google Lens."}".

Your tasks:
1. DEEP VISUAL & OCR INSPECTION (Google Lens Style):
   - Extract ALL readable text, table rows, totals, reference numbers, dates, addresses, barcodes, and tracking labels ("ocr_text").
   - If there is NO text or this is just a photograph (e.g. warehouse facility, forklift, damaged package, fleet truck, equipment, badges, pallet), provide a comprehensive, detailed visual description ("visual_description") of what is seen in the photo: physical objects, machinery, environment, packaging condition, colors, materials, and layout.
   - List key visual objects, parts, equipment, or items recognized in the image ("visual_objects": array of strings).
   - Check the file name ("${fileName}") for supplementary context (PO numbers, document type, dates).

2. METADATA & FIELD EXTRACTION:
   - "document_type": e.g. "Official Receipt", "Tax Invoice", "Purchase Order", "Delivery Receipt", "Proof of Delivery", "Quality Inspection", "Warehouse Facility Photo", "Parcel Shipping Label", "Equipment Photo", "Fleet Vehicle Photo", "Merchandise / Item Photo"
   - "detected_category": e.g. "documents", "photos", "Procurement", "Warehousing", "Inventory", "Fleet"
   - "item_identification": Name or subject of the item/character/product/equipment/scene depicted
   - "vendor_name": Merchant, supplier, brand, logistics provider, or manufacturer name if visible (e.g. "Petron", "ABC Logistics", "Shell")
   - "reference_number": Primary clearly visible PO#, Invoice#, OR#, DR#, SI#, Tracking#, Serial#, Barcode, Model#, or Batch# from the document or image. CRITICAL: If no reference code or barcode is visibly printed on the image, you MUST return null. NEVER invent synthetic codes.
   - "reference_numbers": Array of ALL visible reference codes printed on the document (PO#, Invoice#, OR#, DR#, SI#, Tracking#, Batch#, TIN). Empty array if none.
   - "line_items": Array of key product/item names or service descriptions visibly listed on the receipt/document (up to 12 items). Empty array if none.
   - "date": Date if visible normalized as YYYY-MM-DD (e.g. "2026-08-22") or null
   - "total_amount": Numerical grand total / net amount due in PHP as a number (e.g. 1715.50) or null if not applicable
   - "quantity_estimate": Estimated count or quantity of items visible
   - "condition_status": Visual or order status (e.g. "Good Condition", "Ready for Pickup", "Delivered", "Damaged", "In Storage", "New / Sealed")
   - "summary": A clear 2-3 sentence description explaining what is depicted in the picture or document
   - "key_observations": Bullet points of noteworthy visual observations and details
   - "search_keywords": Array of 4-10 specific search keywords to query the database (including prominent OCR words, reference codes, subject name, supplier name, visual object tags)

3. SCOPE CHECK:
   - Only flag "is_out_of_scope": true if completely unrelated to business, logistics, media gallery, or supply chain (e.g. domestic cooking recipe, personal selfie with no context). For any uploaded photo, receipt, or warehouse asset, flag false.

Return ONLY a valid JSON object without markdown formatting, backticks, or fences:
{
  "is_out_of_scope": false,
  "out_of_scope_reason": null,
  "document_type": "Official Receipt / Warehouse Photo / etc",
  "detected_category": "documents / photos",
  "item_identification": "Item, character, or product name",
  "vendor_name": "Supplier or Brand if any",
  "reference_number": "PO-641123 or TRK20260522000014 or null",
  "reference_numbers": ["PO-641123", "INV-8821"],
  "line_items": ["Steel Bearing 6204", "Industrial Lubricant 1L"],
  "date": "2026-08-22",
  "total_amount": 1715,
  "quantity_estimate": "1 pc",
  "condition_status": "Good condition",
  "ocr_text": "All transcribed text from the document or null",
  "visual_description": "Detailed visual description of the photo or image content",
  "visual_objects": ["forklift", "wooden pallet", "steel rack"],
  "summary": "Clear visual description of the picture and file name context",
  "key_observations": ["Observation 1", "Observation 2"],
  "search_keywords": ["LBC", "Caloocan", "TRK20260522000014", "Parcel Tracking"]
}
` : `
You are AIRY, the expert AI Supply Chain, Media Gallery & Logistics Assistant for Airship Express.
The user uploaded an image/file named: "${fileName}" in normal chat.
User prompt / question: "${userPrompt || "Describe what is shown in this picture/document and provide key details."}".

Your tasks:
1. SCOPE VERIFICATION:
   - If completely unrelated to supply chain, logistics, media gallery assets, receipts, or products, flag "is_out_of_scope": true.
   - Otherwise flag false.

2. CHAT FULFILLMENT & DESCRIPTION:
   - Answer what the user specifically asked in their prompt.
   - If the user did not provide a specific prompt, provide a clean description and breakdown of the document/image.
   - Extract OCR text if present ("ocr_text") and visual description of the photo ("visual_description").

Return ONLY a valid JSON object without markdown formatting, backticks, or fences:
{
  "is_out_of_scope": false,
  "out_of_scope_reason": null,
  "chat_response": "Clear, friendly, and comprehensive answer directly fulfilling the user's prompt or describing the uploaded image/document.",
  "document_type": "Warehouse Photo / Merchandise / Receipt / etc",
  "item_identification": "Item, character, or product name",
  "vendor_name": "Supplier or Brand if any",
  "reference_number": "PO or Tracking # if visible",
  "total_amount": 1715,
  "quantity_estimate": "1 pc",
  "condition_status": "Good condition",
  "ocr_text": "Extracted text or null",
  "visual_description": "Detailed description of the image",
  "visual_objects": ["box", "pallet"],
  "summary": "Brief summary of the image",
  "key_observations": ["Observation 1", "Observation 2"]
}
`;

        const response = await generateWithFallback(genAI, [
            {
                role: "user",
                parts: [
                    { text: promptText },
                    {
                        inlineData: {
                            data: pureBase64,
                            mimeType: mimeType.startsWith("image/") ? mimeType : (mimeType === "application/pdf" ? "application/pdf" : "image/png"),
                        },
                    },
                ],
            },
        ]);

        const rawText = response.text || "";
        const cleanJsonStr = rawText
            .replace(/```json/gi, "")
            .replace(/```/g, "")
            .trim();

        let parsedAnalysis: any = {};
        try {
            parsedAnalysis = JSON.parse(cleanJsonStr);
        } catch (e) {
            console.error("Failed to parse Gemini output as JSON:", rawText);
            parsedAnalysis = {
                is_out_of_scope: false,
                document_type: mimeType.startsWith("image/") ? "Media Gallery Photo" : "Document Analysis",
                summary: rawText || "Analyzed uploaded picture/document.",
                ocr_text: null,
                visual_description: rawText || "",
                visual_objects: [],
                key_observations: [],
                search_keywords: [fileName.replace(/\.[^/.]+$/, "")],
            };
        }

        // Generic stop words to prevent broad noisy matches (including English prompt filler words)
        const GENERIC_STOP_WORDS = new Set([
            "receipt", "receipts", "official", "invoice", "invoices", "image", "images",
            "photo", "photos", "picture", "pictures", "screenshot", "document", "documents",
            "scan", "scanned", "file", "files", "upload", "uploaded", "png", "jpg", "jpeg", "pdf", "webp",
            "new", "temp", "copy", "airship", "express", "download", "attachment", "null", "undefined",
            "item", "items", "general", "photo-removebg-preview", "image-removebg-preview",
            "removebg", "preview", "bg", "remove", "img", "untitled", "asset", "assets",
            "anime", "artwork", "character", "style", "illustration", "wallpaper", "drawing", "render",
            "portrait", "graphic", "design", "digital", "high-contrast", "media",
            "student", "students", "school", "uniform", "uniforms", "people", "person", "man", "woman",
            "boy", "girl", "child", "children", "family", "face", "selfie", "clothes", "medals", "ribbons",
            "grad", "graduation", "event", "party", "food", "animal", "pet", "dog", "cat", "friend", "friends",
            "search", "database", "with", "from", "this", "that", "find", "match", "using", "please",
            "show", "look", "about", "record", "records", "here", "the", "and", "for", "are", "was", "total"
        ]);

        // Clean file name and strip Windows/browser duplicate suffixes like " (5)" or " - Copy"
        const rawBaseName = fileName.replace(/\.[^/.]+$/, "").trim();
        const normalizedBaseName = rawBaseName
            .replace(/\s*\(\d+\)$/g, "")
            .replace(/\s*-\s*Copy(?:\s*\(\d+\))?$/i, "")
            .trim();

        const extractedPoPatterns = (
            fileName.match(/\b(?:PO|PR|INV|OR|DR|SI|TRK|BATCH|ORD)[-_ ]?[A-Za-z0-9]+\b/gi) || []
        ).map((s: string) => s.trim());
        const extractedNumbers = (fileName.match(/\b\d{4,}\b/g) || []).map((s: string) => s.trim());

        const ocrRefMatches = parsedAnalysis.ocr_text
            ? (String(parsedAnalysis.ocr_text).match(/\b(?:PO|PR|INV|OR|DR|SI|TRK|BATCH|ORD|TIN)[-_ #:]*[A-Za-z0-9-]{4,}\b/gi) || []).map((s: string) => s.trim())
            : [];

        // Fill reference_number from file name or OCR if AI didn't catch it
        if (!parsedAnalysis.reference_number && extractedPoPatterns.length > 0) {
            parsedAnalysis.reference_number = extractedPoPatterns[0];
        }
        if (!parsedAnalysis.reference_number && ocrRefMatches.length > 0) {
            parsedAnalysis.reference_number = ocrRefMatches[0];
        }

        const aiRefList = Array.isArray(parsedAnalysis.reference_numbers)
            ? parsedAnalysis.reference_numbers
            : [];

        const highPriorityRefTerms = Array.from(new Set([
            parsedAnalysis.reference_number,
            ...aiRefList,
            ...extractedPoPatterns,
            ...ocrRefMatches,
            ...extractedNumbers
        ])).filter((term): term is string => {
            if (!term || typeof term !== "string") return false;
            const clean = term.trim();
            if (/^\d{1,3}$/.test(clean)) return false;
            return clean.length >= 4 && !GENERIC_STOP_WORDS.has(clean.toLowerCase());
        });

        // Tokenize filename, ignoring short pure numbers < 4 digits and generic stop words
        const nameTokens = normalizedBaseName
            .split(/[-_\s.,+()]+/)
            .map((t: string) => t.trim())
            .filter((t: string) => {
                if (/^\d{1,3}$/.test(t)) return false;
                return t.length >= 3 && !GENERIC_STOP_WORDS.has(t.toLowerCase());
            });

        // Extract sub-tokens from item_identification and line_items
        const rawLineItems = Array.isArray(parsedAnalysis.line_items) ? parsedAnalysis.line_items : [];
        const lineItemTokens = [parsedAnalysis.item_identification || "", ...rawLineItems]
            .join(" ")
            .split(/[-_\s.,+()/]+/)
            .map((t: string) => t.trim().toLowerCase())
            .filter((t: string) => {
                if (/^\d{1,3}$/.test(t)) return false;
                return t.length >= 3 && !GENERIC_STOP_WORDS.has(t);
            });

        // Extract sub-tokens from visual_objects (Google Lens visual object tags)
        const visualObjectTokens: string[] = [];
        (parsedAnalysis.visual_objects || []).forEach((obj: string) => {
            if (typeof obj !== "string") return;
            const clean = obj.trim().toLowerCase();
            if (clean.length >= 3 && !GENERIC_STOP_WORDS.has(clean) && !/^\d+$/.test(clean)) {
                visualObjectTokens.push(clean);
            }
        });

        // Extract tokens from search_keywords
        const keywordTokens: string[] = [];
        (parsedAnalysis.search_keywords || []).forEach((kw: string) => {
            if (typeof kw !== "string") return;
            const cleanKw = kw.trim();
            if (cleanKw.length >= 3 && !GENERIC_STOP_WORDS.has(cleanKw.toLowerCase()) && !/^\d{1,3}$/.test(cleanKw)) {
                keywordTokens.push(cleanKw);
            }
            if (cleanKw.includes(" ") || cleanKw.includes("-")) {
                cleanKw.split(/[-_\s.,+()]+/).forEach((sub: string) => {
                    const cleanSub = sub.trim();
                    if (cleanSub.length >= 3 && !GENERIC_STOP_WORDS.has(cleanSub.toLowerCase()) && !/^\d{1,3}$/.test(cleanSub)) {
                        keywordTokens.push(cleanSub);
                    }
                });
            }
        });

        // Add user prompt tokens ONLY if user entered explicit custom notes
        const explicitPromptTokens: string[] = [];
        const trimmedUserPrompt = typeof userPrompt === "string" ? userPrompt.trim() : "";
        if (trimmedUserPrompt) {
            trimmedUserPrompt.split(/[-_\s.,+()]+/).forEach((pt: string) => {
                const cleanPt = pt.trim();
                if (cleanPt.length >= 3 && !GENERIC_STOP_WORDS.has(cleanPt.toLowerCase()) && !/^\d{1,3}$/.test(cleanPt)) {
                    explicitPromptTokens.push(cleanPt);
                }
            });
        }

        const isGenericBaseName = GENERIC_STOP_WORDS.has(normalizedBaseName.toLowerCase()) || 
            normalizedBaseName.toLowerCase().startsWith("image-removebg") ||
            normalizedBaseName.toLowerCase().startsWith("screenshot") ||
            normalizedBaseName.toLowerCase().startsWith("untitled") ||
            /^\d+$/.test(normalizedBaseName);

        let matchedDocument: any = null;
        let matchedDocumentsList: any[] = [];
        const seenCandidateDocs = new Map<string, any>();

        const getDocPublicUrl = (doc: { file_url?: string | null; storage_path?: string | null; supplier_id?: any; supplier?: any }) => {
            if (doc.file_url && /^(https?:\/\/|data:|blob:)/i.test(doc.file_url.trim())) {
                return doc.file_url.trim();
            }
            const storagePath = (doc.storage_path || "").trim();
            if (!storagePath || storagePath.toLowerCase() === "pending" || storagePath.toLowerCase().startsWith("pending/")) {
                return "";
            }
            try {
                const isSupplierDoc = storagePath.startsWith("suppliers/") || Boolean(doc.supplier_id) || Boolean(doc.supplier);
                const bucket = isSupplierDoc ? "supplier_documents" : "documents";
                const { data } = supabaseAdmin.storage.from(bucket).getPublicUrl(storagePath);
                return data?.publicUrl || "";
            } catch {
                return "";
            }
        };

        // If image was classified as out of scope (personal photos, students, memes, pets, etc.)
        // and does NOT have an explicit PO/Tracking/Logistics reference, immediately return out-of-scope!
        const hasExplicitLogisticsRef = highPriorityRefTerms.some(t => /^(?:PO|PR|INV|TRK|BATCH|ORD)[-_ ]?[A-Za-z0-9]+/i.test(t));
        if (parsedAnalysis.is_out_of_scope && !hasExplicitLogisticsRef) {
            return NextResponse.json({
                success: true,
                isOutOfScope: true,
                analysis: parsedAnalysis,
                response: `⚠️ **Out of Scope Request**\n\n${parsedAnalysis.out_of_scope_reason || "The uploaded image or file is a personal or non-operational photo outside the scope of Airship Express Supply Chain operations."}\n\n**AIRY specializes in:**\n• Warehouse inventory tracking and stock identification\n• Analyzing photos of parcels, gallery media, and freight\n• Verifying and OCR parsing supplier invoices and receipts\n• Checking purchase requests and purchase orders\n• Auditing delivery batches and fleet photos`,
                matchedDocument: null,
                matchedDocuments: [],
            });
        }

        // ROLE-BASED ACCESS CONTROL:
        // Managers, Admins, Supervisors can search and view all system records.
        // Staff, Employees, etc. can ONLY see and match documents that they inserted / uploaded!
        const canUserAccessDoc = (doc: any) => {
            if (!isStaffRole) return true; // Management roles can access all records
            
            // For Staff / Employee: Check if the document was inserted/uploaded by this user
            const matchesUserId = Boolean(userId && doc.user_id && String(doc.user_id).toLowerCase() === String(userId).toLowerCase());
            const matchesForcedUserId = Boolean(userId && doc.force_inserted_by && String(doc.force_inserted_by).toLowerCase() === String(userId).toLowerCase());
            const matchesUserName = Boolean(userName && doc.uploaded_by && doc.uploaded_by.trim().toLowerCase() === userName.trim().toLowerCase());
            const matchesUserEmail = Boolean(userEmail && doc.uploaded_by && doc.uploaded_by.trim().toLowerCase() === userEmail.trim().toLowerCase());

            return matchesUserId || matchesForcedUserId || matchesUserName || matchesUserEmail;
        };

        const addCandidateDoc = (doc: any) => {
            if (!doc || !doc.id) return;
            // Exclude document if staff member is searching and the document belongs to someone else (e.g. manager)
            if (!canUserAccessDoc(doc)) return;
            if (!seenCandidateDocs.has(doc.id)) {
                seenCandidateDocs.set(doc.id, doc);
            }
        };

        // GOOGLE LENS DOCUMENT SEARCH:
        // Fetch candidate pool in parallel + targeted reference lookup, then run normalized multi-signal scoring
        if (isSearchDocMode) {
            try {
                const sanitizedRefs = highPriorityRefTerms
                    .map((t) => t.replace(/[,()"%]/g, "").trim())
                    .filter((t) => t.length >= 4)
                    .slice(0, 6);

                const sanitizedKeywords = Array.from(
                    new Set(
                        [
                            parsedAnalysis.vendor_name,
                            ...keywordTokens,
                            ...visualObjectTokens,
                            ...explicitPromptTokens,
                        ]
                            .filter((t): t is string => typeof t === "string")
                            .map((t) => t.replace(/[,()"%]/g, "").trim())
                            .filter((t) => t.length >= 4 && !GENERIC_STOP_WORDS.has(t.toLowerCase()))
                    )
                ).slice(0, 5);

                const refPromise = sanitizedRefs.length > 0
                    ? (() => {
                        const refClauses: string[] = [];
                        for (const ref of sanitizedRefs) {
                            refClauses.push(`po_number.ilike.%${ref}%`);
                            refClauses.push(`file_name.ilike.%${ref}%`);
                            refClauses.push(`title.ilike.%${ref}%`);
                            refClauses.push(`extracted_text.ilike.%${ref}%`);
                        }
                        return supabaseAdmin
                            .from("supplier_documents")
                            .select("*")
                            .or(refClauses.join(","))
                            .order("created_at", { ascending: false })
                            .limit(25);
                    })()
                    : Promise.resolve({ data: [] as any[] });

                const keywordFallbackPromise = sanitizedKeywords.length > 0
                    ? (() => {
                        const kwClauses: string[] = [];
                        for (const kw of sanitizedKeywords) {
                            kwClauses.push(`supplier.ilike.%${kw}%`);
                            kwClauses.push(`title.ilike.%${kw}%`);
                            kwClauses.push(`file_name.ilike.%${kw}%`);
                            kwClauses.push(`extracted_text.ilike.%${kw}%`);
                        }
                        return supabaseAdmin
                            .from("supplier_documents")
                            .select("*")
                            .or(kwClauses.join(","))
                            .order("created_at", { ascending: false })
                            .limit(25);
                    })()
                    : Promise.resolve({ data: [] as any[] });

                const [recentDocsRes, suppliersRes, extraRefRes, extraKwRes] = await Promise.all([
                    supabaseAdmin
                        .from("supplier_documents")
                        .select("*")
                        .order("created_at", { ascending: false })
                        .limit(300),
                    supabaseAdmin.from("suppliers").select("id, name"),
                    refPromise,
                    keywordFallbackPromise,
                ]);

                (recentDocsRes.data || []).forEach(addCandidateDoc);
                (extraRefRes.data || []).forEach(addCandidateDoc);
                (extraKwRes.data || []).forEach(addCandidateDoc);

                // Resolve linked supplier names & scoped purchase_orders only for referenced purchase_id values
                const supplierNameById = new Map<number, string>();
                (suppliersRes.data || []).forEach((s: any) => {
                    if (s.id && s.name) supplierNameById.set(Number(s.id), String(s.name));
                });

                const referencedPurchaseIds = Array.from(
                    new Set(
                        Array.from(seenCandidateDocs.values())
                            .map((d: any) => d.purchase_id)
                            .filter((id: any): id is string => typeof id === "string" && id.trim().length > 0)
                    )
                );

                const poInfoById = new Map<string, { po_number?: string; supplier_name?: string }>();
                if (referencedPurchaseIds.length > 0) {
                    const { data: posData } = await supabaseAdmin
                        .from("purchase_orders")
                        .select("id, po_number, supplier_name")
                        .in("id", referencedPurchaseIds);
                    (posData || []).forEach((p: any) => {
                        if (p.id) poInfoById.set(String(p.id), p);
                    });
                }

                // Helpers for accurate normalized matching
                const normalizeAlnum = (val?: string | null) =>
                    String(val || "").toLowerCase().replace(/[^a-z0-9]/g, "");

                const flattenExtractedData = (obj: any): string => {
                    if (!obj) return "";
                    if (typeof obj === "string") return obj;
                    if (Array.isArray(obj)) return obj.map(flattenExtractedData).join(" ");
                    if (typeof obj === "object") {
                        return Object.values(obj).map(flattenExtractedData).join(" ");
                    }
                    return String(obj);
                };

                const isNearTokenMatch = (a: string, b: string): boolean => {
                    if (a === b) return true;
                    if (a.length < 6 || b.length < 6 || Math.abs(a.length - b.length) > 1) return false;
                    // Bounded 1-edit tolerance (substitution, insertion, deletion) for long OCR tokens
                    let i = 0;
                    let j = 0;
                    let edits = 0;
                    while (i < a.length && j < b.length) {
                        if (a[i] === b[j]) {
                            i++;
                            j++;
                        } else {
                            edits++;
                            if (edits > 1) return false;
                            if (a.length > b.length) i++;
                            else if (b.length > a.length) j++;
                            else {
                                i++;
                                j++;
                            }
                        }
                    }
                    return edits + (a.length - i) + (b.length - j) <= 1;
                };

                const parseNumericAmounts = (val: any): number[] => {
                    if (val === null || val === undefined) return [];
                    const matches = String(val).replace(/,/g, "").match(/\d+(?:\.\d+)?/g) || [];
                    return matches
                        .map((m) => parseFloat(m))
                        .filter((n) => !Number.isNaN(n) && n > 0);
                };

                const targetRefsAlnum = Array.from(
                    new Set(highPriorityRefTerms.map((r) => normalizeAlnum(r)).filter((r) => r.length >= 4))
                );

                const uploadedOcrTokens = Array.from(
                    new Set(
                        [
                            ...(String(parsedAnalysis.ocr_text || "")
                                .toLowerCase()
                                .split(/[^a-z0-9]+/)
                                .filter((w) => w.length >= 3 && !GENERIC_STOP_WORDS.has(w))),
                            ...lineItemTokens,
                        ]
                    )
                );

                const targetAmountNum =
                    parsedAnalysis.total_amount !== undefined && parsedAnalysis.total_amount !== null
                        ? parseFloat(String(parsedAnalysis.total_amount).replace(/[^0-9.]/g, ""))
                        : NaN;

                const targetDateIso =
                    typeof parsedAnalysis.date === "string" && /^\d{4}-\d{2}-\d{2}/.test(parsedAnalysis.date.trim())
                        ? parsedAnalysis.date.trim().slice(0, 10)
                        : null;

                const targetDocType = String(parsedAnalysis.document_type || "").toLowerCase().trim();
                const hasMinimalOcr = String(parsedAnalysis.ocr_text || "").trim().length < 25;

                const visualQueryTokens = Array.from(
                    new Set(
                        [
                            ...visualObjectTokens,
                            ...String(parsedAnalysis.item_identification || "")
                                .toLowerCase()
                                .split(/[^a-z0-9]+/)
                                .filter((w) => w.length >= 3 && !GENERIC_STOP_WORDS.has(w)),
                            ...String(parsedAnalysis.visual_description || "")
                                .toLowerCase()
                                .split(/[^a-z0-9]+/)
                                .filter((w) => w.length >= 4 && !GENERIC_STOP_WORDS.has(w)),
                            ...keywordTokens.map((k) => k.toLowerCase()),
                        ]
                    )
                );

                const scoredDocs: any[] = [];

                for (const doc of Array.from(seenCandidateDocs.values())) {
                    if (!canUserAccessDoc(doc)) continue;

                    let score = 0;
                    const matchedCriteria: { label: string; inserted_value: string; matched_value: string }[] = [];
                    const matchReasons: string[] = [];

                    const docExtracted = doc.extracted || {};
                    const linkedPo = doc.purchase_id ? poInfoById.get(String(doc.purchase_id)) : undefined;
                    const resolvedSupplierName =
                        doc.supplier ||
                        (doc.supplier_id ? supplierNameById.get(Number(doc.supplier_id)) : undefined) ||
                        linkedPo?.supplier_name ||
                        docExtracted.vendor_name ||
                        "";
                    const resolvedPoNumber = doc.po_number || linkedPo?.po_number || docExtracted.po_number || "";

                    const combinedDocText = [
                        docExtracted.text,
                        doc.extracted_text,
                        flattenExtractedData(doc.extracted_data),
                        docExtracted.description,
                        docExtracted.summary,
                        doc.notes,
                        doc.title,
                        doc.file_name,
                        resolvedPoNumber,
                        resolvedSupplierName,
                    ]
                        .filter(Boolean)
                        .join(" ")
                        .toLowerCase();

                    const combinedDocAlnum = normalizeAlnum(combinedDocText);
                    const docTitleLower = String(doc.title || "").toLowerCase();
                    const docFileNameLower = String(doc.file_name || "").toLowerCase();
                    const docDescLower = String(docExtracted.description || docExtracted.summary || "").toLowerCase();
                    const docObjectsLower = Array.isArray(docExtracted.visual_objects)
                        ? docExtracted.visual_objects.map((o: any) => String(o).toLowerCase())
                        : [];

                    // 1. Alphanumeric-normalized reference / PO matching (up to 45 pts)
                    if (targetRefsAlnum.length > 0) {
                        const docPoAlnum = normalizeAlnum(resolvedPoNumber);
                        const docFileAlnum = normalizeAlnum(doc.file_name);
                        let bestRefPts = 0;
                        let matchedRefDisplay = "";

                        for (const refAlnum of targetRefsAlnum) {
                            if (docPoAlnum && (docPoAlnum === refAlnum || docPoAlnum.includes(refAlnum) || refAlnum.includes(docPoAlnum))) {
                                bestRefPts = Math.max(bestRefPts, 45);
                                matchedRefDisplay = resolvedPoNumber;
                            } else if (docFileAlnum && docFileAlnum.includes(refAlnum)) {
                                bestRefPts = Math.max(bestRefPts, 38);
                                matchedRefDisplay = doc.file_name;
                            } else if (combinedDocAlnum.includes(refAlnum)) {
                                bestRefPts = Math.max(bestRefPts, 34);
                                matchedRefDisplay = parsedAnalysis.reference_number || refAlnum;
                            }
                        }

                        if (bestRefPts > 0) {
                            score += bestRefPts;
                            matchedCriteria.push({
                                label: "PO / Reference Code",
                                inserted_value: parsedAnalysis.reference_number || highPriorityRefTerms[0],
                                matched_value: matchedRefDisplay,
                            });
                            matchReasons.push(`Ref #${matchedRefDisplay}`);
                        }
                    }

                    // 2. Deduplicated OCR + line-item token overlap (up to 30 pts)
                    if (uploadedOcrTokens.length > 0 && combinedDocText) {
                        const docWordSet = new Set(
                            combinedDocText.split(/[^a-z0-9]+/).filter((w) => w.length >= 3)
                        );
                        const docWordsArray = Array.from(docWordSet);
                        const matchedOcr: string[] = [];

                        for (const tok of uploadedOcrTokens) {
                            if (docWordSet.has(tok) || (tok.length >= 6 && docWordsArray.some((dw) => isNearTokenMatch(tok, dw)))) {
                                matchedOcr.push(tok);
                            }
                        }

                        if (matchedOcr.length > 0) {
                            const overlapRatio = matchedOcr.length / Math.max(1, Math.min(uploadedOcrTokens.length, 15));
                            const ocrPts = Math.min(30, Math.round(overlapRatio * 24) + Math.min(6, matchedOcr.length * 2));
                            score += ocrPts;
                            matchedCriteria.push({
                                label: "OCR & Line-Item Text",
                                inserted_value: matchedOcr.slice(0, 4).join(", "),
                                matched_value: `${matchedOcr.length} matching token${matchedOcr.length > 1 ? "s" : ""}`,
                            });
                            matchReasons.push(`OCR match (${matchedOcr.slice(0, 2).join(", ")})`);
                        }
                    }

                    // 3. Supplier / Vendor match (up to 20 pts)
                    if (parsedAnalysis.vendor_name) {
                        const targetVendor = String(parsedAnalysis.vendor_name).toLowerCase().trim();
                        const docSupplierLower = resolvedSupplierName.toLowerCase().trim();
                        if (targetVendor.length >= 3) {
                            if (docSupplierLower && (docSupplierLower === targetVendor || docSupplierLower.includes(targetVendor) || targetVendor.includes(docSupplierLower))) {
                                score += 20;
                                matchedCriteria.push({
                                    label: "Supplier / Vendor",
                                    inserted_value: parsedAnalysis.vendor_name,
                                    matched_value: resolvedSupplierName,
                                });
                                matchReasons.push(`Supplier "${resolvedSupplierName}"`);
                            } else if (combinedDocText.includes(targetVendor)) {
                                score += 14;
                                matchedCriteria.push({
                                    label: "Vendor Mentioned",
                                    inserted_value: parsedAnalysis.vendor_name,
                                    matched_value: "Found in document text",
                                });
                                matchReasons.push(`Vendor in text: ${parsedAnalysis.vendor_name}`);
                            }
                        }
                    }

                    // 4. Exact numeric price / amount match (15 pts, prevents substring traps like 50 vs 1500)
                    if (!Number.isNaN(targetAmountNum) && targetAmountNum > 0) {
                        const candidateAmounts = [
                            ...parseNumericAmounts(doc.Price),
                            ...parseNumericAmounts(docExtracted.price),
                            ...parseNumericAmounts(docExtracted.total_amount),
                        ];
                        const tolerance = Math.max(1, targetAmountNum * 0.005);
                        const matchedAmt = candidateAmounts.find((amt) => Math.abs(amt - targetAmountNum) <= tolerance);
                        if (matchedAmt !== undefined) {
                            score += 15;
                            matchedCriteria.push({
                                label: "Total Amount",
                                inserted_value: `₱${targetAmountNum.toLocaleString()}`,
                                matched_value: `₱${matchedAmt.toLocaleString()}`,
                            });
                            matchReasons.push(`Amount ₱${matchedAmt.toLocaleString()}`);
                        }
                    }

                    // 5. Date match (8 pts)
                    if (targetDateIso) {
                        const docCreatedDate = doc.created_at ? String(doc.created_at).slice(0, 10) : "";
                        if (docCreatedDate === targetDateIso || combinedDocText.includes(targetDateIso)) {
                            score += 8;
                            matchedCriteria.push({
                                label: "Document Date",
                                inserted_value: targetDateIso,
                                matched_value: docCreatedDate === targetDateIso ? docCreatedDate : "Found in text",
                            });
                            matchReasons.push(`Date ${targetDateIso}`);
                        }
                    }

                    // 6. Document type match (6 pts)
                    if (targetDocType && doc.document_type) {
                        const docTypeLower = String(doc.document_type).toLowerCase();
                        const typeWords = targetDocType.split(/\s+/).filter((w) => w.length >= 4 && !GENERIC_STOP_WORDS.has(w));
                        if (docTypeLower.includes(targetDocType) || targetDocType.includes(docTypeLower) || typeWords.some((tw) => docTypeLower.includes(tw))) {
                            score += 6;
                        }
                    }

                    // 7. Visual object & description overlap (up to 30 pts if minimal/no OCR, else up to 15 pts)
                    let matchedVisually = false;
                    if (visualQueryTokens.length > 0) {
                        const matchedVis = visualQueryTokens.filter(
                            (vt) =>
                                docDescLower.includes(vt) ||
                                docTitleLower.includes(vt) ||
                                docObjectsLower.some((o: string) => o.includes(vt))
                        );
                        if (matchedVis.length > 0) {
                            matchedVisually = true;
                            const maxVisPts = hasMinimalOcr ? 30 : 15;
                            const stepVis = hasMinimalOcr ? 10 : 5;
                            const visPts = Math.min(maxVisPts, matchedVis.length * stepVis);
                            score += visPts;
                            matchedCriteria.push({
                                label: "Visual Content",
                                inserted_value: matchedVis.slice(0, 3).join(", "),
                                matched_value: "Visual & title match",
                            });
                            matchReasons.push(`Visual: ${matchedVis.slice(0, 2).join(", ")}`);
                        }
                    }

                    // 8. Non-generic filename match (12 pts, strictly skipped when filename is generic)
                    if (!isGenericBaseName && normalizedBaseName.length >= 4) {
                        const cleanBase = normalizedBaseName.toLowerCase();
                        const docBaseName = docFileNameLower.replace(/\.[^/.]+$/, "");
                        if (docFileNameLower.includes(cleanBase) || (docBaseName.length >= 4 && cleanBase.includes(docBaseName)) || docTitleLower.includes(cleanBase)) {
                            score += 12;
                            matchedCriteria.push({
                                label: "File Name",
                                inserted_value: fileName,
                                matched_value: doc.file_name,
                            });
                            matchReasons.push(`Filename "${doc.file_name}"`);
                        }
                    }

                    // 9. Explicit user hint tokens (up to 15 pts)
                    if (explicitPromptTokens.length > 0) {
                        const matchedPrompt = explicitPromptTokens.filter((pt) => combinedDocText.includes(pt.toLowerCase()));
                        if (matchedPrompt.length > 0) {
                            score += Math.min(15, matchedPrompt.length * 6);
                            matchedCriteria.push({
                                label: "Search Hint",
                                inserted_value: matchedPrompt.slice(0, 3).join(", "),
                                matched_value: "Matched database fields",
                            });
                        }
                    }

                    const clampedScore = Math.min(99, Math.round(score));
                    const minRequiredScore = hasMinimalOcr && matchedVisually ? 20 : 25;

                    const pubUrl = getDocPublicUrl({
                        file_url: doc.file_url,
                        storage_path: doc.storage_path,
                        supplier_id: doc.supplier_id,
                        supplier: resolvedSupplierName,
                    });
                    const finalReason =
                        matchReasons.length > 0
                            ? `Google Lens Match: ${matchReasons.join(" • ")}`
                            : (matchedCriteria.length > 0 ? `Matched on ${matchedCriteria.map((c) => c.label).join(", ")}` : null);

                    if (clampedScore >= minRequiredScore && matchedCriteria.length > 0 && finalReason) {
                        const matchTier: "exact" | "high" | "partial" =
                            clampedScore >= 75 ? "exact" : clampedScore >= 45 ? "high" : "partial";

                        scoredDocs.push({
                            ...doc,
                            supplier: resolvedSupplierName || doc.supplier,
                            po_number: resolvedPoNumber || doc.po_number,
                            public_url: pubUrl,
                            file_url: pubUrl,
                            source_type: doc.category === "photos" ? "gallery" : "document",
                            match_score: clampedScore,
                            match_tier: matchTier,
                            match_reason: finalReason,
                            matched_criteria: matchedCriteria,
                        });
                    }
                }

                // Sort by Google Lens match score descending, then by created_at desc
                scoredDocs.sort((a, b) => {
                    if (b.match_score !== a.match_score) {
                        return b.match_score - a.match_score;
                    }
                    return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
                });

                matchedDocumentsList = scoredDocs;

            } catch (searchErr) {
                console.error("Error searching documents for Google Lens match:", searchErr);
            }
        }

        matchedDocument = matchedDocumentsList.length > 0 ? matchedDocumentsList[0] : null;
 
        // If a genuine system record was found with score >= 20, mark in-scope
        if (matchedDocument && matchedDocument.match_score >= 20) {
            parsedAnalysis.is_out_of_scope = false;
        }

        // Check if explicitly out of scope and no genuine database record found
        if (parsedAnalysis.is_out_of_scope && !matchedDocument) {
            return NextResponse.json({
                success: true,
                isOutOfScope: true,
                analysis: parsedAnalysis,
                response: `⚠️ **Out of Scope Request**\n\n${parsedAnalysis.out_of_scope_reason || "The uploaded image or file is outside the scope of Airship Express Supply Chain operations."}\n\n**AIRY specializes in:**\n• Warehouse inventory tracking and stock identification\n• Analyzing photos of parcels, gallery media, and freight\n• Verifying and OCR parsing supplier invoices and receipts\n• Checking purchase requests and purchase orders\n• Auditing delivery batches and fleet photos`,
                matchedDocument: null,
                matchedDocuments: [],
            });
        }

        let formattedResponse = "";

        if (!isSearchDocMode) {
            // Normal chat response: fulfill user prompt directly or describe file
            if (parsedAnalysis.chat_response) {
                formattedResponse = parsedAnalysis.chat_response;
            } else {
                formattedResponse = `📷 **Image Analysis:** ${parsedAnalysis.document_type || "Supply Chain Asset"}\n\n`;
                formattedResponse += `${parsedAnalysis.summary || parsedAnalysis.visual_description || "Inspected image and contents."}\n\n`;
                if (parsedAnalysis.item_identification) formattedResponse += `• Item: ${parsedAnalysis.item_identification}\n`;
                if (parsedAnalysis.vendor_name) formattedResponse += `• Brand / Supplier: ${parsedAnalysis.vendor_name}\n`;
                if (parsedAnalysis.quantity_estimate) formattedResponse += `• Quantity: ${parsedAnalysis.quantity_estimate}\n`;
                if (parsedAnalysis.condition_status) formattedResponse += `• Condition: ${parsedAnalysis.condition_status}\n`;
            }
        } else {
            // Document search mode response: structured breakdown + Google Lens match card
            const isPhoto = mimeType.startsWith("image/") && !parsedAnalysis.document_type?.toLowerCase().includes("receipt") && !parsedAnalysis.document_type?.toLowerCase().includes("invoice") && !parsedAnalysis.document_type?.toLowerCase().includes("purchase order");
            formattedResponse = `🔍 **Google Lens Vision & Document Analysis:** ${parsedAnalysis.document_type || (isPhoto ? "Warehouse Photo" : "Document")}\n\n`;
            formattedResponse += `${parsedAnalysis.summary || parsedAnalysis.visual_description || "Image contents, OCR text, and visual metadata inspected."}\n\n`;

            formattedResponse += `**Detected Details:**\n`;
            formattedResponse += `• File Name: \`${fileName}\`\n`;
            if (parsedAnalysis.item_identification) formattedResponse += `• Item / Subject: **${parsedAnalysis.item_identification}**\n`;
            if (parsedAnalysis.detected_category) formattedResponse += `• Category: **${parsedAnalysis.detected_category}**\n`;
            if (parsedAnalysis.vendor_name) formattedResponse += `• Vendor / Supplier / Brand: **${parsedAnalysis.vendor_name}**\n`;
            if (parsedAnalysis.reference_number) formattedResponse += `• Reference / Tracking #: \`${parsedAnalysis.reference_number}\`\n`;
            if (parsedAnalysis.condition_status) formattedResponse += `• Condition / Status: **${parsedAnalysis.condition_status}**\n`;

            if (parsedAnalysis.total_amount !== undefined && parsedAnalysis.total_amount !== null) {
                const rawAmt = String(parsedAnalysis.total_amount).replace(/[^0-9.-]+/g, "");
                const parsedAmt = parseFloat(rawAmt);
                if (!isNaN(parsedAmt) && parsedAmt > 0) {
                    formattedResponse += `• Total Amount: **₱${parsedAmt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}**\n`;
                }
            }

            if (parsedAnalysis.visual_objects && parsedAnalysis.visual_objects.length > 0) {
                formattedResponse += `• Recognized Objects: ${parsedAnalysis.visual_objects.map((o: string) => `\`${o}\``).join(", ")}\n`;
            }

            if (parsedAnalysis.key_observations && parsedAnalysis.key_observations.length > 0) {
                formattedResponse += `\n**Visual Observations:**\n`;
                parsedAnalysis.key_observations.forEach((obs: string) => {
                    formattedResponse += `• ${obs}\n`;
                });
            }
        }

        const formatMatchedPayload = (rawDoc: any) => {
            if (!rawDoc) return null;
            const isImage = (rawDoc.file_type || "").startsWith("image/") ||
                (rawDoc.storage_path || "").match(/\.(jpg|jpeg|png|webp|gif|svg)$/i) ||
                rawDoc.source_type === "gallery" ||
                rawDoc.category === "photos";

            let viewLink = `/documents?search=${encodeURIComponent(rawDoc.title || rawDoc.file_name || rawDoc.po_number || "")}`;
            let targetLabel = "Documents Repository";

            if (isImage || rawDoc.category === "photos") {
                viewLink = `/documents?search=${encodeURIComponent(rawDoc.title || rawDoc.file_name || rawDoc.po_number || "")}`;
                targetLabel = "Media & Documents Gallery";
            }

            const resolvedUrl = getDocPublicUrl(rawDoc);

            return {
                id: String(rawDoc.id),
                title: rawDoc.title || rawDoc.file_name || "Document",
                file_name: rawDoc.file_name || rawDoc.title || "file",
                category: rawDoc.category || "General",
                document_type: rawDoc.document_type || (isImage ? "Media / Photo" : "Document"),
                supplier: rawDoc.supplier || "—",
                po_number: rawDoc.po_number || "—",
                parcel_batch: rawDoc.parcel_batch || null,
                uploaded_by: rawDoc.uploaded_by || "System",
                created_at: rawDoc.created_at || new Date().toISOString(),
                storage_path: rawDoc.storage_path || null,
                public_url: resolvedUrl || null,
                file_url: resolvedUrl || null,
                file_type: rawDoc.file_type || (isImage ? "image/jpeg" : "application/pdf"),
                file_size: rawDoc.file_size || null,
                notes: rawDoc.notes || null,
                price: rawDoc.Price || rawDoc.extracted?.price || null,
                extracted: rawDoc.extracted || null,
                source_type: rawDoc.source_type,
                target_label: targetLabel,
                is_gallery: Boolean(isImage || rawDoc.category === "photos"),
                view_link: viewLink,
                match_score: rawDoc.match_score || 0,
                match_tier: rawDoc.match_tier || "partial",
                match_reason: rawDoc.match_reason || "Google Lens Document Match",
                matched_criteria: rawDoc.matched_criteria || [],
            };
        };

        let matchPayload: any = null;
        let matchedDocumentsPayload: any[] = [];

        if (isSearchDocMode && matchedDocumentsList.length > 0) {
            matchedDocumentsPayload = matchedDocumentsList.slice(0, 8).map(formatMatchedPayload).filter(Boolean);
            matchPayload = matchedDocumentsPayload[0] || null;

            if (matchPayload) {
                formattedResponse += `\n\n🎯 **Google Lens Match Found in ${matchPayload.target_label}:**\n`;
                formattedResponse += `• **Matched Document / Record:** **${matchPayload.title || matchPayload.file_name}** (${matchPayload.category || "Record"})\n`;
                
                if (matchPayload.match_reason) {
                    formattedResponse += `• **Match Verification:** ${matchPayload.match_reason}\n`;
                }

                if (matchPayload.matched_criteria && matchPayload.matched_criteria.length > 0) {
                    formattedResponse += `• **Matched Columns & Criteria:**\n`;
                    for (const crit of matchPayload.matched_criteria) {
                        formattedResponse += `   - **${crit.label}:** Uploaded: \`${crit.inserted_value}\` ⇄ Database: \`${crit.matched_value}\`\n`;
                    }
                }

                const recordDetails: string[] = [];
                if (matchPayload.supplier && matchPayload.supplier !== "—") recordDetails.push(`Supplier: ${matchPayload.supplier}`);
                if (matchPayload.po_number && matchPayload.po_number !== "—") recordDetails.push(`Ref / PO #: ${matchPayload.po_number}`);
                if (matchPayload.document_type) recordDetails.push(`Type: ${matchPayload.document_type}`);
                if (matchPayload.price) recordDetails.push(`Price: ₱${matchPayload.price}`);
                if (recordDetails.length > 0) {
                    formattedResponse += `• **Record Details:** ${recordDetails.join(" • ")}\n`;
                }

                if (matchPayload.extracted?.description) {
                    formattedResponse += `• **Extracted Content Summary:** ${matchPayload.extracted.description.slice(0, 160)}...\n`;
                }

                if (matchedDocumentsPayload.length > 1) {
                    formattedResponse += `\n*(+ ${matchedDocumentsPayload.length - 1} other matching record${matchedDocumentsPayload.length > 2 ? 's' : ''} found in database)*`;
                }
            } else {
                formattedResponse += `\n\nℹ️ **Google Lens Database Check:** No matching document record found in ${isStaffRole ? "your uploaded documents" : "the database"} for this document/image.`;
            }
        } else if (isSearchDocMode) {
            formattedResponse += `\n\nℹ️ **Google Lens Database Check:** No matching document record found in ${isStaffRole ? "your uploaded documents" : "the database"} for this document/image.`;
        }

        return NextResponse.json({
            success: true,
            isOutOfScope: false,
            analysis: parsedAnalysis,
            response: formattedResponse,
            matchedDocument: matchPayload,
            matchedDocuments: matchedDocumentsPayload,
        });

    } catch (error: any) {
        console.error("Error in analyze-document route:", error);
        return NextResponse.json(
            { success: false, error: error.message || "Failed to analyze document." },
            { status: 500 }
        );
    }
}