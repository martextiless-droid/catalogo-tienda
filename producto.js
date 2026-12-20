
// Obtener el parámetro ?id= de la URL
const params = new URLSearchParams(window.location.search);
const productId = parseInt(params.get("id"));

if (params.get("origen") !== "supabase") {
// Cargar los datos del JSON
fetch("productos.json")
  .then(response => response.json())
  .then(productos => {
    const producto = productos.find(p => p.id === productId);

    if (producto) {

      // ====== Dentro de if (producto) { ... } ======

// Utilidad: convierte "$11.500 c/u" => 11500 (número)
function parseCOP(str) {
  if (!str) return 0;
  const n = String(str).replace(/[^\d.,]/g, '').replace(/\./g, '').replace(',', '.');
  const val = parseFloat(n);
  return isNaN(val) ? 0 : Math.round(val);
}

// Elegimos un precio representativo para enviar a Meta:
// prioriza el menor "unidad"; si no hay, toma el primer "valor"
function pickPixelValue(p) {
  if (p && Array.isArray(p.precios) && p.precios.length) {
    const unidades = p.precios
      .map(x => x.unidad)
      .filter(Boolean)
      .map(parseCOP)
      .filter(v => v > 0);
    if (unidades.length) {
      return Math.min(...unidades);
    }
    const firstValor = parseCOP(p.precios[0].valor);
    if (firstValor > 0) return firstValor;
  }
  return 0;
}

const pixelValue = pickPixelValue(producto);

// 3.1 ViewContent en la página de detalle
if (typeof fbq === 'function') {
  fbq('track', 'ViewContent', {
    content_type: 'product',
    content_ids: [String(producto.id)],
    content_name: producto.nombre || `Ref ${producto.id}`,
    value: pixelValue,
    currency: 'COP'
  });
}

// 3.2 Al click del botón de WhatsApp: Contact (o InitiateCheckout)
const waBtn = document.getElementById('whatsapp-link');
if (waBtn && typeof fbq === 'function') {
  waBtn.addEventListener('click', () => {
    fbq('track', 'Contact', {
      content_type: 'product',
      content_ids: [String(producto.id)],
      content_name: producto.nombre || `Ref ${producto.id}`,
      value: pixelValue,
      currency: 'COP'
    });
  });
}


      // Imagen principal
      const mainImg = document.getElementById("product-img");
      mainImg.src = producto.imagenes[0]; // la primera imagen del array

// =====================
// Zoom de imagen principal
// =====================
  const modal = document.getElementById("myModal");
  const modalImg = document.getElementById("imgZoom");
  const span = document.getElementsByClassName("close")[0];

  mainImg.onclick = () => {
    modal.style.display = "block";
    modalImg.src = mainImg.src;
  };

  span.onclick = () => {
    modal.style.display = "none";
  };

  modal.onclick = (e) => {
    if (e.target === modal) modal.style.display = "none";
  };

  // Galería de miniaturas
  const gallery = document.getElementById("gallery");
  gallery.innerHTML = ""; // limpio la galería

  producto.imagenes.forEach(img => {
    const thumb = document.createElement("img");
    thumb.src = img;
    thumb.classList.add("thumb");
    thumb.onclick = () => {
      mainImg.src = img; // cambia la imagen principal al hacer clic
      modalImg.src = img;
    };
    gallery.appendChild(thumb);
  });



      // Resto de datos
      document.getElementById("product-name").textContent = producto.nombre;

      // Preparar botón para agregar esta referencia al carrito
      const porDocena = Boolean(producto.venta_por_docena) || Number(producto.multiplo_venta) === 12;
      const multiplo = porDocena ? 12 : Math.max(1, Math.round(Number(producto.multiplo_venta) || 1));
      const avisoDocena = document.getElementById("product-sale-mode");
      if (avisoDocena) {
        avisoDocena.hidden = !porDocena;
        if (porDocena) {
          avisoDocena.innerHTML = `<strong>Venta exclusiva por docena (paquetes de ${multiplo} unidades)</strong><span>El precio corresponde a cada unidad dentro del paquete de ${multiplo}. Las cantidades se agregan en múltiplos de ${multiplo}.</span>`;
        }
      }
      const tiersNormalizados = (producto.precios || []).map(precio => {
        const quantity = Number(precio.cantidad) || 0;
        const total = parseCOP(precio.valor);
        const unit = parseCOP(precio.Unidad || precio.unidad);
        return { cantidad_minima: quantity, precio_unitario: unit || (quantity ? Math.round(total / quantity) : 0) };
      }).filter(precio => precio.cantidad_minima > 0 && precio.precio_unitario > 0 && (!porDocena || precio.cantidad_minima >= multiplo));

      const qtyInput = document.getElementById("product-qty");
      if (qtyInput && porDocena) {
        qtyInput.min = String(multiplo);
        qtyInput.step = String(multiplo);
        qtyInput.value = String(multiplo);
        qtyInput.addEventListener("change", () => {
          const v = Math.max(1, Math.round(Number(qtyInput.value) || multiplo));
          qtyInput.value = String(Math.max(multiplo, Math.ceil(v / multiplo) * multiplo));
        });
      }

      const addCartBtn = document.getElementById("add-product-to-cart");
      if (addCartBtn) {
        addCartBtn.dataset.id = String(producto.id);
        addCartBtn.dataset.name = producto.nombre || `Ref ${producto.id}`;
        addCartBtn.dataset.prices = JSON.stringify(tiersNormalizados);
        if (porDocena) {
          addCartBtn.dataset.ventaPorDocena = "true";
          addCartBtn.dataset.multiploVenta = String(multiplo);
          addCartBtn.textContent = "Agregar docena(s) al carrito 🛒";
        }
        addCartBtn.disabled = false;
      }
      window.renderizarDescripcion(
        document.getElementById("product-description"),
        producto.descripcion || ""
      );

      // Tabla de precios
      const preciosContainer = document.getElementById("product-prices");
      if (producto.precios && producto.precios.length > 0) {
        let html = "<h3>(Puedes surtir en varias referencias)</h3><h3>Precios por cantidad</h3><table class='prices-table'>";
        html += "<tr><th>Cantidad</th><th>Valor</th><th>Unidad</th></tr>";

        producto.precios.forEach(p => {
          html += `
            <tr>
              <td>${p.cantidad}</td>
              <td>$${p.valor.toLocaleString("es-CO")}</td>
              <td>${p.Unidad ? p.Unidad : "-"}</td>
            </tr>
          `;
        });

        html += "</table>";
        preciosContainer.innerHTML = html;
      }

      // WhatsApp link dinámico (ahora solo nombre)
      const mensaje = `Hola, quiero comprar el producto: ${producto.nombre}`;
      document.getElementById("whatsapp-link").href =
        `https://wa.me/573015547616?text=${encodeURIComponent(mensaje)}`;
    }

// ==============================
// Productos recomendados
// ==============================

fetch("productos.json")
  .then(response => response.json())
  .then(productos => {

    const recomendados = productos
      .filter(p => p.id !== producto.id)
      .sort(() => Math.random() - 0.5)
      .slice(0, 4);

    const grid = document.getElementById("recommended-grid");

    if (!grid) return;

    grid.innerHTML = "";

    recomendados.forEach(p => {

      const card = document.createElement("div");
      card.className = "product";

      card.innerHTML = `
        <a href="producto.html?id=${p.id}">
          <img src="${p.imagenes[0]}" alt="${p.nombre}">
        </a>

        <h3>${p.nombre}</h3>

        <p>
          Mayorista desde ${p.precios[p.precios.length - 1].Unidad}
        </p>

        <button
          type="button"
          class="btn-cart-add add-to-cart"
          data-id="${p.id}">
          Agregar al carrito 🛒
        </button>
      `;

      grid.appendChild(card);
    });
  });

    // --- Catálogo: si existe la grilla, marcamos ViewCategory
document.addEventListener('DOMContentLoaded', () => {
  const grid = document.querySelector('.products');
  if (!grid || typeof fbq !== 'function') return;

  // 2.1 Vista de categoría (catálogo)
  fbq('track', 'ViewCategory', {
    content_category: 'Catalogo',
  });

  // 2.2 Cuando hacen clic en "Ver producto"
  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="producto.html?id="]');
    if (!link || typeof fbq !== 'function') return;

    try {
      const url = new URL(link.href, location.href);
      const id = url.searchParams.get('id');
      // Disparamos ViewContent (clic en una tarjeta)
      fbq('track', 'ViewContent', {
        content_type: 'product',
        content_ids: [String(id)],
        content_name: `Click catálogo: Ref ${id}`,
        currency: 'COP'
      });
    } catch (_) {}
  });
});


  });

}


