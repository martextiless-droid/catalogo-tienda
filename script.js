/* ===== Carrito Martex ===== */
(() => {
  const STORAGE_KEY = "martex_cart";
  const WA_NUMBER = "573015547616";
  let cart = loadCart();
  const legacyPrices = new Map();

  fetch("productos.json").then(response => response.ok ? response.json() : []).then(products => {
    for (const product of products || []) {
      const tiers = (product.precios || []).map(price => {
        const quantity = Number(price.cantidad) || 0;
        const total = parseCOP(price.valor);
        const unit = parseCOP(price.Unidad || price.unidad);
        return { cantidad_minima: quantity, precio_unitario: unit || (quantity ? Math.round(total / quantity) : 0) };
      }).filter(price => price.cantidad_minima > 0 && price.precio_unitario > 0);
      legacyPrices.set(String(product.id), tiers);
    }
    renderCart();
  }).catch(() => {});

  function parseCOP(value) {
    if (typeof value === "number") return Math.round(value);
    const parsed = Number(String(value || "").replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", "."));
    return Number.isFinite(parsed) ? Math.round(parsed) : 0;
  }
  function normalizePrices(prices) {
    return (Array.isArray(prices) ? prices : []).map(price => ({
      cantidad_minima: Number(price.cantidad_minima ?? price.cantidad) || 0,
      precio_unitario: parseCOP(price.precio_unitario ?? price.unidad ?? price.Unidad)
    })).filter(price => price.cantidad_minima > 0 && price.precio_unitario > 0)
      .sort((a, b) => a.cantidad_minima - b.cantidad_minima);
  }
  function precioDe(item) {
    const storedPrices = normalizePrices(item.prices);
    const legacyId = String(item.id || "").replace(/^supabase-/, "");
    const tiers = storedPrices.length || String(item.id || "").startsWith("supabase-")
      ? storedPrices
      : (legacyPrices.get(legacyId) || []);
    const qty = Number(item.quantity) || 0;
    return tiers.filter(tier => tier.cantidad_minima <= qty).at(-1) || null;
  }
  function money(value) { return `$${Number(value || 0).toLocaleString("es-CO")}`; }

  function loadCart() {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(data) ? data : [];
    } catch (_) { return []; }
  }
  function saveCart(){ localStorage.setItem(STORAGE_KEY, JSON.stringify(cart)); }
  function getCardName(btn){
    const card=btn.closest(".product"), title=card&&card.querySelector("h3");
    return title ? title.textContent.trim() : `Ref ${btn.dataset.id||""}`.trim();
  }
  function getProductImage(btn){
    const cardImage=btn.closest(".product")?.querySelector("img");
    const detailImage=document.getElementById("product-img");
    const source=cardImage?.currentSrc||cardImage?.src||detailImage?.currentSrc||detailImage?.src||"";
    try {
      const imageUrl=new URL(source,location.href);
      return ["http:","https:"].includes(imageUrl.protocol)?imageUrl.href:"";
    } catch (_) { return ""; }
  }
  function addToCart(item){
    const id=String(item.id), qty=Math.max(1,parseInt(item.quantity,10)||1);
    const prices = normalizePrices(item.prices);
    const existing=cart.find(x=>String(x.id)===id);
    if(existing){ existing.quantity+=qty; if(item.image)existing.image=item.image; if(prices.length)existing.prices=prices; }
    else cart.push({id,name:item.name,quantity:qty,image:item.image||"",prices});
    saveCart(); renderCart(); openCart(); animateCartFeedback();
  }
  function actualizarPreciosProducto(id, prices){
    const normalized=normalizePrices(prices);
    if(!normalized.length)return;
    const item=cart.find(row=>String(row.id)===`supabase-${id}`);
    if(!item)return;
    item.prices=normalized;
    saveCart();
    renderCart();
  }
  function crearEnlaceCompartir(id, origen, nombre){
    const previewUrl=new URL("https://nsuxvytaogbnrlopzfgi.supabase.co/functions/v1/martextiles-share");
    previewUrl.searchParams.set("id",String(id));
    if(origen==="supabase")previewUrl.searchParams.set("origen","supabase");
    const text=`Mira ${nombre || "este producto"} de MarTextiles: ${previewUrl.href}`;
    return `https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(text)}`;
  }
  window.MartexCart={setProductPrices:actualizarPreciosProducto,createShareHref:crearEnlaceCompartir};
  function changeQty(id,delta){
    const item=cart.find(x=>String(x.id)===String(id)); if(!item)return;
    item.quantity+=delta;
    if(item.quantity<=0) cart=cart.filter(x=>String(x.id)!==String(id));
    saveCart(); renderCart();
  }
  function removeItem(id){ cart=cart.filter(x=>String(x.id)!==String(id)); saveCart(); renderCart(); }
  function totalUnits(){ return cart.reduce((s,x)=>s+(parseInt(x.quantity,10)||0),0); }
  function whatsappMessage(){
    let text="Hola, quiero cotizar estos productos:\n\n";
    let subtotal=0, pendientes=0;
    cart.forEach(item=>{
      const tier=precioDe(item);
      if(tier){
        const lineTotal=tier.precio_unitario*item.quantity; subtotal+=lineTotal;
        text+=`Ref ${item.name.replace(/^Ref[: ]*/i,"")} — ${item.quantity} unidades (tarifa desde ${tier.cantidad_minima}) — ${money(tier.precio_unitario)} c/u — ${money(lineTotal)}\n`;
      } else {
        pendientes++;
        text+=`Ref ${item.name.replace(/^Ref[: ]*/i,"")} — ${item.quantity} ${item.quantity===1?"unidad":"unidades"} — precio por confirmar\n`;
      }
    });
    text+=`\nTotal de unidades: ${totalUnits()}\n`;
    if(subtotal) text+=`Subtotal estimado con tarifas disponibles: ${money(subtotal)}\n`;
    if(pendientes) text+=`${pendientes} referencia(s) requieren confirmación del precio.\n`;
    text+="\n¿Me confirman disponibilidad y precio final?";
    return text;
  }
  function renderCart(){
    const container=document.getElementById("cart-items"), count=document.getElementById("cart-count");
    const total=document.getElementById("cart-total"), estimate=document.getElementById("cart-estimated-total"), wa=document.getElementById("whatsapp-cart-link");
    const units=totalUnits();
    const knownTotal=cart.reduce((sum,item)=>{const tier=precioDe(item);return sum+(tier?tier.precio_unitario*item.quantity:0);},0);
    const hasUnpriced=cart.some(item=>!precioDe(item));
    if(count) count.textContent=units;
    if(total) total.textContent=units;
    if(estimate) estimate.textContent=knownTotal?`${money(knownTotal)}${hasUnpriced?" + por confirmar":""}`:"Por cotizar";
    if(!container)return;
    if(!cart.length){
      container.innerHTML='<div class="cart-empty">Tu carrito está vacío.<br>Agrega las referencias que te interesan.</div>';
    } else {
      container.innerHTML=cart.map(item=>{
        const imageUrl=safeImageUrl(item.image);
        const imageMarkup=imageUrl
          ? `<img class="cart-item-image" src="${escapeAttr(imageUrl)}" alt="" loading="lazy">`
          : '<div class="cart-item-image cart-item-image-placeholder" aria-hidden="true">🧺</div>';
        return `
        <div class="cart-item">
          ${imageMarkup}
          <div><div class="cart-item-name">${escapeHtml(item.name)}</div>
          <div class="cart-item-sub">${tierSummary(item)}</div>
          <div class="cart-controls">
            <button type="button" data-cart-minus="${escapeAttr(item.id)}">−</button>
            <span class="cart-qty">${item.quantity}</span>
            <button type="button" data-cart-plus="${escapeAttr(item.id)}">+</button>
            <button type="button" class="cart-remove" data-cart-remove="${escapeAttr(item.id)}">Eliminar</button>
          </div></div>
        </div>`;
      }).join("");
    }
    if(wa){
      if(cart.length){ wa.classList.remove("disabled"); wa.href=`https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(whatsappMessage())}`; }
      else { wa.classList.add("disabled"); wa.removeAttribute("href"); }
    }
  }
  function tierSummary(item){
    const tier=precioDe(item);
    if(!tier) return `${item.quantity===1?"1 unidad":`${item.quantity} unidades (menos de 6)`} · precio por confirmar`;
    const total=tier.precio_unitario*item.quantity;
    return `Tarifa desde ${tier.cantidad_minima} unidades · ${money(tier.precio_unitario)} c/u · ${money(total)}`;
  }
  function safeImageUrl(value){
    try {
      const imageUrl=new URL(String(value||""),location.href);
      return ["http:","https:"].includes(imageUrl.protocol)?imageUrl.href:"";
    } catch (_) { return ""; }
  }
  function escapeHtml(v){return String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));}
  function escapeAttr(v){return escapeHtml(v);}
  function openCart(){document.getElementById("cart-panel")?.classList.add("open");document.getElementById("cart-overlay")?.classList.add("open");}
  function closeCart(){document.getElementById("cart-panel")?.classList.remove("open");document.getElementById("cart-overlay")?.classList.remove("open");}
  function replayAnimation(element, className){
    if(!element)return;
    element.classList.remove(className);
    void element.offsetWidth;
    element.classList.add(className);
    element.addEventListener("animationend",()=>element.classList.remove(className),{once:true});
  }
  function animateCartFeedback(){
    document.querySelectorAll(".cart-icon, .cart-panel-icon").forEach(icon=>replayAnimation(icon,"is-bouncing"));
    replayAnimation(document.getElementById("cart-count"),"is-popping");
  }

  document.addEventListener("click",event=>{
    const add=event.target.closest(".add-to-cart, #add-product-to-cart");
    if(add){
      const id=add.dataset.id||"", name=add.dataset.name||getCardName(add);
      let quantity=1;
      const qtyInput=document.getElementById("product-qty");
      if(add.id==="add-product-to-cart" && qtyInput) quantity=Math.max(1,parseInt(qtyInput.value,10)||1);
      let prices=[];
      try { prices=JSON.parse(add.dataset.prices||"[]"); } catch (_) {}
      if(!prices.length) prices=legacyPrices.get(id.replace(/^supabase-/,""))||[];
      if(id)addToCart({id,name,quantity,image:getProductImage(add),prices});
      return;
    }
    if(event.target.closest("#open-cart")){event.preventDefault();openCart();return;}
    if(event.target.closest("#cart-close")||event.target.closest("#cart-overlay")){closeCart();return;}
    const plus=event.target.closest("[data-cart-plus]"); if(plus){changeQty(plus.dataset.cartPlus,1);return;}
    const minus=event.target.closest("[data-cart-minus]"); if(minus){changeQty(minus.dataset.cartMinus,-1);return;}
    const remove=event.target.closest("[data-cart-remove]"); if(remove)removeItem(remove.dataset.cartRemove);
  });

  renderCart();


// ====== Búsqueda y filtros del catálogo ======
const params = new URLSearchParams(location.search);
const catalogGrid = document.querySelector(".products");
const searchInput = document.getElementById("catalog-search");
const categorySelect = document.getElementById("catalog-category");
const subcategorySelect = document.getElementById("catalog-subcategory");
const resultsMessage = document.getElementById("catalog-results");

function normalizeCatalogText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function catalogCards() {
  return Array.from(catalogGrid?.querySelectorAll(".product") || []);
}

function enhanceProductCards() {
  for (const card of catalogCards()) {
    const addButton=card.querySelector(".add-to-cart");
    if(addButton && !card.querySelector(".product-share-link")){
      const rawId=String(addButton.dataset.id||"");
      const isSupabase=rawId.startsWith("supabase-");
      const id=isSupabase?rawId.slice("supabase-".length):rawId;
      const name=addButton.dataset.name||card.querySelector("h3")?.textContent.trim()||`Ref ${id}`;
      const share=document.createElement("a");
      share.className="product-share-link";
      share.href=crearEnlaceCompartir(id,isSupabase?"supabase":"json",name);
      share.target="_blank";
      share.rel="noopener noreferrer";
      share.textContent="Compartir por WhatsApp";
      card.appendChild(share);
    }
    const price = card.querySelector("p");
    const priceMatch = price?.textContent.match(/mayorista\s+desde\s+(.+?)(?:\s*\((\d+)\s*u\))?\s*$/i);
    if (price && priceMatch && price.dataset.priceEnhanced !== "true") {
      price.classList.add("product-price");
      price.replaceChildren();

      const unitPrice = document.createElement("span");
      unitPrice.className = "product-price-unit";
      unitPrice.textContent = priceMatch[1].trim();
      price.appendChild(unitPrice);

      const caption = document.createElement("span");
      caption.className = "product-price-caption";
      caption.textContent = "precio mayorista";
      price.appendChild(caption);
      price.dataset.priceEnhanced = "true";
    }

    const image = card.querySelector("img");
    if (!image) continue;
    let imageArea = image.closest("a");
    if (imageArea) {
      imageArea.classList.add("product-image-link");
    } else {
      imageArea = image.parentElement.closest(".product-image-wrap");
      if (!imageArea) {
        imageArea = document.createElement("span");
        imageArea.className = "product-image-wrap";
        image.parentNode.insertBefore(imageArea, image);
        imageArea.appendChild(image);
      }
    }

    const quantity = priceMatch?.[2];
    if (quantity && !imageArea.querySelector(".product-volume-badge")) {
      const badge = document.createElement("span");
      badge.className = "product-volume-badge";
      badge.setAttribute("aria-hidden", "true");
      badge.textContent = `${quantity}+ unids`;
      imageArea.appendChild(badge);
    }
  }
}

function syncCatalogOptions() {
  const knownCategories = new Set(Array.from(categorySelect.options, option => option.value));
  for (const card of catalogCards()) {
    const category = card.dataset.cat || "";
    const normalizedCategory = normalizeCatalogText(category);
    if (category && !knownCategories.has(normalizedCategory)) {
      categorySelect.add(new Option(category, normalizedCategory));
      knownCategories.add(normalizedCategory);
    }
  }

  const selectedCategory = normalizeCatalogText(categorySelect.value);
  const knownSubcategories = new Set(Array.from(subcategorySelect.options, option => option.value));
  for (const card of catalogCards()) {
    if (selectedCategory !== "all" && normalizeCatalogText(card.dataset.cat) !== selectedCategory) continue;
    const subcategory = card.dataset.subcat || "";
    const normalizedSubcategory = normalizeCatalogText(subcategory);
    if (subcategory && !knownSubcategories.has(normalizedSubcategory)) {
      subcategorySelect.add(new Option(subcategory, normalizedSubcategory));
      knownSubcategories.add(normalizedSubcategory);
    }
  }
}

function updateCatalogUrl() {
  const url = new URL(location.href);
  const category = normalizeCatalogText(categorySelect.value);
  const subcategory = normalizeCatalogText(subcategorySelect.value);
  const query = searchInput.value.trim();

  if (category === "all") url.searchParams.delete("cat");
  else url.searchParams.set("cat", category);
  if (category === "pijamas" && subcategory !== "all") url.searchParams.set("subcat", subcategory);
  else url.searchParams.delete("subcat");
  if (query) url.searchParams.set("q", query);
  else url.searchParams.delete("q");
  history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
}

function applyCatalogFilters(updateUrl = true) {
  if (!catalogGrid || !searchInput || !categorySelect || !subcategorySelect) return;
  enhanceProductCards();
  syncCatalogOptions();

  const category = normalizeCatalogText(categorySelect.value);
  const subcategory = normalizeCatalogText(subcategorySelect.value);
  const query = normalizeCatalogText(searchInput.value);
  subcategorySelect.disabled = category !== "pijamas";

  let visibleCount = 0;
  for (const card of catalogCards()) {
    const productCategory = normalizeCatalogText(card.dataset.cat || "pijamas");
    const productSubcategory = normalizeCatalogText(card.dataset.subcat);
    const searchableText = normalizeCatalogText([
      card.querySelector("h3")?.textContent,
      card.querySelector("p")?.textContent,
      card.querySelector("img")?.alt,
    ].join(" "));
    const matchesCategory = category === "all" || productCategory === category;
    const matchesSubcategory = category !== "pijamas" || subcategory === "all" || productSubcategory === subcategory;
    const matchesQuery = !query || searchableText.includes(query);
    const visible = matchesCategory && matchesSubcategory && matchesQuery;
    card.style.display = visible ? "" : "none";
    if (visible) visibleCount += 1;
  }

  document.querySelectorAll(".cat-link").forEach(link => {
    const url = new URL(link.href, location.href);
    const linkCategory = normalizeCatalogText(url.searchParams.get("cat") || "all");
    link.classList.toggle("active", linkCategory === category);
  });

  if (resultsMessage) {
    resultsMessage.textContent = visibleCount
      ? ` ${visibleCount} producto${visibleCount === 1 ? "" : "s"} encontrado${visibleCount === 1 ? "" : "s"}.`
      : "No encontramos productos con esos criterios. Prueba otra referencia o filtro.";
    resultsMessage.classList.toggle("is-empty", visibleCount === 0);
  }

  if (updateUrl) updateCatalogUrl();
}

if (catalogGrid && categorySelect && subcategorySelect && searchInput) {
  const initialCategory = normalizeCatalogText(params.get("cat") || "all");
  const initialSubcategory = normalizeCatalogText(params.get("subcat") || "all");
  const initialQuery = params.get("q") || "";
  syncCatalogOptions();
  if (Array.from(categorySelect.options).some(option => option.value === initialCategory)) {
    categorySelect.value = initialCategory;
  }
  searchInput.value = initialQuery;
  syncCatalogOptions();
  if (Array.from(subcategorySelect.options).some(option => option.value === initialSubcategory)) {
    subcategorySelect.value = initialSubcategory;
  }

  searchInput.addEventListener("input", () => applyCatalogFilters());
  categorySelect.addEventListener("change", () => {
    if (categorySelect.value !== "pijamas") subcategorySelect.value = "all";
    syncCatalogOptions();
    applyCatalogFilters();
  });
  subcategorySelect.addEventListener("change", () => applyCatalogFilters());
  applyCatalogFilters(false);

  const catalogObserver = new MutationObserver(() => applyCatalogFilters(false));
  catalogObserver.observe(catalogGrid, { childList: true });
}

// Meta Pixel
if (typeof fbq === "function") {
  fbq("track", "ViewCategory", {
    content_category:
      normalizeCatalogText(params.get("subcat")) === "all"
        ? normalizeCatalogText(params.get("cat") || "all")
        : `${normalizeCatalogText(params.get("cat"))}-${normalizeCatalogText(params.get("subcat"))}`
  });
}

})();
