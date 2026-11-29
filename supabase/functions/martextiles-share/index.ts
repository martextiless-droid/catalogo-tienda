type ProductRecord = {
  id: number;
  referencia?: string | null;
  nombre?: string | null;
  descripcion?: string | null;
  imagen_url?: string | null;
  imagenes_url?: string[] | null;
};

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]!);
}

function plainText(value: unknown): string {
  return String(value ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 220);
}

function safeImage(value: unknown): string | null {
  try {
    const url = new URL(String(value ?? ""), "https://martextiles.com/");
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function htmlPage(input: { title: string; description: string; image: string; target: string; shareUrl: string }): Response {
  const title = escapeHtml(input.title);
  const description = escapeHtml(input.description);
  const image = escapeHtml(input.image);
  const target = escapeHtml(input.target);
  const shareUrl = escapeHtml(input.shareUrl);
  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${description}">
<meta property="og:type" content="product"><meta property="og:site_name" content="MarTextiles">
<meta property="og:title" content="${title}"><meta property="og:description" content="${description}">
<meta property="og:url" content="${shareUrl}"><meta property="og:image" content="${image}">
<meta property="og:image:secure_url" content="${image}"><meta property="og:image:alt" content="${title}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}"><meta name="twitter:image" content="${image}">
<link rel="canonical" href="${target}">
<script>window.location.replace(${JSON.stringify(input.target)});</script></head>
<body><p>Abriendo ${title}…</p><p><a href="${target}">Ver producto en MarTextiles</a></p></body></html>`;
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function getSupabaseProduct(id: number): Promise<ProductRecord | null> {
  const base = Deno.env.get("SUPABASE_URL")?.trim().replace(/\/$/, "");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim();
  if (!base || !key) throw new Error("Supabase environment is not configured.");

  const url = new URL(`${base}/rest/v1/productos`);
  url.searchParams.set("select", "id,referencia,nombre,descripcion,imagen_url,imagenes_url");
  url.searchParams.set("id", `eq.${id}`);
  url.searchParams.set("publicado", "eq.true");
  const response = await fetch(url, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error("Could not load the shared product.");
  const products = await response.json() as ProductRecord[];
  return products[0] || null;
}

async function getLegacyProduct(id: number): Promise<Record<string, unknown> | null> {
  const response = await fetch("https://martextiles.com/productos.json", {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) return null;
  const products = await response.json() as Array<Record<string, unknown>>;
  return products.find(product => Number(product.id) === id) || null;
}

Deno.serve(async request => {
  if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
  const requestUrl = new URL(request.url);
  const id = Number(requestUrl.searchParams.get("id"));
  if (!Number.isSafeInteger(id) || id < 1) return new Response("Invalid product id", { status: 400 });

  try {
    const isSupabase = requestUrl.searchParams.get("origen") === "supabase";
    const product = isSupabase ? await getSupabaseProduct(id) : await getLegacyProduct(id);
    if (!product) return new Response("Product not found", { status: 404 });

    const reference = String(product.referencia || "").trim();
    const name = String(product.nombre || (reference ? `Ref ${reference}` : `Ref ${id}`)).trim();
    const title = `${reference ? `Ref ${reference}` : name} | MarTextiles`;
    const description = plainText(product.descripcion) || "Consulta esta referencia y sus precios mayoristas en MarTextiles.";
    const imageCandidates = [
      ...(Array.isArray(product.imagenes_url) ? product.imagenes_url : []),
      product.imagen_url,
      ...(Array.isArray(product.imagenes) ? product.imagenes as string[] : []),
    ];
    const image = imageCandidates.map(safeImage).find(Boolean);
    if (!image) return new Response("Product image not found", { status: 404 });

    const target = new URL("https://martextiles.com/producto.html");
    target.searchParams.set("id", String(id));
    if (isSupabase) target.searchParams.set("origen", "supabase");
    return htmlPage({ title, description, image, target: target.href, shareUrl: request.url });
  } catch (error) {
    console.error("Could not create product share preview:", error);
    return new Response("Could not create product preview", { status: 500 });
  }
});
