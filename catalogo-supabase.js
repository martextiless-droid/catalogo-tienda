(() => {
  const SUPABASE_URL = "https://nsuxvytaogbnrlopzfgi.supabase.co";
  const SUPABASE_KEY = "sb_publishable_A61mORZLeNZ4hd4x4INGjQ_XS0U1Xap";
  const cliente = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  const galeria = document.querySelector(".products");
  if (!galeria) return;

  function normalizarReferencia(valor) {
    return String(valor || "").replace(/^ref(?:erencia)?\s*[:#]?\s*/i, "").trim().toLowerCase();
  }

  function normalizarCategoria(valor) {
    return String(valor||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase();
  }

  function referenciasLocales() {
    return new Map(Array.from(galeria.querySelectorAll(".product"), tarjeta => {
      const titulo = tarjeta.querySelector("h3");
      return [normalizarReferencia(titulo?.textContent), tarjeta];
    }).filter(([referencia]) => referencia));
  }

  function elemento(tag, texto) {
    const nodo = document.createElement(tag);
    nodo.textContent = texto ?? "";
    return nodo;
  }

  function imagenesDe(producto) {
    const adicionales = Array.isArray(producto.imagenes_url)
      ? producto.imagenes_url.filter(Boolean)
      : [];
    return adicionales.length ? adicionales : (producto.imagen_url ? [producto.imagen_url] : []);
  }

  function precioDestacado(lista) {
    const mayorCantidad = lista.reduce((actual, precio) =>
      !actual || Number(precio.cantidad_minima) > Number(actual.cantidad_minima) ? precio : actual, null);
    if (!mayorCantidad) return "Precios por consultar";
    const valor = Number(mayorCantidad.precio_unitario).toLocaleString("es-CO");
    return `Mayorista desde $${valor} c/u (${mayorCantidad.cantidad_minima}u)`;
  }

  function crearTarjeta(producto, precios) {
    const tarjeta = document.createElement("article");
    tarjeta.className = "product";
    tarjeta.dataset.cat = producto.categoria || "";
    tarjeta.dataset.subcat = producto.subcategoria || "";

    const enlace = document.createElement("a");
    enlace.href = `producto.html?id=${encodeURIComponent(producto.id)}&origen=supabase`;
    const imagenPrincipal = imagenesDe(producto)[0];
    if (imagenPrincipal) {
      const imagen = document.createElement("img");
      imagen.src = imagenPrincipal;
      imagen.alt = producto.referencia ? `Ref ${producto.referencia}` : (producto.nombre || "Producto");
      imagen.loading = "lazy";
      enlace.appendChild(imagen);
    }
    tarjeta.appendChild(enlace);

    tarjeta.appendChild(elemento("h3", producto.referencia ? `Ref ${producto.referencia}` : producto.nombre));
    tarjeta.appendChild(elemento("p", precioDestacado(precios)));

    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = "btn-cart-add add-to-cart";
    boton.dataset.id = `supabase-${producto.id}`;
    boton.dataset.name = producto.referencia || producto.nombre || `ID ${producto.id}`;
    boton.dataset.prices = JSON.stringify(precios.map(precio => ({
      cantidad_minima: Number(precio.cantidad_minima),
      precio_unitario: Number(precio.precio_unitario)
    })));
    window.MartexCart?.setProductPrices(producto.id, precios);
    boton.textContent = "Agregar al carrito 🛒";
    tarjeta.appendChild(boton);
    return tarjeta;
  }

  function aplicarFiltroActual() {
    const parametros = new URLSearchParams(window.location.search);
    const categoria = normalizarCategoria(parametros.get("cat") || "all");
    const subcategoria = normalizarCategoria(parametros.get("subcat") || "all");

    galeria.querySelectorAll(".product").forEach(tarjeta => {
      if (!tarjeta.dataset.supabaseProduct) return;
      const categoriaProducto = normalizarCategoria(tarjeta.dataset.cat || "");
      const subcategoriaProducto = normalizarCategoria(tarjeta.dataset.subcat || "");
      const coincideCategoria = categoria === "all" || categoriaProducto === categoria;
      const coincideSubcategoria = categoria !== "pijamas" || subcategoria === "all" || subcategoriaProducto === subcategoria;
      tarjeta.style.display = coincideCategoria && coincideSubcategoria ? "" : "none";
    });
  }

  async function cargarCategoriasCatalogo(){
    const {data,error}=await cliente.from("catalogo_categorias").select("nombre").eq("activa",true).order("orden").order("nombre");
    if(error){console.warn("No se pudieron cargar las categorías del catálogo:",error.message);return;}
    const categorias=data||[],select=document.getElementById("catalog-category"),selected=normalizarCategoria(new URLSearchParams(location.search).get("cat")||"all");
    if(select){select.replaceChildren(new Option("Todas las categorías","all"));for(const category of categorias)select.add(new Option(category.nombre,normalizarCategoria(category.nombre)));if(Array.from(select.options).some(option=>option.value===selected))select.value=selected;select.dispatchEvent(new Event("change",{bubbles:true}));}
    for(const nav of document.querySelectorAll(".catbar,.footer-links")){
      const known=new Set(Array.from(nav.querySelectorAll('a[href*="cat="]')).map(link=>{try{return normalizarCategoria(new URL(link.href,location.href).searchParams.get("cat"));}catch{return "";}}));
      for(const category of categorias){const value=normalizarCategoria(category.nombre);if(known.has(value))continue;const link=document.createElement("a");link.className=nav.classList.contains("catbar")?"cat-link":"";link.href=`index.html?cat=${encodeURIComponent(value)}`;link.textContent=category.nombre;nav.appendChild(link);known.add(value);}
    }
  }

  async function cargarProductosPublicados() {
    const { data: productos, error: errorProductos } = await cliente
      .from("productos")
      .select("id, referencia, nombre, categoria, subcategoria, imagen_url, imagenes_url, publicado, eliminado")
      .order("id", { ascending: true });

    if (errorProductos) throw errorProductos;
    if (!productos.length) return;

    const ids = productos.filter(producto => producto.publicado && !producto.eliminado).map(producto => producto.id);
    if (!ids.length) {
      for (const producto of productos) {
        const referencia = normalizarReferencia(producto.referencia);
        existentes.get(referencia)?.remove();
        existentes.delete(referencia);
      }
      aplicarFiltroActual();
      return;
    }
    const { data: precios, error: errorPrecios } = await cliente
      .from("precios")
      .select("producto_id, cantidad_minima, precio_unitario")
      .in("producto_id", ids)
      .order("cantidad_minima", { ascending: true });

    if (errorPrecios) throw errorPrecios;

    const preciosPorProducto = new Map();
    for (const precio of precios) {
      const lista = preciosPorProducto.get(precio.producto_id) || [];
      lista.push(precio);
      preciosPorProducto.set(precio.producto_id, lista);
    }

    const existentes = referenciasLocales();
    for (const producto of productos) {
      const referencia = normalizarReferencia(producto.referencia);
      const tarjetaAnterior = existentes.get(referencia);
      if (producto.eliminado || !producto.publicado) {
        tarjetaAnterior?.remove();
        existentes.delete(referencia);
        continue;
      }
      const tarjeta = crearTarjeta(producto, preciosPorProducto.get(producto.id) || []);
      tarjeta.dataset.supabaseProduct = "true";
      if (tarjetaAnterior) tarjetaAnterior.replaceWith(tarjeta);
      else galeria.appendChild(tarjeta);
      if (referencia) existentes.set(referencia, tarjeta);
    }

    aplicarFiltroActual();
  }

  async function cargarBannerMasVendido() {
    const banner = document.getElementById("best-seller-banner");
    if (!banner) return;
    const { data, error } = await cliente.rpc("catalogo_productos_mas_vendidos");
    if (error) throw error;
    const lideres = new Map((data || []).map(item => [item.periodo, item]));
    if (!lideres.size) { banner.hidden = true; return; }

    const labels = { semana: "La más vendida de la semana", mes: "La más vendida del mes", anio: "La más vendida del año" };
    const buttons = [...banner.querySelectorAll("[data-best-seller-period]")];
    const title = document.getElementById("best-seller-title");
    const description = document.getElementById("best-seller-description");
    const units = document.getElementById("best-seller-units");
    const reference = document.getElementById("best-seller-reference");
    const productLink = document.getElementById("best-seller-product");
    const image = document.getElementById("best-seller-image");
    const placeholder = document.getElementById("best-seller-image-placeholder");
    const availablePeriods = buttons.map(button => button.dataset.bestSellerPeriod).filter(period => lideres.has(period));
    let activePeriod = availablePeriods.includes(banner.dataset.period) ? banner.dataset.period : (availablePeriods.includes("semana") ? "semana" : availablePeriods[0]);

    const selectPeriod = period => {
      const leader = lideres.get(period);
      if (!leader) return;
      activePeriod = period;
      banner.dataset.period = period;
      buttons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.bestSellerPeriod === period)));
      title.textContent = labels[period];
      const identifier = leader.referencia ? `Ref ${leader.referencia}` : (leader.nombre || "Producto destacado");
      description.textContent = leader.nombre && leader.referencia ? `${leader.nombre} · ${identifier}` : identifier;
      units.textContent = `${Number(leader.unidades).toLocaleString("es-CO")} unidades netas vendidas en este periodo`;
      reference.textContent = identifier;
      productLink.href = `producto.html?id=${encodeURIComponent(leader.producto_id)}&origen=supabase`;
      const photo = leader.imagen_url || leader.imagenes_url?.[0] || "";
      image.hidden = !photo;
      placeholder.hidden = Boolean(photo);
      if (photo) {
        image.alt = identifier;
        image.onerror = () => { image.hidden = true; placeholder.hidden = false; };
        image.src = photo;
      } else {
        image.removeAttribute("src");
      }
    };

    buttons.forEach(button => {
      button.disabled = !lideres.has(button.dataset.bestSellerPeriod);
      button.onclick = () => selectPeriod(button.dataset.bestSellerPeriod);
    });
    banner.hidden = false;
    selectPeriod(activePeriod);

    if (banner._bestSellerRotationTimer) window.clearInterval(banner._bestSellerRotationTimer);
    if (availablePeriods.length > 1 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      banner._bestSellerRotationTimer = window.setInterval(() => {
        const current = availablePeriods.indexOf(activePeriod);
        selectPeriod(availablePeriods[(current + 1) % availablePeriods.length]);
      }, 8000);
    }
  }

  Promise.all([cargarCategoriasCatalogo(),cargarProductosPublicados()]).catch(error => {
    console.error("No se pudieron cargar los productos publicados desde Supabase:", error);
  });
  cargarBannerMasVendido().catch(error => {
    console.warn("No se pudo cargar el ranking de ventas para el banner:", error.message);
  });
  window.setInterval(() => cargarBannerMasVendido().catch(error => {
    console.warn("No se pudo actualizar el ranking del banner:", error.message);
  }), 15 * 60 * 1000);
})();
