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

  function esErrorColumnaDocena(error) {
    const msg = String(error?.message || error?.details || "").toLowerCase();
    return error?.code === "42703" || error?.code === "PGRST204" || msg.includes("venta_por_docena") || msg.includes("multiplo_venta");
  }

  function esVentaPorDocena(producto) {
    return Boolean(producto?.venta_por_docena) || Number(producto?.multiplo_venta) === 12;
  }

  function multiploDeProducto(producto) {
    if (esVentaPorDocena(producto)) return 12;
    const multiplo = Math.round(Number(producto?.multiplo_venta) || 1);
    return multiplo >= 1 ? multiplo : 1;
  }

  function preciosAplicables(lista, multiplo = 1) {
    const validos = (Array.isArray(lista) ? lista : []).filter(p => Number(p.cantidad_minima) > 0 && Number(p.precio_unitario) > 0);
    if (multiplo > 1) {
      const filtrados = validos.filter(p => Number(p.cantidad_minima) >= multiplo);
      return filtrados.length ? filtrados : validos;
    }
    return validos;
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
    const porDocena = esVentaPorDocena(producto);
    const multiplo = multiploDeProducto(producto);
    const preciosVigentes = preciosAplicables(precios, multiplo);
    const tarjeta = document.createElement("article");
    tarjeta.className = "product";
    tarjeta.dataset.cat = producto.categoria || "";
    tarjeta.dataset.subcat = producto.subcategoria || "";
    if (porDocena) {
      tarjeta.dataset.ventaPorDocena = "true";
      tarjeta.dataset.multiploVenta = String(multiplo);
    }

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
    tarjeta.appendChild(elemento("p", precioDestacado(preciosVigentes)));

    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = "btn-cart-add add-to-cart";
    boton.dataset.id = `supabase-${producto.id}`;
    boton.dataset.name = producto.referencia || producto.nombre || `ID ${producto.id}`;
    if (porDocena) {
      boton.dataset.ventaPorDocena = "true";
      boton.dataset.multiploVenta = String(multiplo);
    }
    const tiersSerializados = preciosVigentes.map(precio => ({
      cantidad_minima: Number(precio.cantidad_minima),
      precio_unitario: Number(precio.precio_unitario)
    }));
    boton.dataset.prices = JSON.stringify(tiersSerializados);
    window.MartexCart?.setProductPrices(producto.id, tiersSerializados, {
      ventaPorDocena: porDocena,
      multiploVenta: multiplo
    });
    boton.textContent = porDocena ? `Agregar 1 docena (${multiplo}u) 🛒` : "Agregar al carrito 🛒";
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
    let consultaProductos = await cliente
      .from("productos")
      .select("id, referencia, nombre, categoria, subcategoria, imagen_url, imagenes_url, publicado, eliminado, venta_por_docena, multiplo_venta")
      .order("id", { ascending: true });
    if (consultaProductos.error && esErrorColumnaDocena(consultaProductos.error)) {
      consultaProductos = await cliente
        .from("productos")
        .select("id, referencia, nombre, categoria, subcategoria, imagen_url, imagenes_url, publicado, eliminado")
        .order("id", { ascending: true });
    }
    const { data: productos, error: errorProductos } = consultaProductos;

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

  // Opcional: mapa de URLs de video por referencia normalizada (p. ej. { "1065": "video/1065.mp4" }).
  // Por convención, también se intenta automáticamente "video/<referencia>.mp4" con respaldo seguro a imagen.
  const BEST_SELLER_VIDEOS = {};
  const videosNoDisponibles = new Set();

  function esVistaInicioSinFiltros() {
    const params = new URLSearchParams(window.location.search);
    const catParam = normalizarCategoria(params.get("cat") || "");
    const subcatParam = normalizarCategoria(params.get("subcat") || params.get("estilo") || "");
    const qParam = (params.get("q") || "").trim();
    if (catParam && catParam !== "all") return false;
    if (subcatParam && subcatParam !== "all") return false;
    if (qParam) return false;

    const catSelect = document.getElementById("catalog-category");
    const subcatSelect = document.getElementById("catalog-subcategory");
    const searchInput = document.getElementById("catalog-search");
    if (catSelect && normalizarCategoria(catSelect.value || "all") !== "all") return false;
    if (subcatSelect && !subcatSelect.disabled && normalizarCategoria(subcatSelect.value || "all") !== "all") return false;
    if (searchInput && searchInput.value.trim()) return false;
    return true;
  }

  function formatearIdentidadBanner(leader) {
    const rawName = String(leader.nombre || "").trim();
    const rawRef = String(leader.referencia || "").trim();
    const cleanRef = normalizarReferencia(rawRef);
    const refLabel = rawRef ? `Ref ${rawRef.replace(/^ref(?:erencia)?\s*[:#]?\s*/i, "").trim()}` : "";

    if (!rawName && !refLabel) return { name: "Producto destacado", ref: "" };
    if (!refLabel) return { name: rawName, ref: "" };

    const normalizedName = normalizarReferencia(rawName);
    const nameAlreadyHasRef = !rawName
      || normalizedName === cleanRef
      || (cleanRef && rawName.toLowerCase().includes(cleanRef));

    if (nameAlreadyHasRef) {
      return { name: rawName && normalizedName !== cleanRef ? rawName : "", ref: refLabel };
    }
    return { name: rawName, ref: refLabel };
  }

  function resolverCandidatosVideo(leader) {
    const candidatos = [];
    if (leader.video_url) candidatos.push(String(leader.video_url).trim());
    const ref = normalizarReferencia(leader.referencia);
    if (ref && BEST_SELLER_VIDEOS[ref]) candidatos.push(BEST_SELLER_VIDEOS[ref]);
    if (ref) {
      const encoded = encodeURIComponent(ref);
      candidatos.push(`video/${encoded}.mp4`, `video/${encoded}.webm`);
    }
    return [...new Set(candidatos.filter(src => src && !videosNoDisponibles.has(src)))];
  }

  function resumenPrecioMayorista(lista) {
    const validos = (Array.isArray(lista) ? lista : [])
      .map(p => ({ cantidad_minima: Number(p.cantidad_minima) || 0, precio_unitario: Number(p.precio_unitario) || 0 }))
      .filter(p => p.cantidad_minima > 0 && p.precio_unitario > 0)
      .sort((a, b) => a.cantidad_minima - b.cantidad_minima);
    const mejor = validos.at(-1);
    if (!mejor) return { value: "Precio por consultar", note: "Tarifa mayorista", tiers: [] };
    return {
      value: `$${Math.round(mejor.precio_unitario).toLocaleString("es-CO")} c/u`,
      note: `Mayorista desde ${mejor.cantidad_minima} unds.`,
      tiers: validos
    };
  }

  async function cargarBannerMasVendido() {
    const banner = document.getElementById("best-seller-banner");
    if (!banner) return;
    if (!esVistaInicioSinFiltros()) {
      banner.hidden = true;
      if (banner._bestSellerRotationTimer) {
        window.clearTimeout(banner._bestSellerRotationTimer);
        banner._bestSellerRotationTimer = null;
      }
      return;
    }
    const { data, error } = await cliente.rpc("catalogo_productos_mas_vendidos");
    if (error) throw error;
    const lideres = new Map((data || []).map(item => [item.periodo, item]));
    if (!lideres.size) { banner.hidden = true; return; }
    banner._bestSellerLoaded = true;

    for (const item of lideres.values()) {
      const foto = item.imagen_url || item.imagenes_url?.[0];
      if (foto) {
        const precarga = new Image();
        precarga.src = foto;
      }
    }

    const leaderIds = [...new Set((data || []).map(item => item.producto_id).filter(Boolean))];
    const preciosPorLider = new Map();
    const reglasPorLider = new Map();
    if (leaderIds.length) {
      const [preciosRes, reglasRes] = await Promise.all([
        cliente
          .from("precios")
          .select("producto_id, cantidad_minima, precio_unitario")
          .in("producto_id", leaderIds)
          .order("cantidad_minima", { ascending: true }),
        cliente
          .from("productos")
          .select("id, venta_por_docena, multiplo_venta")
          .in("id", leaderIds)
      ]);
      if (!preciosRes.error) {
        for (const row of preciosRes.data || []) {
          const list = preciosPorLider.get(row.producto_id) || [];
          list.push(row);
          preciosPorLider.set(row.producto_id, list);
        }
      }
      if (!reglasRes.error) {
        for (const row of reglasRes.data || []) reglasPorLider.set(row.id, row);
      }
    }

    const labels = {
      semana: "La más vendida de la semana",
      mes: "La más vendida del mes",
      anio: "La más vendida del año"
    };
    const periodNotes = {
      semana: "unidades netas · esta semana",
      mes: "unidades netas · este mes",
      anio: "unidades netas · este año"
    };

    const buttons = [...banner.querySelectorAll("[data-best-seller-period]")];
    const title = document.getElementById("best-seller-title");
    const nameEl = document.getElementById("best-seller-name");
    const refEl = document.getElementById("best-seller-ref");
    const priceEl = document.getElementById("best-seller-price");
    const priceNoteEl = document.getElementById("best-seller-price-note");
    const unitsEl = document.getElementById("best-seller-units");
    const unitsNoteEl = document.getElementById("best-seller-units-note");
    const addBtn = document.getElementById("best-seller-add");
    const productLink = document.getElementById("best-seller-product");
    const mediaLink = document.getElementById("best-seller-media-link");
    const image = document.getElementById("best-seller-image");
    const video = document.getElementById("best-seller-video");
    const placeholder = document.getElementById("best-seller-image-placeholder");
    const progressBar = document.getElementById("best-seller-progress-bar");
    const progressTrack = progressBar?.parentElement || null;
    const ROTATION_MS = 5000;
    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const finePointerQuery = window.matchMedia("(pointer: fine)");

    const availablePeriods = buttons.map(button => button.dataset.bestSellerPeriod).filter(period => lideres.has(period));
    let activePeriod = availablePeriods.includes(banner.dataset.period)
      ? banner.dataset.period
      : (availablePeriods.includes("semana") ? "semana" : availablePeriods[0]);
    let mediaRequestId = 0;
    let currentMediaKey = "";
    let switchTimer = null;

    const resetVideo = () => {
      if (!video) return;
      video.onloadeddata = null;
      video.onplaying = null;
      video.onerror = null;
      try { video.pause(); } catch (_) {}
      video.removeAttribute("src");
      video.removeAttribute("poster");
      video.load();
      mediaLink?.classList.remove("is-video-ready");
    };

    const cargarMedioBanner = (leader, photo, altText, animate = false) => {
      const requestId = ++mediaRequestId;
      const mediaKey = `${leader.producto_id || ""}|${leader.referencia || ""}|${photo}`;
      const sameMedia = currentMediaKey && currentMediaKey === mediaKey;
      if (sameMedia) return;
      currentMediaKey = mediaKey;

      if (animate && mediaLink) {
        mediaLink.classList.add("is-media-switching");
        window.setTimeout(() => {
          if (requestId === mediaRequestId) mediaLink.classList.remove("is-media-switching");
        }, 160);
      }

      resetVideo();

      if (photo) {
        image.hidden = false;
        placeholder.hidden = true;
        image.alt = altText;
        image.classList.remove("is-ken-burns");
        image.onload = () => {
          if (requestId === mediaRequestId) mediaLink?.classList.remove("is-media-switching");
        };
        image.onerror = () => {
          if (requestId !== mediaRequestId) return;
          image.hidden = true;
          placeholder.hidden = false;
          mediaLink?.classList.remove("is-media-switching");
        };
        image.src = photo;
        void image.offsetWidth;
        image.classList.add("is-ken-burns");
      } else {
        image.hidden = true;
        image.removeAttribute("src");
        placeholder.hidden = false;
      }

      if (!video) return;
      const candidates = resolverCandidatosVideo(leader);
      if (!candidates.length) return;

      const tryCandidate = index => {
        if (requestId !== mediaRequestId) return;
        if (index >= candidates.length) {
          resetVideo();
          return;
        }
        const src = candidates[index];
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        video.autoplay = true;
        video.preload = "metadata";
        if (photo) video.poster = photo;

        const revealVideo = () => {
          if (requestId !== mediaRequestId) return;
          if (video.videoWidth > 0) mediaLink?.classList.add("is-video-ready");
        };

        video.onloadeddata = () => {
          if (requestId !== mediaRequestId) return;
          const playAttempt = video.play();
          if (playAttempt && typeof playAttempt.then === "function") {
            playAttempt.then(revealVideo).catch(() => {
              if (requestId === mediaRequestId) mediaLink?.classList.remove("is-video-ready");
            });
          } else {
            revealVideo();
          }
        };
        video.onplaying = revealVideo;
        video.onerror = () => {
          videosNoDisponibles.add(src);
          tryCandidate(index + 1);
        };
        video.src = src;
        video.load();
      };

      tryCandidate(0);
    };

    const selectPeriod = (period, { animate = false } = {}) => {
      const leader = lideres.get(period);
      if (!leader) return;
      activePeriod = period;
      banner.dataset.period = period;
      buttons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.bestSellerPeriod === period)));

      if (animate) {
        banner.classList.add("is-switching");
        window.clearTimeout(switchTimer);
        switchTimer = window.setTimeout(() => banner.classList.remove("is-switching"), 160);
      }

      title.textContent = labels[period];
      const { name, ref } = formatearIdentidadBanner(leader);
      nameEl.textContent = name;
      nameEl.hidden = !name;
      refEl.textContent = ref;
      refEl.hidden = !ref;

      const reglaLider = reglasPorLider.get(leader.producto_id);
      const porDocena = esVentaPorDocena(reglaLider);
      const multiplo = multiploDeProducto(reglaLider);
      const preciosFiltrados = preciosAplicables(preciosPorLider.get(leader.producto_id), multiplo);
      const precioInfo = resumenPrecioMayorista(preciosFiltrados);
      priceEl.textContent = precioInfo.value;
      priceNoteEl.textContent = porDocena
        ? `${precioInfo.note} · Solo por docena (×${multiplo})`
        : precioInfo.note;

      unitsEl.textContent = `+ de ${Number(leader.unidades || 0).toLocaleString("es-CO")} unds.`;
      unitsNoteEl.textContent = periodNotes[period] || "unidades netas vendidas";

      const detailHref = `producto.html?id=${encodeURIComponent(leader.producto_id)}&origen=supabase`;
      productLink.href = detailHref;
      const altText = [name, ref].filter(Boolean).join(" · ") || "Producto más vendido";
      if (mediaLink) {
        mediaLink.href = detailHref;
        mediaLink.setAttribute("aria-label", `Ver ${altText}`);
      }

      const photo = leader.imagen_url || leader.imagenes_url?.[0] || "";
      if (addBtn) {
        addBtn.dataset.id = `supabase-${leader.producto_id}`;
        addBtn.dataset.name = leader.referencia || leader.nombre || `ID ${leader.producto_id}`;
        addBtn.dataset.prices = JSON.stringify(precioInfo.tiers);
        addBtn.dataset.image = photo;
        if (porDocena) {
          addBtn.dataset.ventaPorDocena = "true";
          addBtn.dataset.multiploVenta = String(multiplo);
          addBtn.textContent = `Agregar 1 docena (${multiplo}u)`;
        } else {
          delete addBtn.dataset.ventaPorDocena;
          delete addBtn.dataset.multiploVenta;
          addBtn.textContent = "Agregar al pedido";
        }
        window.MartexCart?.setProductPrices(leader.producto_id, precioInfo.tiers, {
          ventaPorDocena: porDocena,
          multiploVenta: multiplo
        });
      }

      cargarMedioBanner(leader, photo, altText, animate);
    };

    buttons.forEach(button => {
      button.disabled = !lideres.has(button.dataset.bestSellerPeriod);
      button.onclick = () => {
        selectPeriod(button.dataset.bestSellerPeriod, { animate: true });
        restartRotation();
      };
    });

    const canRotate = () =>
      availablePeriods.length > 1 && !reducedMotionQuery.matches && !banner.hidden && esVistaInicioSinFiltros();

    let remainingMs = ROTATION_MS;
    let cycleStartAt = 0;

    const restartProgressVisual = () => {
      if (!progressTrack || !progressBar) return;
      const enabled = canRotate();
      progressTrack.hidden = !enabled;
      banner.style.setProperty("--bs-rotation-ms", `${ROTATION_MS}ms`);
      progressBar.classList.remove("is-running");
      if (!enabled) return;
      void progressBar.offsetWidth;
      progressBar.classList.add("is-running");
    };

    const stopRotation = () => {
      if (banner._bestSellerRotationTimer) {
        window.clearTimeout(banner._bestSellerRotationTimer);
        banner._bestSellerRotationTimer = null;
      }
    };

    const scheduleStep = delayMs => {
      stopRotation();
      if (!canRotate()) return;
      remainingMs = Math.max(120, delayMs);
      cycleStartAt = performance.now();
      banner.classList.remove("is-rotation-paused");
      banner._bestSellerRotationTimer = window.setTimeout(() => {
        if (!canRotate()) { stopRotation(); return; }
        const current = availablePeriods.indexOf(activePeriod);
        selectPeriod(availablePeriods[(current + 1) % availablePeriods.length], { animate: true });
        restartRotation();
      }, remainingMs);
    };

    const pauseRotation = () => {
      if (!banner._bestSellerRotationTimer) return;
      const elapsed = performance.now() - cycleStartAt;
      remainingMs = Math.max(180, remainingMs - elapsed);
      stopRotation();
      banner.classList.add("is-rotation-paused");
    };

    const resumeRotation = () => {
      if (!canRotate()) return;
      if (banner._bestSellerHovered || banner.contains(document.activeElement)) return;
      if (banner._bestSellerRotationTimer) return;
      scheduleStep(remainingMs);
    };

    const restartRotation = () => {
      stopRotation();
      remainingMs = ROTATION_MS;
      restartProgressVisual();
      if (!canRotate()) return;
      if (banner._bestSellerHovered || banner.contains(document.activeElement)) {
        banner.classList.add("is-rotation-paused");
        return;
      }
      scheduleStep(ROTATION_MS);
    };

    const resetParallaxAndTilt = () => {
      banner.classList.remove("is-pointer-active");
      banner.style.setProperty("--bs-copy-y", "0px");
      banner.style.setProperty("--bs-media-y", "0px");
      banner.style.setProperty("--bs-tilt-x", "0deg");
      banner.style.setProperty("--bs-tilt-y", "0deg");
      banner.style.setProperty("--bs-shift-x", "0px");
      banner.style.setProperty("--bs-shift-y", "0px");
      banner.style.setProperty("--bs-glow-x", "14%");
      banner.style.setProperty("--bs-glow-y", "18%");
    };

    const desktopMotionAllowed = () =>
      !banner.hidden && esVistaInicioSinFiltros() && !reducedMotionQuery.matches && finePointerQuery.matches && window.innerWidth > 900;

    if (!banner._bestSellerEffectsBound) {
      banner._bestSellerHovered = false;
      let scrollRafId = 0;
      let pointerRafId = 0;
      let pointerClientX = 0;
      let pointerClientY = 0;

      const updateScrollParallax = () => {
        scrollRafId = 0;
        if (!desktopMotionAllowed()) {
          banner.style.setProperty("--bs-copy-y", "0px");
          banner.style.setProperty("--bs-media-y", "0px");
          return;
        }
        const rect = banner.getBoundingClientRect();
        if (rect.bottom < 0 || rect.top > window.innerHeight) return;
        const progress = Math.max(0, Math.min(1, (100 - rect.top) / Math.max(rect.height, 1)));
        const copyY = (progress * 10).toFixed(2);
        const mediaY = (progress * -12).toFixed(2);
        banner.style.setProperty("--bs-copy-y", `${copyY}px`);
        banner.style.setProperty("--bs-media-y", `${mediaY}px`);
      };

      const requestScrollParallax = () => {
        if (!scrollRafId) scrollRafId = window.requestAnimationFrame(updateScrollParallax);
      };

      const applyPointerTilt = () => {
        pointerRafId = 0;
        if (!desktopMotionAllowed()) {
          resetParallaxAndTilt();
          return;
        }
        const rect = banner.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const nx = Math.max(-1, Math.min(1, ((pointerClientX - rect.left) / rect.width) * 2 - 1));
        const ny = Math.max(-1, Math.min(1, ((pointerClientY - rect.top) / rect.height) * 2 - 1));
        banner.classList.add("is-pointer-active");
        banner.style.setProperty("--bs-tilt-x", `${(-ny * 2).toFixed(2)}deg`);
        banner.style.setProperty("--bs-tilt-y", `${(nx * 2.2).toFixed(2)}deg`);
        banner.style.setProperty("--bs-shift-x", `${(-nx * 6).toFixed(2)}px`);
        banner.style.setProperty("--bs-shift-y", `${(-ny * 3).toFixed(2)}px`);
        banner.style.setProperty("--bs-glow-x", `${(14 + nx * 10).toFixed(1)}%`);
        banner.style.setProperty("--bs-glow-y", `${(18 + ny * 10).toFixed(1)}%`);
      };

      banner.addEventListener("pointermove", event => {
        if (event.pointerType && event.pointerType !== "mouse" && event.pointerType !== "pen") return;
        if (!desktopMotionAllowed()) return;
        pointerClientX = event.clientX;
        pointerClientY = event.clientY;
        if (!pointerRafId) pointerRafId = window.requestAnimationFrame(applyPointerTilt);
      }, { passive: true });

      banner.addEventListener("pointerleave", () => {
        banner.classList.remove("is-pointer-active");
        banner.style.setProperty("--bs-tilt-x", "0deg");
        banner.style.setProperty("--bs-tilt-y", "0deg");
        banner.style.setProperty("--bs-shift-x", "0px");
        banner.style.setProperty("--bs-shift-y", "0px");
        banner.style.setProperty("--bs-glow-x", "14%");
        banner.style.setProperty("--bs-glow-y", "18%");
      });

      banner.addEventListener("mouseenter", () => {
        banner._bestSellerHovered = true;
        banner._pauseRotation?.();
      });
      banner.addEventListener("mouseleave", () => {
        banner._bestSellerHovered = false;
        banner._resumeRotation?.();
      });
      banner.addEventListener("focusin", () => banner._pauseRotation?.());
      banner.addEventListener("focusout", event => {
        if (!banner.contains(event.relatedTarget)) banner._resumeRotation?.();
      });

      window.addEventListener("scroll", requestScrollParallax, { passive: true });
      window.addEventListener("resize", () => {
        if (!desktopMotionAllowed()) resetParallaxAndTilt();
        else requestScrollParallax();
      }, { passive: true });
      reducedMotionQuery.addEventListener?.("change", () => {
        if (reducedMotionQuery.matches) {
          resetParallaxAndTilt();
          banner._stopRotation?.();
          if (progressTrack) progressTrack.hidden = true;
        } else {
          banner._restartRotation?.();
        }
      });

      banner._bestSellerEffectsBound = true;
    }

    banner._pauseRotation = pauseRotation;
    banner._resumeRotation = resumeRotation;
    banner._stopRotation = stopRotation;
    banner._restartRotation = restartRotation;

    banner._syncVisibility = () => {
      const visible = esVistaInicioSinFiltros();
      banner.hidden = !visible;
      if (visible) {
        if (mediaLink?.classList.contains("is-video-ready")) {
          video?.play?.().catch(() => {});
        }
        restartRotation();
      } else {
        stopRotation();
        resetParallaxAndTilt();
        try { video?.pause(); } catch (_) {}
      }
    };

    const visible = esVistaInicioSinFiltros();
    banner.hidden = !visible;
    selectPeriod(activePeriod, { animate: false });
    if (visible) restartRotation();
    else if (progressTrack) progressTrack.hidden = true;
  }

  function sincronizarBannerConFiltros() {
    const banner = document.getElementById("best-seller-banner");
    if (!banner) return;
    if (typeof banner._syncVisibility === "function") {
      banner._syncVisibility();
      return;
    }
    const visible = esVistaInicioSinFiltros();
    if (!visible) {
      banner.hidden = true;
      return;
    }
    if (!banner._bestSellerLoaded) {
      cargarBannerMasVendido().catch(error => {
        console.warn("No se pudo cargar el ranking de ventas para el banner:", error.message);
      });
    }
  }

  document.getElementById("catalog-category")?.addEventListener("change", () => window.setTimeout(sincronizarBannerConFiltros, 0));
  document.getElementById("catalog-subcategory")?.addEventListener("change", () => window.setTimeout(sincronizarBannerConFiltros, 0));
  document.getElementById("catalog-search")?.addEventListener("input", () => window.setTimeout(sincronizarBannerConFiltros, 0));
  window.addEventListener("popstate", sincronizarBannerConFiltros);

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
