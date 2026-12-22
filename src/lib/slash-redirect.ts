// The router answers /about/ with a temporary 307 to /about. The move is
// permanent, so say 308 and let search engines consolidate the two. Done here
// because a Vercel route rule for this looped (see vite.config.ts).
export function permanentSlashRedirect(request: Request, response: Response): Response {
  if (response.status !== 307) return response;
  const from = new URL(request.url);
  const location = response.headers.get("location");
  if (!location || !from.pathname.endsWith("/")) return response;
  const to = new URL(location, from);
  if (to.origin !== from.origin || to.pathname !== from.pathname.replace(/\/+$/, ""))
    return response;
  return new Response(null, { status: 308, headers: response.headers });
}
