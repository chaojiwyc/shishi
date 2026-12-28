import ui from "../ui/index.html?raw";

// Only the generic shell is available offline. No user identity or records go in this response.
export const dynamic = "force-dynamic";
export function GET() {
  return new Response(ui, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Language": "zh-CN",
      "Cache-Control": "private, no-cache",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'"
    }
  });
}
