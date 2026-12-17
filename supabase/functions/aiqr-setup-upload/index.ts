// Retired: the owner setup link was removed (customers give only basic details on the website).
// Kept as a stub so the deployed function refuses every call; delete it in the Supabase dashboard when convenient.
Deno.serve(() => new Response(JSON.stringify({ ok: false, error: 'This link is no longer used.' }), { status: 410, headers: { 'content-type': 'application/json' } }));
