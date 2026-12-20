(() => {
  const SUPABASE_URL = "https://nsuxvytaogbnrlopzfgi.supabase.co";
  const SUPABASE_KEY = "sb_publishable_A61mORZLeNZ4hd4x4INGjQ_XS0U1Xap";
  const ADMIN_USER_ID = "c1fd6ad7-15be-42a6-b239-0564bb34cba5";
  const CATALOGO_PUBLICO_URL = "https://martextiles.com/";
  const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  const loginPanel = document.getElementById("login-panel");
  const gestionPanel = document.getElementById("gestion-panel");
  const productoPanel = document.getElementById("producto-panel");
  const loginForm = document.getElementById("login-form");
  const formulario = document.getElementById("producto-form");
  const selectorCategoria = document.getElementById("categoria");
  const selectorProducto = document.getElementById("producto-existente");
  const buscadorProducto = document.getElementById("buscar-producto");
  const botonLimpiarBusqueda = document.getElementById("limpiar-busqueda-producto");
  const contadorFiltrados = document.getElementById("contador-productos-filtrados");
  const productoSeleccionado = document.getElementById("producto-seleccionado");
  const selectorImagenes = document.getElementById("imagenes");
  const previsualizacion = document.getElementById("imagenes-preview");
  const resultado = document.getElementById("resultado");
  const checkVentaDocena = document.getElementById("venta-por-docena");
  const inputMultiplo = document.getElementById("multiplo-venta");
  const modalidadBox = document.getElementById("modalidad-venta-box");
  const ayudaModalidad = document.getElementById("ayuda-modalidad-venta");
  const tramoPrecio1 = document.getElementById("tramo-precio1");
  const tramoPrecio6 = document.getElementById("tramo-precio6");
  const inputPrecio1 = document.getElementById("precio1");
  const inputPrecio6 = document.getElementById("precio6");
  const inputPrecio12 = document.getElementById("precio12");
  const inputPrecio120 = document.getElementById("precio120");
  const previewPrecio12 = document.getElementById("preview-precio12");
  const previewPrecio120 = document.getElementById("preview-precio120");
  const cacheProductos = new Map();
  let productosOrdenados = [];
  let productoEditandoId = null;
  let urlsTemporales = [];
  let soportaColumnasDocena = true;
  const comparadorNatural = new Intl.Collator("es", { numeric: true, sensitivity: "base" });

  function normalizarTextoBusqueda(valor) {
    return String(valor || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLocaleLowerCase("es");
  }

  function compararProductosPorReferencia(a, b) {
    const refA = extraerReferencia(a?.referencia);
    const refB = extraerReferencia(b?.referencia);
    if (refA && !refB) return -1;
    if (!refA && refB) return 1;
    if (refA && refB) {
      const cmpRef = comparadorNatural.compare(refA, refB);
      if (cmpRef !== 0) return cmpRef;
    }
    const cmpNombre = comparadorNatural.compare(String(a?.nombre || ""), String(b?.nombre || ""));
    if (cmpNombre !== 0) return cmpNombre;
    return (Number(a?.id) || 0) - (Number(b?.id) || 0);
  }

  function etiquetaOpcionProducto(producto) {
    const estadoPublicacion = producto.publicado ? "Publicado" : "Borrador";
    const sufijoDocena = esVentaPorDocena(producto) ? " · Solo docena ×12" : "";
    return `${producto.referencia || `ID ${producto.id}`} — ${producto.nombre} (${estadoPublicacion}${sufijoDocena})`;
  }

  function filtrarProductosPorTermino(termino) {
    const limpio = normalizarTextoBusqueda(termino);
    if (!limpio) return productosOrdenados;
    const sinPrefijoRef = normalizarTextoBusqueda(extraerReferencia(limpio));
    return productosOrdenados.filter(producto => {
      const refRaw = normalizarTextoBusqueda(producto.referencia);
      const refLimpia = normalizarTextoBusqueda(extraerReferencia(producto.referencia));
      const nombre = normalizarTextoBusqueda(producto.nombre);
      return refRaw.includes(limpio)
        || refLimpia.includes(limpio)
        || (sinPrefijoRef && (refLimpia.includes(sinPrefijoRef) || refRaw.includes(sinPrefijoRef)))
        || nombre.includes(limpio);
    });
  }

  function renderizarOpcionesProductos(seleccionPreferida = selectorProducto.value) {
    const seleccionActual = seleccionPreferida ? String(seleccionPreferida) : "";
    const termino = buscadorProducto?.value || "";
    const hayFiltro = Boolean(termino.trim());
    const coincidencias = filtrarProductosPorTermino(termino);

    if (botonLimpiarBusqueda) botonLimpiarBusqueda.hidden = !hayFiltro;
    if (contadorFiltrados) {
      if (!productosOrdenados.length) {
        contadorFiltrados.textContent = "";
      } else if (!hayFiltro) {
        contadorFiltrados.textContent = `${productosOrdenados.length} referencias`;
      } else if (coincidencias.length) {
        contadorFiltrados.textContent = `${coincidencias.length} de ${productosOrdenados.length} referencias`;
      } else {
        contadorFiltrados.textContent = `Sin coincidencias para “${termino.trim()}”`;
      }
    }

    selectorProducto.replaceChildren();
    const productoActual = seleccionActual ? cacheProductos.get(seleccionActual) : null;
    const actualEnCoincidencias = Boolean(productoActual && coincidencias.some(item => String(item.id) === seleccionActual));

    if (!hayFiltro) {
      selectorProducto.add(new Option("Seleccionar referencia", ""));
      for (const producto of coincidencias) {
        selectorProducto.add(new Option(etiquetaOpcionProducto(producto), String(producto.id)));
      }
    } else {
      selectorProducto.add(new Option(
        coincidencias.length
          ? `Resultados (${coincidencias.length}) — selecciona una referencia`
          : "Sin coincidencias",
        ""
      ));
      if (productoActual && !actualEnCoincidencias) {
        const grupoActual = document.createElement("optgroup");
        grupoActual.label = "Selección actual";
        grupoActual.appendChild(new Option(etiquetaOpcionProducto(productoActual), String(productoActual.id)));
        selectorProducto.appendChild(grupoActual);
      }
      if (coincidencias.length) {
        const contenedor = (productoActual && !actualEnCoincidencias)
          ? Object.assign(document.createElement("optgroup"), { label: `Coincidencias (${coincidencias.length})` })
          : selectorProducto;
        for (const producto of coincidencias) {
          contenedor.appendChild(new Option(etiquetaOpcionProducto(producto), String(producto.id)));
        }
        if (contenedor !== selectorProducto) selectorProducto.appendChild(contenedor);
      }
    }

    if (seleccionActual && cacheProductos.has(seleccionActual)) {
      selectorProducto.value = seleccionActual;
    } else {
      selectorProducto.value = "";
    }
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

  function formatearCOP(valor) {
    return `$${Math.round(Number(valor) || 0).toLocaleString("es-CO")}`;
  }

  function actualizarPreviewsDocena() {
    const porDocena = Boolean(checkVentaDocena?.checked);
    if (!previewPrecio12 || !previewPrecio120) return;
    previewPrecio12.hidden = !porDocena;
    previewPrecio120.hidden = !porDocena;
    if (!porDocena) return;
    const p12 = Number(inputPrecio12?.value);
    const p120 = Number(inputPrecio120?.value);
    previewPrecio12.textContent = p12 > 0
      ? `Precio por unidad en paquete de 12 · Total docena (12 u): ${formatearCOP(p12 * 12)}`
      : "Ingresa el precio por unidad dentro del paquete de 12 (1 docena).";
    previewPrecio120.textContent = p120 > 0
      ? `Precio por unidad desde 10 docenas (120 u) · Total por docena (12 u): ${formatearCOP(p120 * 12)}`
      : "Ingresa el precio por unidad al llevar 10 docenas o más (120 u).";
  }

  function actualizarModalidadVenta() {
    const porDocena = Boolean(checkVentaDocena?.checked);
    if (inputMultiplo) inputMultiplo.value = porDocena ? "12" : "1";
    modalidadBox?.classList.toggle("is-dozen", porDocena);
    if (ayudaModalidad) {
      ayudaModalidad.textContent = porDocena
        ? "Venta exclusiva por docena (múltiplos de 12). Los tramos de 1 y 6 unidades no aplican. Ingresa el precio por unidad dentro del paquete de 12; debajo verás el total de la docena."
        : "Modalidad estándar: tramos de 1, 6, 12 y 120 unidades. Los precios se registran por unidad.";
    }
    for (const [contenedor, input, obligatorioNormal] of [
      [tramoPrecio1, inputPrecio1, false],
      [tramoPrecio6, inputPrecio6, true]
    ]) {
      if (!contenedor || !input) continue;
      contenedor.classList.toggle("is-disabled", porDocena);
      const badge = contenedor.querySelector(".tier-badge");
      if (badge) badge.hidden = !porDocena;
      input.disabled = porDocena;
      input.required = porDocena ? false : obligatorioNormal;
    }
    const label12 = document.getElementById("label-precio12");
    const label120 = document.getElementById("label-precio120");
    if (label12?.firstChild?.nodeType === Node.TEXT_NODE) {
      label12.firstChild.textContent = porDocena ? "Precio por unidad — Desde 12 unidades (1 docena)" : "Desde 12 unidades";
    }
    if (label120?.firstChild?.nodeType === Node.TEXT_NODE) {
      label120.firstChild.textContent = porDocena ? "Precio por unidad — Desde 120 unidades (10 docenas)" : "Desde 120 unidades";
    }
    actualizarPreviewsDocena();
  }

  function mostrarEstado(mensaje, tipo = "info") {
    resultado.textContent = mensaje;
    resultado.dataset.tipo = tipo;
  }

  async function cargarCategorias(seleccion="") {
    const actual=seleccion||selectorCategoria.value;
    const {data,error}=await supabaseClient.from("catalogo_categorias").select("nombre").eq("activa",true).order("orden").order("nombre");
    if(error){console.warn("No se pudieron cargar las categorías administrables:",error.message);if(!Array.from(selectorCategoria.options).some(option=>option.value==="__create_category__"))selectorCategoria.add(new Option("＋ Crear categoría nueva…","__create_category__"));selectorCategoria.dataset.previous=selectorCategoria.value;return;}
    const placeholder=Array.from(selectorCategoria.options).find(option=>option.value==="")||new Option("Seleccionar","");
    selectorCategoria.replaceChildren(placeholder);
    for(const category of data||[])selectorCategoria.add(new Option(category.nombre,category.nombre));
    selectorCategoria.add(new Option("＋ Crear categoría nueva…","__create_category__"));
    if(actual&&Array.from(selectorCategoria.options).some(option=>option.value===actual))selectorCategoria.value=actual;
    selectorCategoria.dataset.previous=selectorCategoria.value;
  }

  async function crearCategoriaDesdeSelector(){
    if(selectorCategoria.value!=="__create_category__"){selectorCategoria.dataset.previous=selectorCategoria.value;return;}
    const anterior=selectorCategoria.dataset.previous||"",nombre=window.prompt("Nombre de la nueva categoría:");
    if(!nombre?.trim()){selectorCategoria.value=anterior;return;}
    const {data,error}=await supabaseClient.rpc("catalogo_crear_categoria",{p_nombre:nombre.trim()});
    if(error){selectorCategoria.value=anterior;mostrarEstado(`No se pudo crear la categoría: ${error.message}. Verifica que ejecutaste la migración de categorías en Supabase.`,"error");return;}
    await cargarCategorias(data?.nombre||nombre.trim());
    mostrarEstado(`Categoría “${data?.nombre||nombre.trim()}” lista para asignar al producto.`);
  }

  function imagenesDe(producto) {
    const urls = Array.isArray(producto.imagenes_url) ? producto.imagenes_url.filter(Boolean) : [];
    return urls.length ? urls : (producto.imagen_url ? [producto.imagen_url] : []);
  }

  function mostrarProductoSeleccionado() {
    const producto = cacheProductos.get(String(selectorProducto.value));
    productoSeleccionado.replaceChildren();
    productoSeleccionado.hidden = !producto;
    if (!producto) return;

    const imagenes = imagenesDe(producto);
    if (imagenes.length) {
      const imagen = document.createElement("img");
      imagen.src = imagenes[0];
      imagen.alt = `Imagen principal de ${producto.nombre || producto.referencia}`;
      productoSeleccionado.appendChild(imagen);
    } else {
      const sinImagen = document.createElement("div");
      sinImagen.className = "selection-placeholder";
      sinImagen.textContent = "Sin imagen";
      productoSeleccionado.appendChild(sinImagen);
    }
    const info = document.createElement("div");
    info.className = "selection-info";
    const nombre = document.createElement("strong");
    nombre.textContent = producto.nombre || "Producto sin nombre";
    const referencia = document.createElement("span");
    referencia.textContent = `Referencia: ${producto.referencia || `ID ${producto.id}`}`;
    const estado = document.createElement("span");
    estado.className = `product-status${producto.publicado ? "" : " draft"}`;
    estado.textContent = producto.publicado ? "Publicado" : "Oculto del catálogo";
    const badges = [estado];
    if (esVentaPorDocena(producto)) {
      const docenaBadge = document.createElement("span");
      docenaBadge.className = "product-status dozen";
      docenaBadge.textContent = `Solo por docena (×${multiploDeProducto(producto)})`;
      badges.push(docenaBadge);
    }
    const botonPublicacion = document.createElement("button");
    botonPublicacion.type = "button";
    botonPublicacion.className = "secondary";
    botonPublicacion.textContent = producto.publicado ? "Ocultar del catálogo" : "Publicar en el catálogo";
    botonPublicacion.addEventListener("click", alternarPublicacion);
    info.append(nombre, referencia, ...badges, botonPublicacion);
    productoSeleccionado.appendChild(info);
  }

  async function alternarPublicacion() {
    const id = selectorProducto.value;
    const producto = cacheProductos.get(String(id));
    if (!producto) {
      mostrarEstado("Selecciona una referencia para cambiar su publicación.", "error");
      return;
    }
    const { data, error: errorSesion } = await supabaseClient.auth.getUser();
    if (errorSesion || !data.user || data.user.id !== ADMIN_USER_ID) {
      mostrarEstado("Inicia sesión con la cuenta administradora autorizada.", "error");
      return;
    }

    const publicado = !producto.publicado;
    mostrarEstado(publicado ? "Publicando producto..." : "Ocultando producto...");
    const { error } = await supabaseClient
      .from("productos")
      .update({ publicado })
      .eq("id", producto.id);
    if (error) {
      mostrarEstado(`No se pudo cambiar la publicación: ${error.message || "error desconocido"}`, "error");
      return;
    }

    await cargarProductos(producto.id);
    mostrarProductoSeleccionado();
    mostrarEstado(publicado
      ? `Producto ${producto.referencia} publicado en el catálogo.`
      : `Producto ${producto.referencia} ocultado del catálogo.`);
  }

  function limpiarPrevisualizacion() {
    previsualizacion.replaceChildren();
    for (const url of urlsTemporales) URL.revokeObjectURL(url);
    urlsTemporales = [];
  }

  function mostrarImagenes(urls, archivos = []) {
    limpiarPrevisualizacion();
    for (const url of urls) {
      const imagen = document.createElement("img");
      imagen.src = url;
      imagen.alt = "Imagen guardada del producto";
      previsualizacion.appendChild(imagen);
    }
    for (const archivo of archivos) {
      const url = URL.createObjectURL(archivo);
      urlsTemporales.push(url);
      const imagen = document.createElement("img");
      imagen.src = url;
      imagen.alt = archivo.name;
      imagen.title = archivo.name;
      previsualizacion.appendChild(imagen);
    }
  }

  function nivelesPreciosDelFormulario() {
    const porDocena = Boolean(checkVentaDocena?.checked);
    const niveles = [
      { cantidad_minima: 12, precio_unitario: Number(inputPrecio12.value) },
      { cantidad_minima: 120, precio_unitario: Number(inputPrecio120.value) }
    ];
    if (!porDocena) {
      niveles.unshift({ cantidad_minima: 6, precio_unitario: Number(inputPrecio6.value) });
      const precioIndividual = Number(inputPrecio1.value);
      if (precioIndividual > 0) niveles.unshift({ cantidad_minima: 1, precio_unitario: precioIndividual });
    }
    return niveles;
  }

  async function validarSesion() {
    const { data, error } = await supabaseClient.auth.getUser();
    const autorizado = !error && data.user && data.user.id === ADMIN_USER_ID;
    loginPanel.hidden = Boolean(autorizado);
    gestionPanel.hidden = !autorizado;
    productoPanel.hidden = !autorizado;
    if (autorizado) { await cargarCategorias(); await cargarProductos(); }
    return Boolean(autorizado);
  }

  async function cargarProductos(seleccionarId = "") {
    mostrarEstado("Cargando productos...");
    let consulta = await supabaseClient
      .from("productos")
      .select("id, referencia, nombre, descripcion, categoria, subcategoria, imagen_url, imagenes_url, publicado, eliminado, venta_por_docena, multiplo_venta")
      .eq("eliminado", false)
      .order("id", { ascending: true });
    if (consulta.error && esErrorColumnaDocena(consulta.error)) {
      soportaColumnasDocena = false;
      consulta = await supabaseClient
        .from("productos")
        .select("id, referencia, nombre, descripcion, categoria, subcategoria, imagen_url, imagenes_url, publicado, eliminado")
        .eq("eliminado", false)
        .order("id", { ascending: true });
    } else if (!consulta.error) {
      soportaColumnasDocena = true;
    }
    if (consulta.error) throw consulta.error;
    const productos = [...(consulta.data || [])].sort(compararProductosPorReferencia);

    cacheProductos.clear();
    productosOrdenados = productos;
    for (const producto of productosOrdenados) {
      cacheProductos.set(String(producto.id), producto);
    }
    renderizarOpcionesProductos(seleccionarId || selectorProducto.value);
    mostrarProductoSeleccionado();
    mostrarEstado(`${cacheProductos.size} producto(s) cargado(s).`);
  }

  function normalizarReferencia(valor) {
    return String(valor || "").replace(/^ref(?:erencia)?\s*[:#]?\s*/i, "").trim().toLocaleLowerCase("es");
  }

  function extraerReferencia(nombre) {
    return String(nombre || "").replace(/^ref(?:erencia)?\s*[:#]?\s*/i, "").trim();
  }

  function precioUnitario(precio) {
    const textoUnidad = precio.Unidad || precio.unidad || "";
    const digitos = String(textoUnidad).replace(/[^\d]/g, "");
    if (digitos) return Number(digitos);
    const cantidad = Number(precio.cantidad);
    const total = Number(precio.valor);
    return cantidad > 0 && total > 0 ? Math.round(total / cantidad) : 0;
  }

  async function importarReferenciasAntiguas() {
    const boton = document.getElementById("importar-referencias-antiguas");
    if (!(await validarSesion())) {
      mostrarEstado("Inicia sesión como administrador para importar referencias.", "error");
      return;
    }
    boton.disabled = true;
    mostrarEstado("Leyendo el catálogo anterior...");
    try {
      const [respuestaProductos, respuestaCatalogo] = await Promise.all([
        fetch("productos.json", { cache: "no-store" }),
        fetch("index.html", { cache: "no-store" })
      ]);
      if (!respuestaProductos.ok || !respuestaCatalogo.ok) throw new Error("No se pudo leer el catálogo publicado.");
      const productosAntiguos = await respuestaProductos.json();
      const documentoCatalogo = new DOMParser().parseFromString(await respuestaCatalogo.text(), "text/html");
      const categoriasPorReferencia = new Map();
      for (const tarjeta of documentoCatalogo.querySelectorAll(".products .product")) {
        const referencia = normalizarReferencia(tarjeta.querySelector("h3")?.textContent);
        if (referencia) categoriasPorReferencia.set(referencia, {
          categoria: tarjeta.dataset.cat || "pijamas",
          subcategoria: tarjeta.dataset.subcat || null
        });
      }

      const { data: existentes, error: errorExistentes } = await supabaseClient
        .from("productos")
        .select("id, referencia");
      if (errorExistentes) throw errorExistentes;
      const referenciasExistentes = new Set((existentes || []).map(item => normalizarReferencia(item.referencia)));
      let importados = 0;
      let omitidos = 0;
      let preciosImportados = 0;

      for (const antiguo of productosAntiguos) {
        const referencia = extraerReferencia(antiguo.nombre);
        const clave = normalizarReferencia(referencia);
        if (!clave || referenciasExistentes.has(clave)) {
          omitidos++;
          continue;
        }
        const imagenes = (Array.isArray(antiguo.imagenes) ? antiguo.imagenes : [])
          .filter(Boolean)
          .map(ruta => new URL(ruta, CATALOGO_PUBLICO_URL).href);
        const categoria = categoriasPorReferencia.get(clave) || { categoria: "pijamas", subcategoria: null };
        const payload = {
          referencia,
          nombre: String(antiguo.nombre || `Ref ${referencia}`),
          descripcion: antiguo.descripcion || "",
          categoria: categoria.categoria,
          subcategoria: categoria.subcategoria,
          imagen_url: imagenes[0] || null,
          imagenes_url: imagenes,
          publicado: true
        };
        const { data: producto, error } = await supabaseClient
          .from("productos")
          .insert(payload)
          .select("id, referencia")
          .single();
        if (error) throw new Error(`No se pudo importar ${referencia}: ${error.message || "error desconocido"}`);

        const niveles = (antiguo.precios || [])
          .map(precio => ({
            producto_id: producto.id,
            cantidad_minima: Number(precio.cantidad),
            precio_unitario: precioUnitario(precio)
          }))
          .filter(precio => precio.cantidad_minima > 0 && precio.precio_unitario > 0);
        if (niveles.length) {
          const { error: errorPrecios } = await supabaseClient.from("precios").insert(niveles);
          if (errorPrecios) {
            await supabaseClient.from("productos").delete().eq("id", producto.id);
            throw new Error(`No se pudieron importar los precios de ${referencia}: ${errorPrecios.message || "error desconocido"}`);
          }
          preciosImportados += niveles.length;
        }
        referenciasExistentes.add(clave);
        importados++;
        mostrarEstado(`Importando catálogo anterior: ${importados} referencia(s)...`);
      }

      await cargarProductos();
      mostrarEstado(`Listo: ${importados} referencia(s) incorporada(s), ${omitidos} omitida(s) porque ya existían y ${preciosImportados} precios registrados.`);
    } catch (error) {
      console.error("Error al importar referencias antiguas:", error);
      mostrarEstado(`No se completó la importación: ${error.message || "error desconocido"}. Puedes volver a intentarlo; se omiten las referencias ya incorporadas.`, "error");
      await cargarProductos().catch(() => {});
    } finally {
      boton.disabled = false;
    }
  }

  async function cargarPrecios(productoId) {
    const { data, error } = await supabaseClient
      .from("precios")
      .select("id, cantidad_minima, precio_unitario")
      .eq("producto_id", productoId)
      .order("cantidad_minima", { ascending: true });
    if (error) throw error;
    return data || [];
  }

  function establecerValor(id, valor) {
    document.getElementById(id).value = valor ?? "";
  }

  async function iniciarEdicion() {
    const id = selectorProducto.value;
    const producto = cacheProductos.get(id);
    if (!producto) {
      mostrarEstado("Selecciona un producto para editar.", "error");
      return;
    }

    mostrarEstado("Cargando datos del producto...");
    try {
      const precios = await cargarPrecios(producto.id);
      productoEditandoId = producto.id;
      establecerValor("referencia", producto.referencia);
      establecerValor("nombre", producto.nombre);
      establecerValor("categoria", producto.categoria);
      establecerValor("subcategoria", producto.subcategoria);
      establecerValor("descripcion", producto.descripcion);
      const porDocena = esVentaPorDocena(producto);
      if (checkVentaDocena) checkVentaDocena.checked = porDocena;
      if (inputMultiplo) inputMultiplo.value = String(multiploDeProducto(producto));
      establecerValor("precio1", porDocena ? "" : precios.find(item => Number(item.cantidad_minima) === 1)?.precio_unitario);
      establecerValor("precio6", porDocena ? "" : precios.find(item => Number(item.cantidad_minima) === 6)?.precio_unitario);
      establecerValor("precio12", precios.find(item => Number(item.cantidad_minima) === 12)?.precio_unitario);
      establecerValor("precio120", precios.find(item => Number(item.cantidad_minima) === 120)?.precio_unitario);
      actualizarModalidadVenta();
      selectorImagenes.required = false;
      document.getElementById("form-title").textContent = `Editar ${producto.referencia || `producto ${producto.id}`}`;
      document.getElementById("guardar-producto").textContent = "Guardar cambios";
      document.getElementById("cancelar-edicion").hidden = false;
      mostrarImagenes(imagenesDe(producto));
      mostrarEstado("Editando producto. Si no seleccionas imágenes nuevas, se conservan las actuales.");
      productoPanel.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (error) {
      mostrarEstado(`No se pudo cargar el producto: ${error.message || "error desconocido"}`, "error");
    }
  }

  function cancelarEdicion() {
    productoEditandoId = null;
    formulario.reset();
    if (checkVentaDocena) checkVentaDocena.checked = false;
    if (inputMultiplo) inputMultiplo.value = "1";
    actualizarModalidadVenta();
    selectorImagenes.required = true;
    document.getElementById("form-title").textContent = "Nuevo producto";
    document.getElementById("guardar-producto").textContent = "Guardar producto";
    document.getElementById("cancelar-edicion").hidden = true;
    limpiarPrevisualizacion();
  }

  function rutaDesdeUrl(url) {
    const marca = "/storage/v1/object/public/productos/";
    try {
      const ruta = new URL(String(url)).pathname;
      const indice = ruta.indexOf(marca);
      if (indice < 0) return null;
      return ruta.slice(indice + marca.length).split("/").filter(Boolean).map(segmento => decodeURIComponent(segmento)).join("/");
    } catch {
      return null;
    }
  }

  async function retirarImagenes(urls) {
    const rutas = [...new Set(urls.filter(Boolean).map(rutaDesdeUrl).filter(Boolean))];
    if (!rutas.length) return null;
    const { error } = await supabaseClient.storage.from("productos").remove(rutas);
    return error || null;
  }

  async function subirImagenes(archivos) {
    const urls = [];
    const rutas = [];
    const momento = Date.now();
    for (const [indice, archivo] of archivos.entries()) {
      const nombreSeguro = archivo.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const ruta = `productos/${momento}-${indice + 1}-${nombreSeguro}`;
      const { error } = await supabaseClient.storage.from("productos").upload(ruta, archivo);
      if (error) {
        if (rutas.length) await supabaseClient.storage.from("productos").remove(rutas);
        throw error;
      }
      rutas.push(ruta);
      urls.push(supabaseClient.storage.from("productos").getPublicUrl(ruta).data.publicUrl);
    }
    return urls;
  }

  async function guardarPrecios(productoId, niveles, ventaPorDocena = false) {
    const existentes = await cargarPrecios(productoId);
    const cantidadesVigentes = new Set(niveles.map(item => Number(item.cantidad_minima)));
    const obsoletos = existentes.filter(item => {
      const cantidad = Number(item.cantidad_minima);
      if (ventaPorDocena && cantidad < 12) return true;
      if (!ventaPorDocena && cantidad === 1 && !cantidadesVigentes.has(1)) return true;
      return false;
    });
    for (const obsoleto of obsoletos) {
      const { error } = await supabaseClient.from("precios").delete().eq("id", obsoleto.id);
      if (error) throw error;
    }
    for (const nivel of niveles) {
      const existente = existentes.find(item => Number(item.cantidad_minima) === nivel.cantidad_minima);
      const consulta = existente
        ? supabaseClient.from("precios").update({ precio_unitario: nivel.precio_unitario }).eq("id", existente.id)
        : supabaseClient.from("precios").insert({ ...nivel, producto_id: productoId });
      const { error } = await consulta;
      if (error) throw error;
    }
  }

  async function mostrarGuardado(producto, imagenesUrl, reemplazoFallido = false) {
    const imagenes = document.createElement("div");
    imagenes.style.display = "flex";
    imagenes.style.flexWrap = "wrap";
    imagenes.style.gap = ".75rem";
    for (const [indice, url] of imagenesUrl.entries()) {
      const imagen = document.createElement("img");
      imagen.src = url;
      imagen.alt = `Imagen ${indice + 1} de ${producto.referencia}`;
      imagen.style.width = "140px";
      imagen.style.maxHeight = "180px";
      imagen.style.objectFit = "contain";
      imagenes.appendChild(imagen);
    }
    const mensaje = document.createElement("p");
    mensaje.textContent = reemplazoFallido
      ? `Producto ${producto.referencia} actualizado, pero algunas imágenes anteriores no se pudieron retirar del almacenamiento.`
      : `✅ Producto ${producto.referencia} guardado correctamente.`;
    resultado.replaceChildren(mensaje, imagenes);
  }

  async function guardarProducto(event) {
    event.preventDefault();
    if (!(await validarSesion())) {
      mostrarEstado("Inicia sesión como administrador para guardar cambios.", "error");
      return;
    }

    const archivos = Array.from(selectorImagenes.files);
    if (!productoEditandoId && !archivos.length) {
      mostrarEstado("Selecciona al menos una imagen.", "error");
      return;
    }

    const ventaPorDocena = Boolean(checkVentaDocena?.checked);
    const multiploVenta = ventaPorDocena ? 12 : 1;
    if (ventaPorDocena && !soportaColumnasDocena) {
      mostrarEstado("Primero ejecuta la migración supabase-migration-venta-docena.sql en Supabase para habilitar la venta exclusiva por docena.", "error");
      return;
    }

    const payload = {
      referencia: document.getElementById("referencia").value.trim(),
      nombre: document.getElementById("nombre").value.trim(),
      categoria: document.getElementById("categoria").value,
      subcategoria: document.getElementById("subcategoria").value || null,
      descripcion: document.getElementById("descripcion").value.trim()
    };
    if (soportaColumnasDocena) {
      payload.venta_por_docena = ventaPorDocena;
      payload.multiplo_venta = multiploVenta;
    }
    const niveles = nivelesPreciosDelFormulario();
    if (ventaPorDocena && niveles.some(n => !(n.precio_unitario > 0))) {
      mostrarEstado("Ingresa precios válidos por unidad para 12 unidades (1 docena) y 120 unidades (10 docenas).", "error");
      return;
    }
    const anterior = productoEditandoId ? cacheProductos.get(String(productoEditandoId)) : null;
    let imagenesNuevas = [];
    let productoCreado = false;
    let productoActualizado = false;
    mostrarEstado(productoEditandoId ? "Guardando cambios..." : "Guardando producto...");

    try {
      if (archivos.length) imagenesNuevas = await subirImagenes(archivos);
      if (productoEditandoId) {
        if (imagenesNuevas.length) {
          payload.imagen_url = imagenesNuevas[0];
          payload.imagenes_url = imagenesNuevas;
        }
        const { data: producto, error } = await supabaseClient
          .from("productos")
          .update(payload)
          .eq("id", productoEditandoId)
          .select("id, referencia")
          .single();
        if (error) throw error;
        productoActualizado = true;
        await guardarPrecios(producto.id, niveles, ventaPorDocena);
        let errorRetiro = null;
        if (imagenesNuevas.length) errorRetiro = await retirarImagenes(imagenesDe(anterior));
        const idGuardado = producto.id;
        cancelarEdicion();
        await cargarProductos(idGuardado);
        await mostrarGuardado(producto, imagenesNuevas.length ? imagenesNuevas : imagenesDe(anterior), Boolean(errorRetiro));
      } else {
        payload.imagen_url = imagenesNuevas[0];
        payload.imagenes_url = imagenesNuevas;
        payload.publicado = false;
        const { data: producto, error } = await supabaseClient
          .from("productos")
          .insert(payload)
          .select("id, referencia")
          .single();
        if (error) throw error;
        productoCreado = true;
        await guardarPrecios(producto.id, niveles, ventaPorDocena);
        cancelarEdicion();
        await cargarProductos(producto.id);
        await mostrarGuardado(producto, imagenesNuevas);
      }
    } catch (error) {
      if (imagenesNuevas.length && !productoCreado && !productoActualizado) await retirarImagenes(imagenesNuevas);
      console.error("Error al guardar el producto:", error);
      mostrarEstado(`No se pudieron guardar todos los cambios: ${error.message || "error desconocido"}. Revisa el producto antes de volver a guardar.`, "error");
    }
  }

  async function eliminarSeleccionado() {
    const id = selectorProducto.value;
    const producto = cacheProductos.get(id);
    if (!producto) {
      mostrarEstado("Selecciona un producto para eliminar.", "error");
      return;
    }
    const confirmar = window.confirm(`¿Retirar ${producto.referencia || `el producto ${producto.id}`} — ${producto.nombre} del catálogo? Se guardará una marca interna para que la referencia antigua no vuelva a aparecer. Esta acción no se puede deshacer desde el administrador.`);
    if (!confirmar) return;

    mostrarEstado("Eliminando producto...");
    const { error } = await supabaseClient
      .from("productos")
      .update({ eliminado: true, publicado: false, nombre: "", descripcion: "", imagen_url: null, imagenes_url: [] })
      .eq("id", producto.id);
    if (error) {
      mostrarEstado(`No se pudo eliminar el producto: ${error.message || "error desconocido"}`, "error");
      return;
    }

    cancelarEdicion();
    await cargarProductos();
    selectorProducto.value = "";
    mostrarProductoSeleccionado();
    mostrarEstado(`Referencia ${producto.referencia} retirada del catálogo y de la lista de administración.`);
  }

  selectorImagenes.addEventListener("change", () => {
    const archivos = Array.from(selectorImagenes.files);
    if (productoEditandoId) {
      mostrarImagenes([], archivos);
      mostrarEstado(archivos.length
        ? `${archivos.length} imagen(es) seleccionada(s); al guardar se reemplazará la galería actual.`
        : "Sin imágenes nuevas; se conservará la galería actual.");
    } else {
      mostrarImagenes([], archivos);
      if (archivos.length) mostrarEstado(`${archivos.length} imagen(es) seleccionada(s).`);
    }
  });

  document.getElementById("editar-producto").addEventListener("click", iniciarEdicion);
  document.getElementById("eliminar-producto").addEventListener("click", eliminarSeleccionado);
  document.getElementById("importar-referencias-antiguas").addEventListener("click", importarReferenciasAntiguas);
  buscadorProducto?.addEventListener("input", () => {
    renderizarOpcionesProductos(selectorProducto.value);
  });
  buscadorProducto?.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      if (!buscadorProducto.value) return;
      event.preventDefault();
      buscadorProducto.value = "";
      renderizarOpcionesProductos(selectorProducto.value);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "Enter") {
      const coincidencias = filtrarProductosPorTermino(buscadorProducto.value);
      if (!coincidencias.length) return;
      event.preventDefault();
      const buscado = normalizarTextoBusqueda(extraerReferencia(buscadorProducto.value));
      const exacta = coincidencias.find(p => normalizarTextoBusqueda(extraerReferencia(p.referencia)) === buscado);
      const elegido = exacta || coincidencias[0];
      if (elegido) {
        const nuevoId = String(elegido.id);
        if (productoEditandoId && nuevoId !== String(productoEditandoId)) cancelarEdicion();
        selectorProducto.value = nuevoId;
        mostrarProductoSeleccionado();
      }
      selectorProducto.focus();
    }
  });
  botonLimpiarBusqueda?.addEventListener("click", () => {
    if (!buscadorProducto) return;
    buscadorProducto.value = "";
    renderizarOpcionesProductos(selectorProducto.value);
    buscadorProducto.focus();
  });
  selectorProducto.addEventListener("change", () => {
    if (productoEditandoId && selectorProducto.value !== String(productoEditandoId)) cancelarEdicion();
    mostrarProductoSeleccionado();
  });
  selectorCategoria.addEventListener("change", crearCategoriaDesdeSelector);
  checkVentaDocena?.addEventListener("change", actualizarModalidadVenta);
  inputPrecio12?.addEventListener("input", actualizarPreviewsDocena);
  inputPrecio120?.addEventListener("input", actualizarPreviewsDocena);
  document.getElementById("cancelar-edicion").addEventListener("click", cancelarEdicion);
  formulario.addEventListener("submit", guardarProducto);
  actualizarModalidadVenta();

  document.querySelectorAll("[data-password-toggle]").forEach(button => button.addEventListener("click", () => {
    const input = document.getElementById(button.dataset.passwordToggle);
    const visible = input.type === "password";
    input.type = visible ? "text" : "password";
    button.textContent = visible ? "Ocultar" : "Mostrar";
    button.setAttribute("aria-pressed", String(visible));
    input.focus();
  }));

  loginForm.addEventListener("submit", async event => {
    event.preventDefault();
    mostrarEstado("Verificando acceso...");
    const { error } = await supabaseClient.auth.signInWithPassword({
      email: document.getElementById("login-email").value.trim(),
      password: document.getElementById("login-password").value
    });
    if (error) {
      mostrarEstado(`No se pudo iniciar sesión: ${error.message}`, "error");
      return;
    }
    document.getElementById("login-password").value = "";
    if (!(await validarSesion())) {
      await supabaseClient.auth.signOut();
      mostrarEstado("Esta cuenta no está autorizada para administrar productos.", "error");
    }
  });

  document.getElementById("cerrar-sesion").addEventListener("click", async () => {
    await supabaseClient.auth.signOut();
    loginPanel.hidden = false;
    gestionPanel.hidden = true;
    productoPanel.hidden = true;
    mostrarEstado("Sesión cerrada.");
  });

  supabaseClient.auth.onAuthStateChange((_event, session) => {
    if (!session) {
      loginPanel.hidden = false;
      gestionPanel.hidden = true;
      productoPanel.hidden = true;
      return;
    }
    window.setTimeout(() => validarSesion().catch(error => mostrarEstado(`No se pudieron cargar los productos: ${error.message}`, "error")), 0);
  });

  validarSesion().catch(error => mostrarEstado(`No se pudieron cargar los productos: ${error.message}`, "error"));
})();


