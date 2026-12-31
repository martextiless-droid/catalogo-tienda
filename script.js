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
      }).filter(price => price.cantidad_minima > 0 && price.precio_unitario > 0)
        .sort((a, b) => a.cantidad_minima - b.cantidad_minima);
      legacyPrices.set(String(product.id), tiers);
    }
    renderCart();
  }).catch(() => {});

  function normalizarMultiplo(valor, ventaPorDocena = false) {
    if (ventaPorDocena) return 12;
    const multiplo = Math.round(Number(valor) || 1);
    return multiplo >= 1 ? multiplo : 1;
  }
  function esItemPorDocena(item) {
    return Boolean(item?.ventaPorDocena) || Number(item?.multiploVenta) === 12;
  }
  function normalizarCantidad(cantidad, multiplo = 1) {
    const step = Math.max(1, Math.round(Number(multiplo) || 1));
    const parsed = Math.max(1, parseInt(cantidad, 10) || step);
    if (step <= 1) return parsed;
    return Math.max(step, Math.ceil(parsed / step) * step);
  }
  function parseCOP(value) {
    if (typeof value === "number") return Math.round(value);
    const parsed = Number(String(value || "").replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", "."));
    return Number.isFinite(parsed) ? Math.round(parsed) : 0;
  }
  function obtenerEscalaGlobal(totalUnidades) {
    const total = Math.max(0, Number(totalUnidades) || 0);
    if (total >= 120) return 120;
    if (total >= 12) return 12;
    if (total >= 6) return 6;
    return 1;
  }
  function cantidadDeItem(item) {
    const multiplo = normalizarMultiplo(item?.multiploVenta, esItemPorDocena(item));
    return normalizarCantidad(item?.quantity, multiplo);
  }
  function normalizePrices(prices, multiplo = 1) {
    const valid = (Array.isArray(prices) ? prices : []).map(price => {
      const cantidad_minima = Number(price.cantidad_minima ?? price.cantidad) || 0;
      const unitParsed = parseCOP(price.precio_unitario ?? price.unidad ?? price.Unidad);
      const totalParsed = parseCOP(price.valor);
      const precio_unitario = unitParsed || (cantidad_minima > 0 && totalParsed > 0 ? Math.round(totalParsed / cantidad_minima) : 0);
      return { cantidad_minima, precio_unitario };
    }).filter(price => price.cantidad_minima > 0 && price.precio_unitario > 0)
      .sort((a, b) => a.cantidad_minima - b.cantidad_minima);
    if (multiplo > 1) {
      const filtered = valid.filter(price => price.cantidad_minima >= multiplo);
      return filtered.length ? filtered : valid;
    }
    return valid;
  }
  function resolverTarifaPorEscala(tiers, escalaGlobal) {
    if (!Array.isArray(tiers) || !tiers.length) return null;
    const exacta = tiers.find(tier => tier.cantidad_minima === escalaGlobal);
    if (exacta) return { ...exacta, escalaGlobal, esEstimado: false };
    const inferior = tiers.filter(tier => tier.cantidad_minima <= escalaGlobal).at(-1);
    if (inferior) return { ...inferior, escalaGlobal, esEstimado: false };
    return { ...tiers[0], escalaGlobal, esEstimado: true };
  }
  function precioDe(item, totalUnidadesCarrito = totalUnits()) {
    const multiplo = normalizarMultiplo(item?.multiploVenta, esItemPorDocena(item));
    const storedPrices = normalizePrices(item?.prices, multiplo);
    const legacyId = String(item?.id || "").replace(/^supabase-/, "");
    const tiers = storedPrices.length || String(item?.id || "").startsWith("supabase-")
      ? storedPrices
      : normalizePrices(legacyPrices.get(legacyId) || [], multiplo);
    const escalaGlobal = obtenerEscalaGlobal(totalUnidadesCarrito);
    return resolverTarifaPorEscala(tiers, escalaGlobal);
  }
  function money(value) { return `$${Number(value || 0).toLocaleString("es-CO")}`; }

  function loadCart() {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      if (!Array.isArray(data)) return [];
      return data.map(item => {
        const ventaPorDocena = esItemPorDocena(item);
        const multiploVenta = normalizarMultiplo(item.multiploVenta, ventaPorDocena);
        return {
          ...item,
          ventaPorDocena,
          multiploVenta,
          quantity: normalizarCantidad(item.quantity, multiploVenta)
        };
      });
    } catch (_) { return []; }
  }
  function saveCart(){ localStorage.setItem(STORAGE_KEY, JSON.stringify(cart)); }
  function getCardName(btn){
    const card=btn.closest(".product"), title=card&&card.querySelector("h3");
    return title ? title.textContent.trim() : `Ref ${btn.dataset.id||""}`.trim();
  }
  function getProductImage(btn){
    const explicitImage=btn.dataset.image||"";
    const cardImage=btn.closest(".product")?.querySelector("img");
    const detailImage=document.getElementById("product-img");
    const source=explicitImage||cardImage?.currentSrc||cardImage?.src||detailImage?.currentSrc||detailImage?.src||"";
    try {
      const imageUrl=new URL(source,location.href);
      return ["http:","https:"].includes(imageUrl.protocol)?imageUrl.href:"";
    } catch (_) { return ""; }
  }
  function addToCart(item){
    const id=String(item.id);
    const ventaPorDocena=esItemPorDocena(item);
    const multiploVenta=normalizarMultiplo(item.multiploVenta,ventaPorDocena);
    const qty=normalizarCantidad(item.quantity??multiploVenta,multiploVenta);
    const prices = normalizePrices(item.prices, multiploVenta);
    const existing=cart.find(x=>String(x.id)===id);
    if(existing){
      existing.ventaPorDocena=ventaPorDocena||esItemPorDocena(existing);
      existing.multiploVenta=normalizarMultiplo(existing.ventaPorDocena?12:Math.max(multiploVenta,Number(existing.multiploVenta)||1),existing.ventaPorDocena);
      existing.quantity=normalizarCantidad((Number(existing.quantity)||0)+qty,existing.multiploVenta);
      if(item.image)existing.image=item.image;
      if(prices.length)existing.prices=normalizePrices(prices,existing.multiploVenta);
    } else {
      cart.push({id,name:item.name,quantity:qty,image:item.image||"",prices,ventaPorDocena,multiploVenta});
    }
    saveCart(); renderCart(); openCart(); animateCartFeedback();
  }
  function actualizarPreciosProducto(id, prices, meta = {}){
    const targetId=`supabase-${id}`;
    const matches=cart.filter(row=>
      String(row.id)===targetId ||
      String(row.productId||"")===String(id) ||
      String(row.productId||"")===targetId
    );
    if(!matches.length)return;
    const hasMeta = meta && (typeof meta.ventaPorDocena === "boolean" || Number(meta.multiploVenta) >= 1);
    for(const item of matches){
      if(hasMeta){
        item.ventaPorDocena=Boolean(meta.ventaPorDocena)||Number(meta.multiploVenta)===12;
        item.multiploVenta=normalizarMultiplo(meta.multiploVenta,item.ventaPorDocena);
        item.quantity=normalizarCantidad(item.quantity,item.multiploVenta);
      }
      const multiplo = normalizarMultiplo(item.multiploVenta, esItemPorDocena(item));
      const normalized=normalizePrices(prices, multiplo);
      if(normalized.length)item.prices=normalized;
    }
    saveCart();
    renderCart();
  }
  window.MartexCart={
    setProductPrices:actualizarPreciosProducto,
    getGlobalTier:()=>obtenerEscalaGlobal(totalUnits()),
    recalculate:renderCart
  };
  function changeQty(id,delta){
    const item=cart.find(x=>String(x.id)===String(id)); if(!item)return;
    const step=normalizarMultiplo(item.multiploVenta,esItemPorDocena(item));
    const nextQty=(Number(item.quantity)||0)+(delta*step);
    if(nextQty<=0) cart=cart.filter(x=>String(x.id)!==String(id));
    else item.quantity=normalizarCantidad(nextQty,step);
    saveCart(); renderCart();
  }
  function removeItem(id){ cart=cart.filter(x=>String(x.id)!==String(id)); saveCart(); renderCart(); }
  function totalUnits(){ return cart.reduce((s,x)=>s+cantidadDeItem(x),0); }
  function whatsappMessage(){
    const units=totalUnits();
    const escalaGlobal=obtenerEscalaGlobal(units);
    let text="Hola, quiero cotizar estos productos:\n\n";
    let subtotal=0, pendientes=0, hayEstimados=false, aplicoEscalaGlobal=false;
    cart.forEach(item=>{
      const porDocena=esItemPorDocena(item);
      const multiplo=normalizarMultiplo(item.multiploVenta,porDocena);
      const qty=normalizarCantidad(item.quantity,multiplo);
      const itemNorm={...item,quantity:qty,ventaPorDocena:porDocena,multiploVenta:multiplo};
      const tier=precioDe(itemNorm, units);
      const docenas=porDocena?qty/multiplo:0;
      const etiquetaDocena=porDocena?`${docenas} ${docenas===1?"docena":"docenas"} · `:"";
      const etiquetaUnidad=qty===1?"unidad":"unidades";
      if(tier){
        if(tier.esEstimado) hayEstimados=true;
        if(!tier.esEstimado && tier.cantidad_minima===escalaGlobal) aplicoEscalaGlobal=true;
        const lineTotal=tier.precio_unitario*qty; subtotal+=lineTotal;
        const extraDocena=porDocena?` (${money(tier.precio_unitario*multiplo)}/docena)`:"";
        text+=`Ref ${item.name.replace(/^Ref[: ]*/i,"")} — ${qty} ${etiquetaUnidad} (${etiquetaDocena}${tier.esEstimado?`estimado con tarifa desde ${tier.cantidad_minima}`:`tarifa desde ${tier.cantidad_minima}`}) — ${money(tier.precio_unitario)} c/u${extraDocena} — ${money(lineTotal)}\n`;
      } else {
        pendientes++;
        text+=`Ref ${item.name.replace(/^Ref[: ]*/i,"")} — ${qty} ${etiquetaUnidad}${porDocena?` (${docenas} ${docenas===1?"docena":"docenas"})`:""} — precio por confirmar\n`;
      }
    });
    text+=`\nTotal de unidades: ${units}\n`;
    if(units>0 && subtotal && aplicoEscalaGlobal) text+=`Escala aplicada (surtido): tarifa desde ${escalaGlobal} ${escalaGlobal===1?"unidad":"unidades"}\n`;
    if(subtotal) text+=`Subtotal estimado: ${money(subtotal)}\n`;
    if(hayEstimados) text+="Las cantidades bajo el mínimo se estiman con la tarifa inicial; confirmar el valor final.\n";
    if(pendientes) text+=`${pendientes} referencia(s) requieren confirmación del precio.\n`;
    text+="\n¿Me confirman disponibilidad y precio final?";
    return text;
  }
  function renderCart(){
    const container=document.getElementById("cart-items"), count=document.getElementById("cart-count");
    const total=document.getElementById("cart-total"), estimate=document.getElementById("cart-estimated-total"), wa=document.getElementById("whatsapp-cart-link");
    const units=totalUnits();
    let knownTotal=0, hasUnpriced=false, hasEstimated=false;
    for(const item of cart){
      const qty=cantidadDeItem(item);
      const tier=precioDe(item, units);
      if(tier){
        knownTotal+=tier.precio_unitario*qty;
        if(tier.esEstimado) hasEstimated=true;
      } else {
        hasUnpriced=true;
      }
    }
    if(count) count.textContent=units;
    if(total) total.textContent=units;
    if(estimate) estimate.textContent=knownTotal?`${money(knownTotal)}${hasUnpriced?" + por confirmar":""}`:"Por cotizar";
    const estimateNote=document.getElementById("cart-estimate-note");
    if(estimateNote) estimateNote.textContent=hasEstimated?"Cantidades bajo el mínimo: estimado con la tarifa inicial; valor final por confirmar.":hasUnpriced?"Hay referencias sin precio cargado; se confirma por WhatsApp.":"";
    if(!container)return;
    if(!cart.length){
      container.innerHTML='<div class="cart-empty">Tu carrito está vacío.<br>Agrega las referencias que te interesan.</div>';
    } else {
      container.innerHTML=cart.map(item=>{
        const porDocena=esItemPorDocena(item);
        const multiplo=normalizarMultiplo(item.multiploVenta,porDocena);
        const qty=normalizarCantidad(item.quantity,multiplo);
        const docenas=porDocena?qty/multiplo:0;
        const imageUrl=safeImageUrl(item.image);
        const imageMarkup=imageUrl
          ? `<img class="cart-item-image" src="${escapeAttr(imageUrl)}" alt="" loading="lazy">`
          : '<div class="cart-item-image cart-item-image-placeholder" aria-hidden="true">🧺</div>';
        const badgeMarkup=porDocena
          ? `<span class="cart-item-badge">Solo por docena (×${multiplo})</span>`
          : "";
        const qtyLabel=porDocena ? `${qty} u (${docenas} doc)` : String(qty);
        const minusTitle=porDocena ? `Restar 1 docena (${multiplo} u)` : "Restar 1 unidad";
        const plusTitle=porDocena ? `Sumar 1 docena (${multiplo} u)` : "Sumar 1 unidad";
        return `
        <div class="cart-item">
          ${imageMarkup}
          <div><div class="cart-item-name">${escapeHtml(item.name)}${badgeMarkup}</div>
          <div class="cart-item-sub">${tierSummary({...item,quantity:qty,ventaPorDocena:porDocena,multiploVenta:multiplo}, units)}</div>
          <div class="cart-controls">
            <button type="button" data-cart-minus="${escapeAttr(item.id)}" title="${escapeAttr(minusTitle)}" aria-label="${escapeAttr(minusTitle)}">−</button>
            <span class="cart-qty">${escapeHtml(qtyLabel)}</span>
            <button type="button" data-cart-plus="${escapeAttr(item.id)}" title="${escapeAttr(plusTitle)}" aria-label="${escapeAttr(plusTitle)}">+</button>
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
  function tierSummary(item, totalUnidades = totalUnits()){
    const porDocena=esItemPorDocena(item);
    const multiplo=normalizarMultiplo(item.multiploVenta,porDocena);
    const qty=normalizarCantidad(item.quantity,multiplo);
    const docenas=porDocena?qty/multiplo:0;
    const tier=precioDe(item, totalUnidades);
    if(!tier) return porDocena
      ? `${qty} u (${docenas} ${docenas===1?"docena":"docenas"}) · precio por confirmar`
      : `${qty===1?"1 unidad":`${qty} unidades`} · precio por confirmar`;
    const total=tier.precio_unitario*qty;
    if(porDocena){
      const etiquetaEscala=tier.esEstimado?`estimado · tarifa desde ${tier.cantidad_minima}`:`tarifa desde ${tier.cantidad_minima}`;
      return `${qty} u (${docenas} ${docenas===1?"docena":"docenas"}) × ${money(tier.precio_unitario)} c/u · ${money(total)} (${money(tier.precio_unitario*multiplo)} / docena · ${etiquetaEscala})`;
    }
    return `${qty} × ${money(tier.precio_unitario)} c/u · ${money(total)}${tier.esEstimado?` estimado (tarifa desde ${tier.cantidad_minima})`:` (tarifa desde ${tier.cantidad_minima})`}`;
  }
  function safeImageUrl(value){
    try {
      const imageUrl=new URL(String(value||""),location.href);
      return ["http:","https:"].includes(imageUrl.protocol)?imageUrl.href:"";
    } catch (_) { return ""; }
  }
  function escapeHtml(v){return String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));}
  function escapeAttr(v){return escapeHtml(v);}
  function openCart(){document.getElementById("cart-panel")?.classList.add("open");document.getElementById("cart-overlay")?.classList.add("open");document.body.classList.add("cart-open");}
  function closeCart(){document.getElementById("cart-panel")?.classList.remove("open");document.getElementById("cart-overlay")?.classList.remove("open");document.body.classList.remove("cart-open");}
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
      const ventaPorDocena=add.dataset.ventaPorDocena==="true"||Number(add.dataset.multiploVenta)===12;
      const multiploVenta=normalizarMultiplo(add.dataset.multiploVenta,ventaPorDocena);
      let quantity=multiploVenta;
      const qtyInput=document.getElementById("product-qty");
      if(add.id==="add-product-to-cart" && qtyInput){
        quantity=normalizarCantidad(qtyInput.value,multiploVenta);
        qtyInput.value=String(quantity);
      }
      let prices=[];
      try { prices=JSON.parse(add.dataset.prices||"[]"); } catch (_) {}
      if(!prices.length) prices=legacyPrices.get(id.replace(/^supabase-/,""))||[];
      if(id)addToCart({id,name,quantity,image:getProductImage(add),prices,ventaPorDocena,multiploVenta});
      return;
    }
    if(event.target.closest("#open-cart")){event.preventDefault();openCart();return;}
    if(event.target.closest("#cart-close")||event.target.closest("#cart-overlay")){closeCart();return;}
    const plus=event.target.closest("[data-cart-plus]"); if(plus){changeQty(plus.dataset.cartPlus,1);return;}
    const minus=event.target.closest("[data-cart-minus]"); if(minus){changeQty(minus.dataset.cartMinus,-1);return;}
    const remove=event.target.closest("[data-cart-remove]"); if(remove)removeItem(remove.dataset.cartRemove);
  });

  window.addEventListener("storage", event => {
    if (event.key !== STORAGE_KEY) return;
    cart = loadCart();
    renderCart();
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
      caption.textContent = card.dataset.ventaPorDocena === "true"
        ? "c/u en paquete de 12 · solo docenas"
        : "precio mayorista";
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
    if (card.dataset.ventaPorDocena === "true" && !imageArea.querySelector(".product-dozen-badge")) {
      const dozenBadge = document.createElement("span");
      dozenBadge.className = "product-dozen-badge";
      dozenBadge.textContent = `Solo docena (×${card.dataset.multiploVenta || "12"})`;
      imageArea.appendChild(dozenBadge);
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
