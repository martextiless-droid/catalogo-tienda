(() => {
  const SUPABASE_URL = "https://nsuxvytaogbnrlopzfgi.supabase.co";
  const SUPABASE_KEY = "sb_publishable_A61mORZLeNZ4hd4x4INGjQ_XS0U1Xap";
  let invitePending=location.hash.includes("type=invite");
  const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  const $ = id => document.getElementById(id);
  const money = value => new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(Number(value) || 0);
  const safeText = value => String(value ?? "");
  const state = { user: null, role: null, posUsers: [], products: [], prices: new Map(), classPrices: new Map(), config: new Map(), stock: new Map(), variants: new Map(), variantStock: new Map(), inventoryEntries: [], entryHistoryError: null, customers: [], categories: [], quotes: [], activeQuoteId: null, cart: new Map(), sales: [], exchanges: [], report: null, balanceSummary: null, expenses: [], expensesError: null, expensesAccountingReady: true, editingExpenseId: null, selectedReturn: null, selectedExchange: null, selectedCancelSale: null, selectedCodSale: null, selectedCreditSale: null, cashExpected: 0, customerCredit: 0, customerLookupRequest: 0, customerSearchRequest: 0, matchedCustomerIdentity: null };
  let customerNameSearchTimer = null;

  function status(message, error = false) {
    const box = $("status");
    box.textContent = message || "";
    box.dataset.error = error ? "true" : "false";
  }
  function showView(signedIn) {
    const activatingInvite=Boolean(signedIn&&invitePending);
    $("invite-view").hidden=!activatingInvite;
    $("login-view").hidden = signedIn;
    $("app-view").hidden = !signedIn||activatingInvite;
    $("logout").hidden = !signedIn||activatingInvite;
    $("user-label").textContent = signedIn ? `${state.user?.email || "Sesión activa"} · ${state.role === "admin" ? "Administrador" : "Vendedor"}` : "";
  }
  function applyRolePermissions(){
    const isAdmin=state.role==="admin";
    document.querySelectorAll("[data-admin-only]").forEach(element=>{element.hidden=!isAdmin;});
    $("register-advance").hidden=!isAdmin;
    if(!isAdmin)$("customer-account-history").hidden=true;
  }
  async function authorizeSession(session) {
    if (!session?.user) { state.user=null;state.role=null;applyRolePermissions();showView(false); return; }
    const {data:role,error}=await db.rpc("pos_rol_actual");
    if (error || !["admin","vendedor"].includes(role)) {
      await db.auth.signOut(); showView(false);
      status("Esta cuenta no está habilitada para usar el punto de venta. Pide al administrador que la active.", true); return;
    }
    state.user=session.user; state.role=role;
    applyRolePermissions();
    showView(true);
    if(invitePending){status("");return;}
    await refreshAll();
    if(state.role==="admin") await refreshCash();
    $("product-search").focus();
  }
  async function posUsersRequest(body){const {data,error}=await db.functions.invoke("pos-usuarios",{body});if(error)throw new Error(error.message||"No se pudo completar la operación.");if(data?.error)throw new Error(data.error);return data;}
  async function loadPosUsers(){const list=$("pos-users-list");list.replaceChildren();const loading=document.createElement("p");loading.className="empty";loading.textContent="Cargando usuarios…";list.append(loading);try{const result=await posUsersRequest({action:"listar"});state.posUsers=result.users||[];renderPosUsers();}catch(error){list.replaceChildren();const message=document.createElement("p");message.className="empty";message.textContent=`No se pudieron cargar los usuarios: ${error.message}`;list.append(message);}}
  function renderPosUsers(){const list=$("pos-users-list");list.replaceChildren();if(!state.posUsers.length){const empty=document.createElement("p");empty.className="empty";empty.textContent="No hay usuarios registrados.";list.append(empty);return;}for(const user of state.posUsers){const card=document.createElement("article");card.className="sale-card";const row=document.createElement("div");row.className="sale-summary";const identity=document.createElement("strong");identity.textContent=user.nombre||user.email||"Usuario";const detail=document.createElement("span");detail.textContent=`${user.email||"Sin correo"} · ${user.rol==="admin"?"Administrador":"Vendedor"} · ${user.activo?"Activo":"Inactivo"}`;row.append(identity,detail);card.append(row);const controls=document.createElement("div");controls.className="button-row";const role=document.createElement("select");role.setAttribute("aria-label",`Rol de ${user.nombre||user.email}`);role.innerHTML='<option value="vendedor">Vendedor</option><option value="admin">Administrador</option>';role.value=user.rol;role.disabled=user.user_id===state.user?.id||!user.activo;role.dataset.userRole=user.user_id;const toggle=document.createElement("button");toggle.type="button";toggle.className="btn btn-secondary btn-small";toggle.dataset.userActive=user.user_id;toggle.textContent=user.activo?"Desactivar":"Reactivar";toggle.disabled=user.user_id===state.user?.id;controls.append(role,toggle);card.append(controls);list.append(card);}}
  async function updatePosUser(userId,changes){try{await posUsersRequest({action:"actualizar",user_id:userId,...changes});await loadPosUsers();status("Permisos del usuario actualizados.");}catch(error){status(`No se pudo actualizar el usuario: ${error.message}`,true);}}
  async function loadInventoryMovements(){
    if(state.role!=="admin")return db.rpc("pos_stock_disponible");
    const rows=[];
    for(let from=0;;from+=1000){
      const page=await db.from("pos_movimientos_inventario").select("id,producto_id,variante_id,cantidad").order("id",{ascending:true}).range(from,from+999);
      if(page.error)return page;
      rows.push(...(page.data||[]));
      if((page.data||[]).length<1000)break;
    }
    return {data:rows,error:null};
  }
  async function refreshAll() {
    status("Cargando referencias e inventario…");
    await refreshCategoryOptions();
    const [productResult, priceResult, classPriceResult, configResult, movementResult, variantResult, entryResult, customerResultInitial] = await Promise.all([
      db.from("productos").select("id,referencia,nombre,categoria,imagen_url,imagenes_url,eliminado").eq("eliminado", false).order("referencia"),
      db.from("precios").select("producto_id,cantidad_minima,precio_unitario").order("cantidad_minima"),
      db.from("pos_producto_precios_clase").select("producto_id,nivel,precio_unitario"),
      state.role==="admin"?db.from("pos_producto_config").select("producto_id,codigo_barras,costo_unitario"):db.rpc("pos_codigos_barras"),
      loadInventoryMovements(),
      db.from("pos_producto_variantes").select("id,producto_id,color,talla,activo").eq("activo", true),
      state.role==="admin"?db.from("pos_movimientos_inventario").select("id,producto_id,variante_id,tipo,cantidad,nota,creado_en").order("creado_en", { ascending: false }).limit(1000):Promise.resolve({data:[],error:null}),
      db.from("pos_clientes").select("id,nombre,documento,telefono,ciudad,barrio,direccion,nivel_precio,actualizado_en").eq("activo", true).order("actualizado_en", { ascending: false }).limit(1000)
    ]);
    const customerResult=customerResultInitial.error?await db.from("pos_clientes").select("id,nombre,documento,telefono,ciudad,barrio,direccion,nivel_precio,actualizado_en").order("actualizado_en",{ascending:false}).limit(1000):customerResultInitial;
    const problem = [productResult, priceResult, classPriceResult, configResult, movementResult, variantResult].find(result => result.error);
    if (problem) { status(`No se pudo cargar el POS: ${problem.error.message}. Verifica que se haya instalado la migración de variantes e inventario.`, true); return; }
    state.products = productResult.data || [];
    state.entryHistoryError = entryResult.error?.message || null;
    state.inventoryEntries = entryResult.error ? [] : (entryResult.data || []).filter(item => item.tipo === "entrada" || (item.tipo === "ajuste" && Number(item.cantidad) > 0 && item.nota === "Inventario inicial al crear la referencia"));
    state.customers = customerResult.error ? [] : customerResult.data || [];
    state.prices.clear(); state.classPrices.clear(); state.config.clear(); state.stock.clear(); state.variants.clear(); state.variantStock.clear();
    for (const price of priceResult.data || []) {
      const list = state.prices.get(price.producto_id) || [];
      list.push(price); state.prices.set(price.producto_id, list);
    }
    for (const price of classPriceResult.data || []) {
      if (price.precio_unitario == null) continue;
      const levels = state.classPrices.get(price.producto_id) || {};
      levels[price.nivel] = Number(price.precio_unitario);
      state.classPrices.set(price.producto_id, levels);
    }
    for (const item of configResult.data || []) state.config.set(item.producto_id, item);
    for (const variant of variantResult.data || []) { const list=state.variants.get(variant.producto_id)||[];list.push(variant);state.variants.set(variant.producto_id,list); }
    for (const move of movementResult.data || []) { state.stock.set(move.producto_id, (state.stock.get(move.producto_id) || 0) + Number(move.cantidad)); if(move.variante_id)state.variantStock.set(move.variante_id,(state.variantStock.get(move.variante_id)||0)+Number(move.cantidad)); }
    if(state.role==="admin"){fillProductSelects();renderStock();renderStockEntryHistory();renderCustomerEditor();}
    renderProducts(); renderCart(); status("");
  }
  async function refreshCash(){
    const {data,error}=await db.rpc("pos_estado_caja");
    if(error){$("cash-status").textContent=`La caja estará disponible al instalar la extensión del POS: ${error.message}`;$("cash-open-form").hidden=true;$("cash-movement-form").hidden=true;$("cash-close-form").hidden=true;return;}
    const cashInfo=data||{},box=$("cash-status");box.replaceChildren();state.cashExpected=Number(cashInfo.esperado)||0;
    const title=document.createElement("h2"),balance=document.createElement("p");
    title.textContent=cashInfo.abierta?"Caja abierta":cashInfo.tiene_caja?"Caja cerrada":"Caja sin abrir";
    balance.className="cash-balance";balance.textContent=cashInfo.tiene_caja?`Efectivo esperado: ${money(cashInfo.esperado)}`:"Abre caja e indica cuánto efectivo hay al iniciar.";
    box.append(title,balance);
    if(cashInfo.tiene_caja){const opening=document.createElement("p");opening.textContent=`Efectivo inicial: ${money(cashInfo.saldo_inicial)}${cashInfo.abierta_en?` · Apertura: ${new Date(cashInfo.abierta_en).toLocaleString("es-CO")}`:""}`;box.append(opening);}
    if(!cashInfo.abierta&&cashInfo.tiene_caja){const closing=document.createElement("p");closing.textContent=`Último cierre: ${money(cashInfo.efectivo_contado)} · Diferencia: ${money(cashInfo.diferencia)}`;box.append(closing);}
    $("cash-open-form").hidden=Boolean(cashInfo.abierta);$("cash-movement-form").hidden=!cashInfo.abierta;$("cash-close-form").hidden=!cashInfo.abierta;
    const list=$("cash-movements");list.replaceChildren();
    for(const movement of cashInfo.movimientos||[]){const card=document.createElement("article");card.className="sale-card";const row=document.createElement("div");row.className="sale-summary";const label=document.createElement("strong");label.textContent=movement.tipo==="venta"?`Venta ${movement.venta_id||""}`:movement.tipo==="abono_cliente"?"Abono de cliente":movement.tipo==="apertura"?"Efectivo inicial":movement.tipo==="retiro"?"Retiro de caja":"Ingreso de caja";const value=document.createElement("strong");value.textContent=`${movement.direccion==="egreso"?"−":"+"}${money(movement.monto)}`;const date=document.createElement("small");date.textContent=new Date(movement.creado_en).toLocaleString("es-CO");row.append(label,value,date);card.append(row);if(movement.nota){const note=document.createElement("p");note.textContent=movement.nota;card.append(note);}list.append(card);}
    if(cashInfo.abierta){$("cash-counted-amount").value=String(Math.max(0,Number(cashInfo.esperado)||0));$("cash-close-difference").textContent="Ingresa el efectivo contado; se comparará con el saldo esperado.";}
  }
  async function openCash(event){event.preventDefault();const amount=Number($("cash-opening-amount").value);const {error}=await db.rpc("pos_abrir_caja",{p_saldo_inicial:amount});if(error){status(`No se pudo abrir caja: ${error.message}`,true);return;}$("cash-open-form").reset();await refreshCash();status("Caja abierta con el efectivo inicial registrado.");}
  async function saveCashMovement(event){event.preventDefault();const tipo=$("cash-movement-type").value,monto=Number($("cash-movement-amount").value),nota=$("cash-movement-note").value.trim();const {error}=await db.rpc("pos_registrar_movimiento_caja",{p_tipo:tipo,p_monto:monto,p_nota:nota});if(error){status(`No se pudo guardar el movimiento: ${error.message}`,true);return;}$("cash-movement-form").reset();await refreshCash();status(tipo==="retiro"?"Retiro registrado en caja.":"Ingreso registrado en caja.");}
  async function closeCash(event){event.preventDefault();const amount=Number($("cash-counted-amount").value);if(!window.confirm(`¿Cerrar caja con ${money(amount)} contados físicamente?`))return;const {data,error}=await db.rpc("pos_cerrar_caja",{p_efectivo_contado:amount});if(error){status(`No se pudo cerrar caja: ${error.message}`,true);return;}await refreshCash();status(`Caja cerrada. Diferencia: ${money(data?.diferencia)}.`);}
  function picture(product, className = "") {
    const url = product.imagen_url || product.imagenes_url?.[0];
    if (url) { const img = document.createElement("img"); img.src = url; img.alt = ""; img.loading = "lazy"; if (className) img.className = className; return img; }
    const empty = document.createElement("div"); empty.className = `product-placeholder ${className}`.trim(); empty.textContent = "Sin foto"; return empty;
  }
  function priceFor(product, quantity = 1, level = $("customer-price-level").value) {
    const classPrice = level ? state.classPrices.get(product.id)?.[level] : null;
    if (level) return Number.isFinite(classPrice) ? classPrice : 0;
    const tiers = state.prices.get(product.id) || [];
    if (!tiers.length) return 0;
    return Number([...tiers].sort((a,b) => Number(a.cantidad_minima)-Number(b.cantidad_minima)).filter(t => Number(t.cantidad_minima) <= quantity).at(-1)?.precio_unitario ?? tiers[0].precio_unitario);
  }
  function findProduct(term) {
    const clean = term.trim().toLocaleLowerCase("es");
    if (!clean) return null;
    const barcodeMatch = state.products.find(product => state.config.get(product.id)?.codigo_barras?.trim() === term.trim());
    if (barcodeMatch) return barcodeMatch;
    return state.products.find(product => String(product.referencia || "").toLocaleLowerCase("es") === clean)
      || state.products.find(product => String(product.nombre || "").toLocaleLowerCase("es") === clean);
  }
  function renderProducts() {
    const list = $("product-list"), term = $("product-search").value.trim().toLocaleLowerCase("es");
    list.replaceChildren();
    const matches = state.products.filter(product => {
      const config = state.config.get(product.id);
      const haystack = [product.referencia, product.nombre, product.categoria, config?.codigo_barras].join(" ").toLocaleLowerCase("es");
      return !term || haystack.includes(term);
    }).slice(0, 100);
    if (!matches.length) { list.innerHTML = '<p class="empty">No encontramos referencias con esa búsqueda.</p>'; return; }
    for (const product of matches) {
      const card = document.createElement("article"); card.className = "product-card";
      card.append(picture(product));
      const details = document.createElement("div");
      const name = document.createElement("strong"); name.textContent = `Ref ${product.referencia || product.id}`;
      const description = document.createElement("small"); description.textContent = product.nombre || product.categoria || "Producto";
      const stock = document.createElement("small"); stock.textContent = `Disponible: ${state.stock.get(product.id) || 0}`;
      details.append(name, description, stock); card.append(details);
      const variants=state.variants.get(product.id)||[];let selectedVariant=null;
      if(variants.length){const select=document.createElement("select");select.className="product-variant-select";select.setAttribute("aria-label",`Color o talla para referencia ${product.referencia}`);select.add(new Option("Selecciona color / talla",""));for(const variant of variants){const available=state.variantStock.get(variant.id)||0;const label=[variant.color,variant.talla].filter(Boolean).join(" · ");select.add(new Option(`${label} · ${available} disponibles`,String(variant.id)));}card.append(select);}
      const add = document.createElement("button"); add.type = "button"; add.className = "add-product";
      add.textContent = "+ Agregar al carrito";
      const refreshButton=()=>{const id=Number(card.querySelector(".product-variant-select")?.value)||null;selectedVariant=variants.find(item=>item.id===id)||null;const key=cartKey(product,selectedVariant),available=selectedVariant?(state.variantStock.get(selectedVariant.id)||0):(state.stock.get(product.id)||0);add.disabled=available<=(state.cart.get(key)?.quantity||0);add.textContent=state.cart.has(key)?"Agregado · toca para sumar":"+ Agregar al carrito";};
      card.querySelector(".product-variant-select")?.addEventListener("change",refreshButton);add.addEventListener("click",()=>{if(variants.length&&!selectedVariant){status(`Selecciona color o talla para Ref ${product.referencia}.`,true);return;}addToCart(product,selectedVariant);});refreshButton();card.append(add); list.append(card);
    }
  }
  function cartKey(product,variant=null){return `${product.id}:${variant?.id||0}`;}
  function addToCart(product,variant=null) {
    const key=cartKey(product,variant),available=variant?(state.variantStock.get(variant.id)||0):(state.stock.get(product.id)||0),current=state.cart.get(key);
    if ((current?.quantity || 0) >= available) { status(`No hay más unidades disponibles para la referencia ${product.referencia}.`, true); return; }
    if (current) current.quantity += 1;
    else state.cart.set(key, { product, variant, quantity: 1, unitPrice: priceFor(product, 1), manualPrice: false });
    renderCart(); renderProducts(); $("product-search").focus();
  }
  function setQuantity(id, next) {
    const item = state.cart.get(id); if (!item) return;
    const available = item.variant?(state.variantStock.get(item.variant.id)||0):(state.stock.get(item.product.id)||0);
    item.quantity = Math.max(0, Math.min(available, Math.floor(next) || 0));
    if (!item.quantity) state.cart.delete(id);
    else if (!item.manualPrice) item.unitPrice = priceFor(item.product, item.quantity);
    renderCart(); renderProducts();
  }
  function setQuantityFromInput(id,input){
    const item=state.cart.get(id);if(!item)return;
    const available=item.variant?(state.variantStock.get(item.variant.id)||0):(state.stock.get(item.product.id)||0);
    const value=input.value.trim();if(!value){input.value=String(item.quantity);return;}
    item.quantity=Math.max(0,Math.min(available,Math.floor(Number(value))||0));
    if(!item.quantity){state.cart.delete(id);renderCart();renderProducts();return;}
    if(!item.manualPrice){item.unitPrice=priceFor(item.product,item.quantity);input.closest(".cart-row").querySelector(".price-input").value=String(item.unitPrice);}
    input.value=String(item.quantity);input.max=String(available);input.title=`Disponible: ${available}`;
    const row=input.closest(".cart-row");row.querySelector(".cart-meta").textContent=`${money(item.quantity*item.unitPrice)} total`;
    row.querySelector('[aria-label="Restar unidad"]').disabled=item.quantity<=1;
    row.querySelector('[aria-label="Sumar unidad"]').disabled=item.quantity>=available;
    $("cart-count").textContent=String([...state.cart.values()].reduce((n,value)=>n+value.quantity,0));
    $("sale-total").textContent=money(totals());updatePaymentSummary();renderProducts();
  }
  function totals() { return [...state.cart.values()].reduce((sum, item) => sum + item.quantity * item.unitPrice, 0); }
  function renderCart() {
    const list = $("cart-items"); list.replaceChildren();
    if (!state.cart.size) { const empty=document.createElement("p"); empty.className="empty"; empty.textContent="Toca una referencia para agregarla."; list.append(empty); }
    for (const [id,item] of state.cart) {
      const row=document.createElement("div"); row.className="cart-row"; row.append(picture(item.product));
      const info=document.createElement("div"), name=document.createElement("div"), meta=document.createElement("div"); name.className="cart-name"; name.textContent=`Ref ${item.product.referencia}${item.variant?` · ${[item.variant.color,item.variant.talla].filter(Boolean).join(" · ")}`:""}`; meta.className="cart-meta"; meta.textContent=`${money(item.quantity*item.unitPrice)} total`;
      const price=document.createElement("input"); price.className="price-input"; price.type="number"; price.min="0"; price.step="1"; price.inputMode="decimal"; price.setAttribute("aria-label",`Precio por unidad para ${item.product.referencia}`); price.value=String(item.unitPrice); price.addEventListener("change",()=>{item.unitPrice=Math.max(0,Number(price.value)||0);item.manualPrice=true;renderCart();});
      const remove=document.createElement("button"); remove.type="button"; remove.className="delete-item"; remove.textContent="Quitar"; remove.addEventListener("click",()=>setQuantity(id,0));
      info.append(name,meta,price,remove); row.append(info);
      const controls=document.createElement("div"); controls.className="qty-controls";
      const minus=document.createElement("button"); minus.type="button"; minus.setAttribute("aria-label","Restar unidad"); minus.textContent="−"; minus.addEventListener("click",()=>setQuantity(id,item.quantity-1));
      const available=item.variant?(state.variantStock.get(item.variant.id)||0):(state.stock.get(item.product.id)||0);
      const qty=document.createElement("input");qty.className="quantity-input";qty.type="number";qty.min="1";qty.max=String(available);qty.step="1";qty.inputMode="numeric";qty.value=String(item.quantity);qty.setAttribute("aria-label",`Cantidad de prendas para referencia ${item.product.referencia}`);qty.title=`Disponible: ${available}`;
      qty.addEventListener("focus",()=>qty.select());
      qty.addEventListener("change",()=>setQuantityFromInput(id,qty));
      qty.addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();qty.blur();}});
      const plus=document.createElement("button"); plus.type="button"; plus.setAttribute("aria-label","Sumar unidad"); plus.textContent="+"; plus.disabled=item.quantity >= available; plus.addEventListener("click",()=>setQuantity(id,item.quantity+1));
      controls.append(minus,qty,plus); row.append(controls); list.append(row);
    }
    $("cart-count").textContent=String([...state.cart.values()].reduce((n,item)=>n+item.quantity,0));
    $("sale-total").textContent=money(totals()); updatePaymentSummary();
  }
  function addPaymentRow(data = {}) {
    const row=document.createElement("div"); row.className="payment-row";
    const method=document.createElement("select"); method.className="payment-kind"; method.innerHTML='<option value="efectivo">Efectivo</option><option value="transferencia">Transferencia</option><option value="tarjeta">Tarjeta</option><option value="otro">Otro</option><option value="contra_entrega">Contra entrega · pendiente</option><option value="credito">A crédito · saldo pendiente</option>'; method.value=data.medio||"efectivo";
    const amount=document.createElement("input"); amount.type="number"; amount.min="0"; amount.step="1"; amount.inputMode="decimal"; amount.placeholder="Valor pagado"; amount.className="payment-amount"; amount.value=data.valor||"";
    const received=document.createElement("input"); received.type="number"; received.min="0"; received.step="1"; received.inputMode="decimal"; received.placeholder="Efectivo recibido"; received.className="cash-received"; received.value=data.valor_recibido||"";
    const bank=document.createElement("select"); bank.className="transfer-bank"; bank.setAttribute("aria-label","Banco o billetera de la transferencia"); bank.innerHTML='<option value="">Seleccionar banco o billetera</option><option>Bancolombia</option><option>Banco de Bogotá</option><option>Davivienda</option><option>BBVA</option><option>Banco de Occidente</option><option>Banco Caja Social</option><option>Banco Agrario</option><option>Nu</option><option>Nequi</option><option>Daviplata</option><option>Otro</option>'; bank.value=data.banco||"";
    const reference=document.createElement("input"); reference.placeholder="Número de comprobante"; reference.className="transfer-reference"; reference.value=data.referencia_pago||"";
    const fields=document.createElement("div"); fields.className="transfer-fields"; fields.append(bank,reference);
    const cashLabel=document.createElement("label"); cashLabel.textContent="Recibido en efectivo"; cashLabel.className="cash-label"; cashLabel.append(received);
    const amountLabel=document.createElement("label"); amountLabel.textContent=method.value==="contra_entrega"?"Valor que cobrará al entregar":"Valor pagado"; amountLabel.className="payment-amount-label"; amountLabel.append(amount);
    const methodLabel=document.createElement("label"); methodLabel.textContent="Forma de pago"; methodLabel.append(method);
    const remove=document.createElement("button"); remove.type="button"; remove.className="remove-payment"; remove.setAttribute("aria-label","Quitar medio de pago"); remove.textContent="×"; remove.addEventListener("click",()=>{row.remove();updatePaymentSummary();});
    row.append(methodLabel,amountLabel,cashLabel,fields,remove);
    method.addEventListener("change",()=>{cashLabel.hidden=method.value!=="efectivo";amountLabel.hidden=method.value==="efectivo";amountLabel.firstChild.textContent=method.value==="contra_entrega"?"Valor que cobrará al entregar":method.value==="credito"?"Saldo que queda a crédito":"Valor pagado";fields.hidden=method.value!=="transferencia";if(method.value==="credito"){amount.dataset.autoCredit="true";amount.placeholder="Se calcula el saldo pendiente";}else{delete amount.dataset.autoCredit;amount.placeholder="Valor pagado";}updatePaymentSummary();});
    amount.addEventListener("input",()=>{delete amount.dataset.autoCredit;updatePaymentSummary();}); received.addEventListener("input",updatePaymentSummary);
    cashLabel.hidden=method.value!=="efectivo"; amountLabel.hidden=method.value==="efectivo"; fields.hidden=method.value!=="transferencia";
    $("payment-rows").append(row); updatePaymentSummary();
  }
  function paymentData() {
    const rows=[...document.querySelectorAll(".payment-row")].map(row=>{const medio=row.querySelector(".payment-kind").value;return {medio,monto:medio==="efectivo"?(Number(row.querySelector(".cash-received").value)||0):(Number(row.querySelector(".payment-amount").value)||0),banco:row.querySelector(".transfer-bank").value.trim(),referencia_pago:row.querySelector(".transfer-reference").value.trim()};});
    const total=totals(), noCash=rows.filter(p=>p.medio!=="efectivo"&&p.medio!=="credito"), creditRows=rows.filter(p=>p.medio==="credito");
    let remaining=total;
    const cash=rows.filter(p=>p.medio==="efectivo");
    const applied=new Map();
    for(const payment of noCash){const valor=Math.min(payment.monto,remaining);remaining-=valor;applied.set(payment,valor);}
    for(const payment of cash){const valor=Math.min(payment.monto,remaining);remaining-=valor;applied.set(payment,valor);}
    for(const payment of creditRows){const valor=Math.min(payment.monto,remaining);remaining-=valor;applied.set(payment,valor);}
    return rows.map(p=>({medio:p.medio,valor:applied.get(p)||0,valor_recibido:p.medio==="efectivo"?p.monto:undefined,banco:p.banco,referencia_pago:p.referencia_pago})).filter(p=>p.valor>0);
  }
  function updatePaymentSummary() {
    const rows=[...document.querySelectorAll(".payment-row")], total=totals();
    for(const row of rows){const method=row.querySelector(".payment-kind").value,amount=row.querySelector(".payment-amount");if(method!=="credito"||amount.dataset.autoCredit!=="true")continue;const other=rows.filter(item=>item!==row).reduce((sum,item)=>sum+(item.querySelector(".payment-kind").value==="efectivo"?(Number(item.querySelector(".cash-received").value)||0):(Number(item.querySelector(".payment-amount").value)||0)),0);amount.value=String(Math.max(0,total-other-state.customerCredit));}
    const payments=paymentData();
    const paid=payments.filter(p=>!['contra_entrega','credito'].includes(p.medio)).reduce((sum,p)=>sum+p.valor,0), cod=payments.filter(p=>p.medio==="contra_entrega").reduce((sum,p)=>sum+p.valor,0),creditDue=payments.filter(p=>p.medio==="credito").reduce((sum,p)=>sum+p.valor,0);
    const shippingFee=$("delivery-type").value==="transportadora"?(Number($("shipping-fee").value)||0):0;
    $("paid-total").textContent=money(paid+shippingFee);$("cod-total").textContent=money(cod);$("cod-summary-row").hidden=cod<=0;
    $("shipping-summary-row").hidden=shippingFee<=0;$("grand-total-row").hidden=shippingFee<=0;$("shipping-summary").textContent=money(shippingFee);$("grand-total").textContent=money(total+shippingFee);
    const creditApplied=Math.min(state.customerCredit,Math.max(0,total-paid-cod-creditDue));
    $("credit-applied").textContent=money(creditApplied);
    $("credit-due").textContent=money(creditDue);$("credit-due-row").hidden=creditDue<=0;
    const remainingDue=Math.max(0,total-paid-cod-creditApplied-creditDue);
    const balance=$("payment-balance");
    balance.textContent=remainingDue<=.01?(creditDue>0?"Venta cubierta · saldo a crédito registrado":cod>0?"Productos cubiertos · recaudo pendiente":"Pago completo"):`Falta ${money(remainingDue)}`;
    balance.style.color=remainingDue<=.01?"#087d5c":"";
    const enteredNonCash=rows.filter(row=>!['efectivo'].includes(row.querySelector(".payment-kind").value)).reduce((sum,row)=>sum+(Number(row.querySelector(".payment-amount").value)||0),0);
    const enteredCash=rows.filter(row=>row.querySelector(".payment-kind").value==="efectivo").reduce((sum,row)=>sum+(Number(row.querySelector(".cash-received").value)||0),0);
    const appliedCash=payments.filter(p=>p.medio==="efectivo").reduce((sum,p)=>sum+p.valor,0);
    const change=Math.max(0,enteredCash-appliedCash);
    $("change-return").textContent=money(change);
    const overpaidNonCash=enteredNonCash>total;
    const missingTransfer=payments.some(p=>p.medio==="transferencia"&&(!p.banco||!p.referencia_pago));
    const missingShippingTransfer=shippingFee>0&&$("shipping-method").value==="transferencia"&&(!$("shipping-bank").value||!$("shipping-reference").value.trim());
    const codWithoutDelivery=cod>0&&!['transportadora','domicilio'].includes($("delivery-type").value);
    const missingCreditIdentity=creditDue>0&&(!$('customer-name').value.trim()||(!$('customer-document').value.trim()&&!$('customer-phone').value.trim()));
    const enteredCredit=rows.filter(row=>row.querySelector(".payment-kind").value==="credito").reduce((sum,row)=>sum+(Number(row.querySelector(".payment-amount").value)||0),0);
    const otherEntered=rows.filter(row=>row.querySelector(".payment-kind").value!=="credito").reduce((sum,row)=>sum+(row.querySelector(".payment-kind").value==="efectivo"?(Number(row.querySelector(".cash-received").value)||0):(Number(row.querySelector(".payment-amount").value)||0)),0);
    const creditExceedsBalance=enteredCredit>Math.max(0,total-otherEntered-state.customerCredit)+.01;
    if(overpaidNonCash){balance.textContent="Los pagos y saldos pendientes superan el total; corrige los valores.";balance.style.color="#b42318";$("change-return").textContent=money(0);}
    if(codWithoutDelivery){balance.textContent="Contra entrega requiere entrega a domicilio o transportadora.";balance.style.color="#b42318";}
    if(missingCreditIdentity){balance.textContent="Para vender a crédito ingresa el nombre y el documento o teléfono del cliente.";balance.style.color="#b42318";}
    if(creditExceedsBalance){balance.textContent="El valor a crédito supera el saldo pendiente después de pagos y saldo a favor.";balance.style.color="#b42318";}
    $("complete-sale").disabled=!state.cart.size||remainingDue>.01||missingTransfer||missingShippingTransfer||overpaidNonCash||codWithoutDelivery||missingCreditIdentity||creditExceedsBalance;
  }
  function fillProductSelects() {
    for (const select of [$("stock-product"),$("config-product"),$("adjust-stock-product"),$("variant-product")]) {
      const previous=select.value; select.replaceChildren(new Option("Selecciona una referencia",""));
      for (const p of state.products) select.add(new Option(`Ref ${p.referencia} — ${p.nombre||"Producto"}`,String(p.id)));
      if (previous) select.value=previous;
    }
    loadConfigFields();loadVariantEditor();fillVariantSelects();
  }
  async function refreshCategoryOptions(selectedName=null,targetSelect=null){
    const {data,error}=await db.from("catalogo_categorias").select("nombre").eq("activa",true).order("orden").order("nombre");
    if(!error)state.categories=data||[];
    for(const select of document.querySelectorAll("[data-category-select]")){
      const current=select===targetSelect?(selectedName||""):select.value;
      const first=Array.from(select.options).find(option=>option.value==="")||new Option("Seleccionar","");
      const fallback=Array.from(select.options).filter(option=>option.value&&option.value!=="__create_category__");
      select.replaceChildren(first);
      const categories=state.categories.length?state.categories:fallback.map(option=>({nombre:option.value,label:option.textContent}));
      for(const category of categories)select.add(new Option(category.label||category.nombre,category.nombre));
      select.add(new Option("＋ Crear categoría nueva…","__create_category__"));
      if(current&&Array.from(select.options).some(option=>option.value===current))select.value=current;
      select.dataset.previous=select.value;
    }
    return error;
  }
  async function handleCategorySelect(event){
    const select=event.currentTarget;if(select.value!=="__create_category__"){select.dataset.previous=select.value;return;}
    const previous=select.dataset.previous||"",name=window.prompt("Nombre de la nueva categoría:");
    if(!name?.trim()){select.value=previous;return;}
    const {data,error}=await db.rpc("catalogo_crear_categoria",{p_nombre:name.trim()});
    if(error){select.value=previous;status(`No se pudo crear la categoría: ${error.message}. Ejecuta primero la migración de categorías en Supabase.`,true);return;}
    await refreshCategoryOptions(data?.nombre||name.trim(),select);
    status(`Categoría “${data?.nombre||name.trim()}” creada y seleccionada.`);
  }
  function fillVariantSelects(){
    for(const [productId,variantId,fieldId] of [["stock-product","stock-variant","stock-variant-field"],["adjust-stock-product","adjust-stock-variant","adjust-variant-field"]]){
      const product=Number($(productId).value),variants=state.variants.get(product)||[],select=$(variantId),previous=select.value;select.replaceChildren(new Option("Selecciona color / talla",""));
      for(const variant of variants){const label=[variant.color,variant.talla].filter(Boolean).join(" · "),stock=state.variantStock.get(variant.id)||0;select.add(new Option(`${label} · ${stock} disponibles`,String(variant.id)));}
      $(fieldId).hidden=!variants.length;if(previous&&variants.some(item=>String(item.id)===previous))select.value=previous;else if(variants.length===1)select.value=String(variants[0].id);
    }
  }
  function renderStock() {
    const term=$("stock-search").value.trim().toLocaleLowerCase("es"), container=$("stock-list"); container.replaceChildren();
    const products=state.products.filter(p=>`${p.referencia} ${p.nombre} ${p.categoria}`.toLocaleLowerCase("es").includes(term)),groups=new Map();
    for(const product of products){const key=product.categoria||"Sin categoría",items=groups.get(key)||[];items.push(product);groups.set(key,items);}
    for(const [category,items] of groups){const group=document.createElement("details");group.className="inventory-category";const summary=document.createElement("summary");summary.textContent=`${category} · ${items.length} referencia${items.length===1?"":"s"}`;group.append(summary);
      for(const p of items){const row=document.createElement("div");row.className="inventory-row";const desc=document.createElement("div");const strong=document.createElement("strong");strong.textContent=`Ref ${p.referencia}`;const small=document.createElement("small");small.textContent=p.nombre||p.categoria||"";desc.append(strong,small);const stock=document.createElement("strong");stock.className="stock-value";stock.textContent=`${state.stock.get(p.id)||0} unid.`;const code=document.createElement("small");const variants=state.variants.get(p.id)||[];code.textContent=variants.length?`${variants.length} colores / tallas`:state.config.get(p.id)?.codigo_barras?"Código asignado":"Sin código";const actions=document.createElement("div");actions.className="inventory-actions";const edit=document.createElement("button");edit.type="button";edit.className="btn btn-small btn-secondary";edit.textContent="Modificar";edit.addEventListener("click",()=>{$("config-product").value=String(p.id);loadConfigFields();$("config-reference").open=true;$("config-form").scrollIntoView({behavior:"smooth",block:"center"});$("config-name").focus();});const variantsButton=document.createElement("button");variantsButton.type="button";variantsButton.className="btn btn-small btn-secondary";variantsButton.textContent="Colores / tallas";variantsButton.addEventListener("click",()=>{$("variant-product").value=String(p.id);loadVariantEditor();$("configure-variants").open=true;$("configure-variants").scrollIntoView({behavior:"smooth",block:"center"});});const adjust=document.createElement("button");adjust.type="button";adjust.className="btn btn-small btn-secondary";adjust.textContent="Ajustar stock";adjust.addEventListener("click",()=>{$("adjust-stock-product").value=String(p.id);fillVariantSelects();if(!variants.length){$("adjust-stock-count").value=String(state.stock.get(p.id)||0);}else if(variants.length===1){$("adjust-stock-variant").value=String(variants[0].id);$("adjust-stock-count").value=String(state.variantStock.get(variants[0].id)||0);}$("adjust-stock-form").closest("details").open=true;$("adjust-stock-reason").value="";$("adjust-stock-form").scrollIntoView({behavior:"smooth",block:"center"});$("adjust-stock-reason").focus();});const retire=document.createElement("button");retire.type="button";retire.className="btn btn-small btn-danger";retire.textContent="Retirar";retire.addEventListener("click",()=>retireReference(p));actions.append(edit,variantsButton,adjust,retire);row.append(desc,stock,code,actions);group.append(row);
        for(const variant of variants){const vrow=document.createElement("div");vrow.className="inventory-variant-row";vrow.textContent=`↳ ${[variant.color,variant.talla].filter(Boolean).join(" · ")} — ${state.variantStock.get(variant.id)||0} unidades`;group.append(vrow);}
      }container.append(group);
    }
    if(!products.length){const empty=document.createElement("p");empty.className="empty";empty.textContent="No hay referencias para mostrar.";container.append(empty);}
  }
  function renderStockEntryHistory(){const list=$("stock-entry-history");list.replaceChildren();if(state.entryHistoryError){const empty=document.createElement("p");empty.className="empty";empty.textContent=`No se pudo cargar el historial: ${state.entryHistoryError}`;list.append(empty);return;}if(!state.inventoryEntries.length){const empty=document.createElement("p");empty.className="empty";empty.textContent="Aún no hay entradas de mercancía registradas.";list.append(empty);return;}for(const movement of state.inventoryEntries){const product=state.products.find(item=>item.id===movement.producto_id),variant=movement.variante_id?(state.variants.get(movement.producto_id)||[]).find(item=>item.id===movement.variante_id):null,card=document.createElement("article");card.className="sale-card";const row=document.createElement("div");row.className="sale-summary";const reference=document.createElement("strong");reference.textContent=`Ref ${product?.referencia||movement.producto_id}${variant?` · ${[variant.color,variant.talla].filter(Boolean).join(" · ")}`:""}`;const quantity=document.createElement("strong");quantity.textContent=`+${movement.cantidad} unidades`;const date=document.createElement("small");date.textContent=movement.creado_en?new Date(movement.creado_en).toLocaleString("es-CO"):"Fecha no disponible";row.append(reference,quantity,date);card.append(row);if(movement.nota){const note=document.createElement("p");note.textContent=movement.nota;card.append(note);}list.append(card);}}
  function renderCustomerEditor(){const select=$("customer-edit-select"),current=select.value;select.replaceChildren();const placeholder=document.createElement("option");placeholder.value="";placeholder.textContent=state.customers.length?"Selecciona un cliente":"No hay clientes guardados";select.append(placeholder);for(const customer of state.customers){const option=document.createElement("option");option.value=String(customer.id);option.textContent=`${customer.nombre||"Sin nombre"}${customer.documento?` · ${customer.documento}`:""}${customer.telefono?` · ${customer.telefono}`:""}`;select.append(option);}if(state.customers.some(customer=>String(customer.id)===current))select.value=current;else clearCustomerEditor();$("delete-customer").disabled=!select.value;}
  function clearCustomerEditor(){for(const id of ["customer-edit-name","customer-edit-document","customer-edit-phone","customer-edit-city","customer-edit-neighborhood","customer-edit-address"])$(id).value="";$("customer-edit-level").value="";$("delete-customer").disabled=true;}
  function loadCustomerEditor(){const customer=state.customers.find(item=>String(item.id)===$("customer-edit-select").value);if(!customer){clearCustomerEditor();return;}$("customer-edit-name").value=customer.nombre||"";$("customer-edit-document").value=customer.documento||"";$("customer-edit-phone").value=customer.telefono||"";$("customer-edit-city").value=customer.ciudad||"";$("customer-edit-neighborhood").value=customer.barrio||"";$("customer-edit-address").value=customer.direccion||"";$("customer-edit-level").value=customer.nivel_precio||"";$("delete-customer").disabled=false;}
  async function saveCustomer(event){event.preventDefault();const id=Number($("customer-edit-select").value);if(!id){status("Selecciona un cliente para modificar.",true);return;}const {error}=await db.rpc("pos_actualizar_cliente",{p_cliente_id:id,p_nombre:$("customer-edit-name").value.trim(),p_documento:$("customer-edit-document").value.trim()||null,p_telefono:$("customer-edit-phone").value.trim()||null,p_ciudad:$("customer-edit-city").value.trim()||null,p_barrio:$("customer-edit-neighborhood").value.trim()||null,p_direccion:$("customer-edit-address").value.trim()||null,p_nivel_precio:$("customer-edit-level").value||null});if(error){status(`No se pudieron guardar los datos del cliente: ${error.message}${error.code==="PGRST202"?". Ejecuta la nueva migración de clientes en Supabase.":""}`,true);return;}const selectedId=String(id);await refreshAll();$("customer-edit-select").value=selectedId;loadCustomerEditor();status("Datos del cliente actualizados. Se usarán en sus próximas ventas.");}
  async function deleteCustomer(){const id=Number($("customer-edit-select").value),customer=state.customers.find(item=>Number(item.id)===id);if(!id||!customer){status("Selecciona un cliente para eliminar.",true);return;}if(!window.confirm(`¿Eliminar a ${customer.nombre||"este cliente"}? Si tiene ventas o movimientos históricos se archivará para conservar el historial.`))return;const {data,error}=await db.rpc("pos_eliminar_cliente",{p_cliente_id:id});if(error){status(`No se pudo eliminar el cliente: ${error.message}${error.code==="PGRST202"?". Ejecuta la nueva migración para eliminar clientes en Supabase.":""}`,true);return;}await refreshAll();$("customer-edit-select").value="";clearCustomerEditor();status(data?.archivado?"Cliente archivado. Ya no aparecerá en la lista; sus ventas y movimientos se conservaron.":"Cliente eliminado.");}
  function loadVariantEditor(){const id=Number($("variant-product").value),variants=state.variants.get(id)||[];let mode="ninguno";if(variants.length){const colors=variants.some(item=>item.color),sizes=variants.some(item=>item.talla);mode=colors&&sizes?"color_talla":colors?"color":"talla";}
    $("variant-mode").value=mode;$("variant-edit-fields").hidden=mode==="ninguno";$("variants-input").value=variants.map(item=>`${item.color||""} | ${item.talla||""} | ${state.variantStock.get(item.id)||0}`).join("\n");
  }
  function parseVariantLines(text,mode){const raw=text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean),items=raw.map((line,index)=>{const parts=line.split("|").map(part=>part.trim()),color=parts[0]||"",talla=parts[1]||"",cantidad=Number(parts[2]||0);if(parts.length>3||!Number.isInteger(cantidad)||cantidad<0)throw new Error(`Revisa la línea ${index+1}; usa color | talla | unidades enteras.`);if(mode==="color"&&(!color||talla)||mode==="talla"&&(!talla||color)||mode==="color_talla"&&(!color||!talla))throw new Error(`Completa los campos de color/talla según el tipo seleccionado (línea ${index+1}).`);return {color:color||null,talla:talla||null,cantidad};}).filter(item=>item.color||item.talla);const keys=new Set();for(const item of items){const key=`${(item.color||"").toLocaleLowerCase("es")}::${(item.talla||"").toLocaleLowerCase("es")}`;if(keys.has(key))throw new Error("Hay una combinación de color/talla repetida.");keys.add(key);}return items;}
  function loadConfigFields(){const id=Number($("config-product").value),product=state.products.find(item=>item.id===id),cfg=state.config.get(id),prices=state.classPrices.get(id)||{};$("config-name").value=product?.nombre||"";$("config-category").value=product?.categoria||"";$("barcode").value=cfg?.codigo_barras||"";$("unit-cost").value=cfg?.costo_unitario??"";for(const level of ["A","B","C","D","E","F"])$(`edit-price-${level.toLowerCase()}`).value=prices[level]??"";}
  function quotePayload(){
    const type=$("delivery-type").value,selected=$("carrier-name").value;
    return {cliente:{nombre:$('customer-name').value.trim(),documento:$('customer-document').value.trim(),telefono:$('customer-phone').value.trim(),ciudad:$('customer-city').value.trim(),barrio:$('customer-neighborhood').value.trim(),direccion:$('customer-address').value.trim()},nivel_precio:$('customer-price-level').value||null,items:[...state.cart.values()].map(item=>({producto_id:item.product.id,referencia:item.product.referencia,nombre:item.product.nombre||"",variante_id:item.variant?.id||null,color:item.variant?.color||null,talla:item.variant?.talla||null,cantidad:item.quantity,precio_unitario:item.unitPrice})),entrega:{tipo:type,transportadora:selected==="Otra"?$('carrier-other').value.trim():selected,guia:$('tracking-number').value.trim()},observacion:$('sale-note').value.trim()||null};
  }
  async function saveQuote(){
    if(!state.cart.size){status("Agrega productos antes de guardar la cotización.",true);return;}
    const button=$('save-quote');button.disabled=true;button.textContent="Guardando…";
    const {data,error}=await db.rpc("pos_guardar_cotizacion",{p_cotizacion:quotePayload(),p_id:null});
    button.disabled=false;button.textContent="Guardar cotización nueva";
    if(error){status(error.code==="PGRST202"?"Falta ejecutar la migración de cotizaciones en Supabase.":`No se pudo guardar la cotización: ${error.message}`,true);return;}
    state.activeQuoteId=Number(data.id);$('update-quote').hidden=true;$('active-quote-label').hidden=false;$('active-quote-label').textContent=`${data.numero} guardada. Si llega otro cliente, “Guardar cotización nueva” creará otra independiente.`;
    status(`Cotización ${data.numero} guardada como nueva. No se descontó inventario.`);
  }
  async function updateQuote(){
    if(!state.activeQuoteId){status("Trae primero una cotización pendiente para actualizarla.",true);return;}
    const button=$('update-quote');button.disabled=true;button.textContent="Actualizando…";
    const {data,error}=await db.rpc("pos_guardar_cotizacion",{p_cotizacion:quotePayload(),p_id:state.activeQuoteId});
    button.disabled=false;button.textContent="Actualizar cotización cargada";
    if(error){status(`No se pudo actualizar la cotización: ${error.message}`,true);return;}
    $('active-quote-label').hidden=false;$('active-quote-label').textContent=`${data.numero} actualizada. Puedes confirmar la venta o guardar una cotización nueva.`;
    status(`Cotización ${data.numero} actualizada. No se descontó inventario.`);
  }
  async function refreshQuotes(){
    const list=$('quotes-list');list.replaceChildren();list.append(Object.assign(document.createElement("p"),{className:"empty",textContent:"Cargando cotizaciones…"}));
    const {data,error}=await db.from("pos_cotizaciones").select("id,numero,estado,cliente,nivel_precio,items,entrega,observacion,subtotal,venta_id,creada_en,actualizada_en").eq("estado","pendiente").order("creada_en",{ascending:false}).limit(200);
    if(error){list.replaceChildren();list.append(Object.assign(document.createElement("p"),{className:"empty",textContent:error.code==="42P01"||error.code==="PGRST205"?"Ejecuta la migración de cotizaciones en Supabase para activar esta sección.":`No se pudieron cargar cotizaciones: ${error.message}`}));return;}
    state.quotes=data||[];renderQuotes();
  }
  function renderQuotes(){
    const list=$('quotes-list'),term=normalizeCustomerName($('quote-search').value);list.replaceChildren();
    const matches=state.quotes.filter(quote=>normalizeCustomerName([quote.numero,quote.cliente?.nombre,quote.cliente?.documento,quote.cliente?.telefono].join(" ")).includes(term));
    if(!matches.length){list.append(Object.assign(document.createElement("p"),{className:"empty",textContent:term?"No hay cotizaciones pendientes que coincidan.":"No hay cotizaciones pendientes."}));return;}
    for(const quote of matches){
      const card=document.createElement("article");card.className="sale-card";const header=document.createElement("div");header.className="sale-summary";
      const title=document.createElement("strong");title.textContent=`${quote.numero} · ${quote.cliente?.nombre||"Cliente sin nombre"}`;
      const count=document.createElement("span");const units=(quote.items||[]).reduce((sum,item)=>sum+(Number(item.cantidad)||0),0);count.textContent=`${units} prendas · ${money(quote.subtotal)}`;
      const date=document.createElement("small");date.textContent=new Date(quote.creada_en).toLocaleString("es-CO");header.append(title,count,date);card.append(header);
      const detail=document.createElement("p");detail.className="hint";detail.textContent=(quote.items||[]).map(item=>`${item.cantidad} × Ref ${item.referencia}${item.color||item.talla?` · ${[item.color,item.talla].filter(Boolean).join(" · ")}`:""}`).join("; ");card.append(detail);
      const actions=document.createElement("div");actions.className="sale-actions";const load=document.createElement("button");load.type="button";load.className="btn btn-primary";load.textContent="Traer a venta";load.addEventListener("click",()=>loadQuote(quote));
      const cancel=document.createElement("button");cancel.type="button";cancel.className="btn btn-secondary";cancel.textContent="Cancelar cotización";cancel.addEventListener("click",()=>cancelQuote(quote));actions.append(load,cancel);card.append(actions);list.append(card);
    }
  }
  function loadQuote(quote){
    const nextCart=new Map(),warnings=[];
    for(const line of quote.items||[]){
      const product=state.products.find(item=>Number(item.id)===Number(line.producto_id));
      const variant=line.variante_id?(state.variants.get(Number(line.producto_id))||[]).find(item=>Number(item.id)===Number(line.variante_id)):null;
      if(!product||(line.variante_id&&!variant)){warnings.push(`Ref ${line.referencia} (${line.color||line.talla||"variante"}) ya no está disponible`);continue;}
      const key=cartKey(product,variant),available=variant?(state.variantStock.get(variant.id)||0):(state.stock.get(product.id)||0),quantity=Math.min(Number(line.cantidad)||0,available);
      if(quantity<Number(line.cantidad))warnings.push(`Ref ${line.referencia}: ajusté la cantidad a ${quantity} por inventario actual`);
      if(quantity>0)nextCart.set(key,{product,variant,quantity,unitPrice:Number(line.precio_unitario)||0,manualPrice:true});
      else warnings.push(`Ref ${line.referencia} no tiene unidades disponibles y no se agregó`);
    }
    if(!nextCart.size){status("No se pudo traer la cotización: sus referencias no tienen existencias disponibles.",true);return;}
    state.cart=nextCart;state.activeQuoteId=Number(quote.id);
    const client=quote.cliente||{};for(const [field,key] of [["customer-name","nombre"],["customer-document","documento"],["customer-phone","telefono"],["customer-city","ciudad"],["customer-neighborhood","barrio"],["customer-address","direccion"]])$(field).value=client[key]||"";
    $('customer-price-level').value=quote.nivel_precio||"";state.matchedCustomerIdentity=client.documento||client.telefono?customerIdentity():null;
    $('customer-match').textContent=client.nombre?"Cliente cargado desde la cotización.":"La cotización no tiene un cliente registrado.";
    $('delivery-type').value=quote.entrega?.tipo||"recoge_cliente";toggleDeliveryFields();const carrier=quote.entrega?.transportadora||"";const known=[...$('carrier-name').options].some(option=>option.value===carrier);$('carrier-name').value=known?carrier:(carrier?"Otra":"");$('carrier-other').value=known?"":carrier;$('tracking-number').value=quote.entrega?.guia||"";
    $('shipping-fee').value="";$('shipping-method').value="efectivo";$('shipping-bank').value="";$('shipping-reference').value="";toggleDeliveryFields();$('sale-note').value=quote.observacion||"";
    $('payment-rows').replaceChildren();addPaymentRow();$('save-quote').textContent="Guardar como cotización nueva";$('update-quote').hidden=false;$('active-quote-label').hidden=false;$('active-quote-label').textContent=`Cotización ${quote.numero} cargada. Usa “Actualizar cotización cargada” para modificarla; “Guardar como cotización nueva” crea otra.`;
    renderCart();renderProducts();$('product-search').focus();document.querySelector('.tab[data-panel="sale-panel"]').click();
    status(warnings.length?`Cotización ${quote.numero} cargada con ajustes: ${warnings.join("; ")}.`:`Cotización ${quote.numero} cargada. Revisa los datos y los pagos antes de confirmar la venta.`,warnings.length>0);
  }
  async function cancelQuote(quote){
    if(!window.confirm(`¿Cancelar la cotización ${quote.numero}?`))return;
    const {error}=await db.rpc("pos_cancelar_cotizacion",{p_cotizacion_id:quote.id});
    if(error){status(`No se pudo cancelar la cotización: ${error.message}`,true);return;}
    if(state.activeQuoteId===Number(quote.id)){state.activeQuoteId=null;$('save-quote').textContent="Guardar cotización nueva";$('update-quote').hidden=true;$('active-quote-label').hidden=true;}
    await refreshQuotes();status(`Cotización ${quote.numero} cancelada.`);
  }
  async function submitSale(){
    const items=[...state.cart.values()].map(item=>({producto_id:item.product.id,variante_id:item.variant?.id||null,cantidad:item.quantity,precio_unitario:item.unitPrice}));
    const payments=paymentData(); if(!items.length){status("Agrega productos al carrito.",true);return;}
    const quoteId=state.activeQuoteId;
    const button=$("complete-sale");button.disabled=true;button.textContent="Guardando venta…";
    const client={nombre:$("customer-name").value.trim(),documento:$("customer-document").value.trim(),telefono:$("customer-phone").value.trim(),ciudad:$("customer-city").value.trim(),barrio:$("customer-neighborhood").value.trim(),direccion:$("customer-address").value.trim()};
    const level=$("customer-price-level").value||null;
    const deliveryType=$("delivery-type").value, selectedCarrier=$("carrier-name").value;
    const shippingFee=deliveryType==="transportadora"?(Number($("shipping-fee").value)||0):0,shippingMethod=$("shipping-method").value;
    const delivery={tipo:deliveryType,transportadora:selectedCarrier==="Otra"?$("carrier-other").value.trim():selectedCarrier,guia:$("tracking-number").value.trim(),envio_valor:shippingFee,envio_medio:shippingMethod,envio_banco:shippingMethod==="transferencia"?$("shipping-bank").value:null,envio_referencia:shippingMethod==="transferencia"?$("shipping-reference").value.trim():null};
    if(["transportadora","domicilio"].includes(deliveryType)&&(!client.ciudad||!client.direccion)){status("Para la entrega, indica ciudad y dirección.",true);button.disabled=false;button.textContent="Confirmar venta";return;}
    if(deliveryType==="transportadora"&&!delivery.transportadora){status("Selecciona o escribe la transportadora.",true);button.disabled=false;button.textContent="Confirmar venta";return;}
    if(shippingFee>0&&shippingMethod==="transferencia"&&(!delivery.envio_banco||!delivery.envio_referencia)){status("Para el pago del envío por transferencia, indica banco y número de comprobante.",true);button.disabled=false;button.textContent="Confirmar venta";return;}
    if(payments.some(payment=>payment.medio==="contra_entrega")&&!['transportadora','domicilio'].includes(deliveryType)){status("El pago contra entrega requiere entrega a domicilio o transportadora.",true);button.disabled=false;button.textContent="Confirmar venta";return;}
    if(payments.some(payment=>payment.medio==="credito")&&(!client.nombre||(!client.documento&&!client.telefono))){status("Para vender a crédito registra el nombre y el documento o teléfono del cliente.",true);button.disabled=false;button.textContent="Confirmar venta";return;}
    let {data,error}=await db.rpc("pos_registrar_venta_detallada",{p_items:items,p_pagos:payments,p_cliente:client,p_nivel_precio:level,p_observacion:$("sale-note").value.trim()||null,p_entrega:delivery});
    let legacySave=false;
    if(error?.code==="PGRST202"&&deliveryType==="recoge_cliente"){
      const legacy=await db.rpc("pos_registrar_venta",{p_items:items,p_pagos:payments,p_cliente:client,p_nivel_precio:level,p_observacion:$("sale-note").value.trim()||null});
      data=legacy.data;error=legacy.error;legacySave=!error;
    }
    button.textContent="Confirmar venta";
    if(error){const detail=error.code==="PGRST202"?"Instala primero la extensión del POS para guardar los datos de entrega y vincular el cliente.":error.message;status(`No se registró la venta: ${detail}`,true);updatePaymentSummary();return;}
    let quoteWarning="";
    if(quoteId){const {error:quoteError}=await db.rpc("pos_marcar_cotizacion_vendida",{p_cotizacion_id:quoteId,p_venta_id:data.id});if(quoteError)quoteWarning=` La venta quedó guardada, pero no pude marcar la cotización como vendida: ${quoteError.message}.`;}
    const lines=[...state.cart.values()].map(item=>({reference:item.product.referencia,name:item.product.nombre,variant:item.variant?{color:item.variant.color,talla:item.variant.talla}:null,quantity:item.quantity,price:item.unitPrice}));
    showReceipt(data.numero,lines,totals()+shippingFee,payments,{client,level,delivery,shipping:{valor:shippingFee,medio:shippingMethod,banco:delivery.envio_banco,referencia:delivery.envio_referencia},creditApplied:Number(data.saldo_aplicado)||0,creditRemaining:Number(data.saldo_favor_restante)||0,change:Math.max(0,[...document.querySelectorAll(".payment-row")].filter(row=>row.querySelector(".payment-kind").value==="efectivo").reduce((sum,row)=>sum+(Number(row.querySelector(".cash-received").value)||0),0)-payments.filter(payment=>payment.medio==="efectivo").reduce((sum,payment)=>sum+payment.valor,0))});
    state.cart.clear();state.activeQuoteId=null;$("save-quote").textContent="Guardar cotización nueva";$("update-quote").hidden=true;$("active-quote-label").hidden=true;$("payment-rows").replaceChildren();addPaymentRow();state.customerLookupRequest++;state.matchedCustomerIdentity=null;$("customer-name").value="";$("customer-document").value="";$("customer-phone").value="";$("customer-city").value="";$("customer-neighborhood").value="";$("customer-address").value="";$("customer-price-level").value="";$("customer-match").textContent="";state.customerCredit=0;$("customer-credit").textContent=`Saldo a favor disponible: ${money(0)}`;$("delivery-type").value="recoge_cliente";$("carrier-name").value="";$("carrier-other").value="";$("tracking-number").value="";$("shipping-fee").value="";$("shipping-method").value="efectivo";$("shipping-bank").value="";$("shipping-reference").value="";toggleDeliveryFields();$("sale-note").value="";
    await refreshAll();if(state.role==="admin")await refreshCash();status((legacySave?`Venta ${data.numero} guardada e inventario actualizado. La extensión para guardar ficha del cliente y entrega aún no está instalada.`:`Venta ${data.numero} guardada. El inventario se actualizó.`)+quoteWarning);
    $("receipt-dialog").showModal();
  }
  function showReceipt(number,lines,total,payments,context={}){
    const box=$("receipt");box.replaceChildren();
    const top=document.createElement("div");top.className="receipt-top";
    const business=document.createElement("header");business.className="receipt-business";
    const logo=document.createElement("img");logo.className="receipt-business-logo";logo.src="img/favicon.png";logo.alt="Logo MarTextiles";
    const businessInfo=document.createElement("div");businessInfo.className="receipt-business-info";
    const h=document.createElement("h2");h.className="receipt-logo";h.textContent="MarTextiles";
    const address=document.createElement("p");address.className="receipt-address";address.textContent="Cra 51 #51-17 · Parque Berrío · Ed. Henrry 501 · Tel: 301 554 7616";
    const socials=document.createElement("p");socials.className="receipt-socials";socials.textContent="Instagram · TikTok · Facebook: Martextiles";
    businessInfo.append(h,address,socials);business.append(logo,businessInfo);
    const doc=document.createElement("div");doc.className="receipt-doc";
    const p=document.createElement("p");p.className="receipt-doc-title";p.textContent="COMPROBANTE INTERNO DE VENTA";
    const num=document.createElement("p");num.className="receipt-doc-number";num.textContent=number;
    const created=document.createElement("p");created.className="receipt-doc-date";created.textContent=new Date(context.createdAt||Date.now()).toLocaleString("es-CO",{dateStyle:"short",timeStyle:"short"});
    doc.append(p,num,created);
    if(context.level){const level=document.createElement("strong");level.className=context.level==="F"?"receipt-unit-sale":"receipt-price-level";level.textContent=context.level==="F"?"VENTA POR UNIDAD · CAT. F":`Cat. precio: ${context.level}`;doc.append(level);}
    top.append(business,doc);box.append(top);
    if(context.cancelled){const cancelled=document.createElement("strong");cancelled.className="receipt-cancelled";cancelled.textContent="VENTA ANULADA · COPIA DE CONSULTA";box.append(cancelled);}
    const hasClient=Boolean(context.client?.nombre),hasAddress=Boolean(context.client?.direccion),hasDelivery=Boolean(context.delivery?.tipo);
    if(hasClient||hasAddress||hasDelivery){
      const meta=document.createElement("section");meta.className="receipt-meta";
      if(hasClient||hasDelivery){
        const row=document.createElement("div");row.className="receipt-meta-row";
        if(hasClient){const customer=document.createElement("p");customer.className="receipt-client";const lbl=document.createElement("strong");lbl.textContent="Cliente: ";customer.append(lbl,`${context.client.nombre}${context.client.documento?` · CC/NIT ${context.client.documento}`:""}`);row.append(customer);}
        if(hasDelivery){const delivery=document.createElement("p");delivery.className="receipt-delivery";const lbl=document.createElement("strong");lbl.textContent="Entrega: ";const txt=context.delivery.tipo==="transportadora"?`Transportadora ${context.delivery.transportadora||""}${context.delivery.guia?` · Guía ${context.delivery.guia}`:""}`.trim():context.delivery.tipo==="domicilio"?"Domicilio":"Recoge el cliente";delivery.append(lbl,txt);row.append(delivery);}
        meta.append(row);
      }
      if(hasAddress){const addr=document.createElement("p");addr.className="receipt-delivery-address";const lbl=document.createElement("strong");lbl.textContent="Dirección: ";addr.append(lbl,`${context.client.direccion}${context.client.barrio?` · ${context.client.barrio}`:""}${context.client.ciudad?` · ${context.client.ciudad}`:""}`);meta.append(addr);}
      box.append(meta);
    }
    const itemsBox=document.createElement("div");itemsBox.className="receipt-items";
    const itemsHead=document.createElement("div");itemsHead.className="receipt-items-head";itemsHead.setAttribute("aria-hidden","true");
    for(const col of ["Cant.","Referencia","V. unit.","Subtotal"]){const span=document.createElement("span");span.textContent=col;itemsHead.append(span);}
    itemsBox.append(itemsHead);
    let totalUnits=0;
    for(const item of lines){
      const qty=Number(item.quantity)||0;totalUnits+=qty;
      const row=document.createElement("div");row.className="receipt-item";
      const main=document.createElement("div");main.className="receipt-item-main";
      const q=document.createElement("span");q.className="receipt-item-qty";q.textContent=String(qty);
      const desc=document.createElement("span");desc.className="receipt-item-desc";desc.textContent=`Ref ${item.reference}${item.variant?` · ${[item.variant.color,item.variant.talla].filter(Boolean).join(" · ")}`:""}`;
      const unit=document.createElement("span");unit.className="receipt-item-unit";unit.textContent=money(item.price);
      const sub=document.createElement("span");sub.className="receipt-item-total";sub.textContent=money(qty*item.price);
      main.append(q,desc,unit);row.append(main,sub);itemsBox.append(row);
    }
    box.append(itemsBox);
    const summary=document.createElement("div");summary.className="receipt-summary";
    const payBox=document.createElement("div");payBox.className="receipt-payments";
    const unitsLine=document.createElement("p");unitsLine.className="receipt-units-total";const unitsLbl=document.createElement("strong");unitsLbl.textContent="Total unidades: ";unitsLine.append(unitsLbl,String(totalUnits));payBox.append(unitsLine);
    const actualPayments=payments.filter(payment=>!['saldo_favor','contra_entrega','credito'].includes(payment.medio));
    for(const payment of actualPayments){const line=document.createElement("p");const lbl=document.createElement("strong");lbl.textContent="Pago: ";line.append(lbl,`${payment.medio}${payment.banco?` · ${payment.banco}`:""}: ${money(payment.valor)}${payment.medio==="transferencia"&&payment.referencia_pago?` · ${payment.referencia_pago}`:""}`);payBox.append(line);}
    const shipping=Number(context.shipping?.valor)||0;
    if(shipping>0){const line=document.createElement("p");const lbl=document.createElement("strong");lbl.textContent="Envío adelantado: ";line.append(lbl,`${money(shipping)} (no reembolsable${context.shipping?.medio?` · ${context.shipping.medio}`:""}${context.shipping?.banco?` · ${context.shipping.banco}`:""}${context.shipping?.referencia?` · ${context.shipping.referencia}`:""})`);payBox.append(line);}
    const codTotal=payments.filter(payment=>payment.medio==="contra_entrega").reduce((sum,payment)=>sum+Number(payment.valor||0),0),codCollected=Number(context.codCollected)||0;
    if(codTotal>0&&codCollected>0){const collected=document.createElement("p");collected.textContent=`Recaudo recibido al entregar: ${money(codCollected)}`;payBox.append(collected);}
    if(context.creditRemaining>0){const line=document.createElement("p");line.textContent=`${context.creditRemainingLabel||"Saldo a favor disponible"}: ${money(context.creditRemaining)}`;payBox.append(line);}
    const totalsBox=document.createElement("div");totalsBox.className="receipt-totals";
    const appliedCredit=Number(context.creditApplied??payments.filter(payment=>payment.medio==="saldo_favor").reduce((sum,payment)=>sum+Number(payment.valor||0),0))||0;
    const totalDue=Math.max(0,Number(total)-appliedCredit);
    if(appliedCredit>0){
      const sum=document.createElement("div");sum.className="receipt-line";
      const label=document.createElement("span");label.textContent="Total compra";
      const value=document.createElement("span");value.textContent=money(total);sum.append(label,value);totalsBox.append(sum);
      const credit=document.createElement("div");credit.className="receipt-line";
      const creditLabel=document.createElement("span");creditLabel.textContent="Saldo a favor aplicado";
      const creditValue=document.createElement("span");creditValue.textContent=`− ${money(appliedCredit)}`;credit.append(creditLabel,creditValue);totalsBox.append(credit);
    }
    const dueLine=document.createElement("div");dueLine.className="receipt-line receipt-grand-total";const dueLabel=document.createElement("strong");dueLabel.textContent="TOTAL A PAGAR";const dueValue=document.createElement("strong");dueValue.textContent=money(totalDue);dueLine.append(dueLabel,dueValue);totalsBox.append(dueLine);
    if(codTotal>0){const line=document.createElement("div");line.className="receipt-line";const pendingLabel=document.createElement("strong");pendingLabel.textContent="Contra entrega";const pendingValue=document.createElement("strong");pendingValue.textContent=money(Math.max(0,codTotal-codCollected));line.append(pendingLabel,pendingValue);totalsBox.append(line);}
    const creditTotal=payments.filter(payment=>payment.medio==="credito").reduce((sum,payment)=>sum+Number(payment.valor||0),0);
    if(creditTotal>0){const line=document.createElement("div");line.className="receipt-line";const pendingLabel=document.createElement("strong");pendingLabel.textContent="Saldo a crédito";const pendingValue=document.createElement("strong");pendingValue.textContent=money(creditTotal);line.append(pendingLabel,pendingValue);totalsBox.append(line);}
    const paidNow=actualPayments.reduce((sum,payment)=>sum+Number(payment.valor||0),0)+shipping,pending=Math.max(0,totalDue-paidNow-codTotal-creditTotal)+Math.max(0,codTotal-codCollected);
    if(pending>0&&codTotal<=0){const line=document.createElement("div");line.className="receipt-line";const pendingLabel=document.createElement("strong");pendingLabel.textContent="PENDIENTE";const pendingValue=document.createElement("strong");pendingValue.textContent=money(pending);line.append(pendingLabel,pendingValue);totalsBox.append(line);}
    if(context.change){const line=document.createElement("div");line.className="receipt-line";const label=document.createElement("strong");label.textContent="Cambio devuelto";const amount=document.createElement("strong");amount.textContent=money(context.change);line.append(label,amount);totalsBox.append(line);}
    summary.append(payBox,totalsBox);box.append(summary);
    const foot=document.createElement("p");foot.className="receipt-foot";foot.textContent="Gracias por tu compra";box.append(foot);applyReceiptSettings();
  }
  async function submitStock(event){event.preventDefault();const id=Number($("stock-product").value),quantity=Number($("stock-quantity").value),variants=state.variants.get(id)||[];if(!id||quantity<1)return;let result;if(variants.length){const variantId=Number($("stock-variant").value);if(!variantId){status("Selecciona el color o la talla que recibiste.",true);return;}result=await db.rpc("pos_registrar_movimiento_variante",{p_producto_id:id,p_variante_id:variantId,p_tipo:"entrada",p_cantidad:quantity,p_nota:$("stock-note").value.trim()||null});}else result=await db.rpc("pos_registrar_entrada",{p_producto_id:id,p_cantidad:quantity,p_nota:$("stock-note").value.trim()||null});const {data,error}=result;if(error){status(`No se pudo registrar la entrada: ${error.message}`,true);return;}$("stock-form").reset();await refreshAll();status(`Entrada registrada para Ref ${data.referencia}${data.color||data.talla?` · ${[data.color,data.talla].filter(Boolean).join(" · ")}`:""}. Existencia: ${data.existencia} unidades.`);}
  async function createReference(event){
    event.preventDefault();const button=$("new-reference-form").querySelector('[type="submit"]');button.disabled=true;button.textContent="Creando referencia…";
    const prices={A:Number($("new-ref-price-a").value),B:Number($("new-ref-price-b").value),C:Number($("new-ref-price-c").value),D:Number($("new-ref-price-d").value),E:Number($("new-ref-price-e").value),F:Number($("new-ref-price-f").value)},mode=$("new-variant-mode").value;
    let variants=[];try{if(mode!=="ninguno")variants=parseVariantLines($("new-variants-input").value,mode);}catch(error){button.disabled=false;button.textContent="Crear referencia y cargar inventario";status(error.message,true);return;}
    const {data,error}=await db.rpc("pos_crear_referencia_con_variantes",{p_referencia:$("new-ref-code").value.trim(),p_nombre:$("new-ref-name").value.trim(),p_categoria:$("new-ref-category").value,p_costo:Number($("new-ref-cost").value),p_cantidad_inicial:mode==="ninguno"?Number($("new-ref-quantity").value):0,p_codigo_barras:$("new-ref-barcode").value.trim()||null,p_precios:prices,p_modo:mode,p_variantes:variants});
    button.disabled=false;button.textContent="Crear referencia y cargar inventario";
    if(error){status(`No se pudo crear la referencia: ${error.message}`,true);return;}
    $("new-reference-form").reset();$("new-ref-quantity").value="0";$("new-ref-quantity").disabled=false;$("new-variant-mode").value="ninguno";$("new-variant-fields").hidden=true;$("new-quantity-field").hidden=false;$("new-reference").open=false;await refreshAll();
    const id=String(data?.producto_id||"");if(id){$("stock-product").value=id;$("config-product").value=id;loadConfigFields();}
    status(`Referencia ${data?.referencia||"nueva"} creada. Inventario inicial: ${Number(data?.existencia)||0} unidades. Agrega fotos y completa la ficha desde Administración cuando quieras.`);
  }
  async function saveConfig(event){event.preventDefault();const id=Number($("config-product").value);if(!id){status("Selecciona una referencia.",true);return;}const prices={A:Number($("edit-price-a").value),B:Number($("edit-price-b").value),C:Number($("edit-price-c").value),D:Number($("edit-price-d").value),E:Number($("edit-price-e").value),F:Number($("edit-price-f").value)};const {error}=await db.rpc("pos_actualizar_referencia",{p_producto_id:id,p_nombre:$("config-name").value.trim(),p_categoria:$("config-category").value,p_codigo_barras:$("barcode").value.trim()||null,p_costo:Number($("unit-cost").value),p_precios:prices});if(error){status(`No se pudieron guardar los cambios: ${error.message}`,true);return;}await refreshAll();$("config-product").value=String(id);loadConfigFields();status("Referencia actualizada. El código se conservó para mantener agrupado su historial.");}
  async function saveVariants(event){event.preventDefault();const id=Number($("variant-product").value),mode=$("variant-mode").value;if(!id){status("Selecciona una referencia.",true);return;}let variants=[];try{if(mode!=="ninguno")variants=parseVariantLines($("variants-input").value,mode);}catch(error){status(error.message,true);return;}const {data,error}=await db.rpc("pos_guardar_variantes",{p_producto_id:id,p_modo:mode,p_variantes:variants,p_motivo:"Configuración y conteo de variantes desde Inventario"});if(error){status(`No se pudieron guardar las variantes: ${error.message}`,true);return;}await refreshAll();$("variant-product").value=String(id);loadVariantEditor();status(`Variantes guardadas para Ref ${data.referencia}. Existencia total: ${data.existencia} unidades.`);}
  async function adjustStock(event){event.preventDefault();const id=Number($("adjust-stock-product").value),count=Number($("adjust-stock-count").value),reason=$("adjust-stock-reason").value.trim(),variants=state.variants.get(id)||[];if(!id||!Number.isInteger(count)||count<0||!reason){status("Selecciona referencia, cantidad contada y motivo.",true);return;}let result;if(variants.length){const variantId=Number($("adjust-stock-variant").value);if(!variantId){status("Selecciona el color o talla que contaste.",true);return;}result=await db.rpc("pos_registrar_movimiento_variante",{p_producto_id:id,p_variante_id:variantId,p_tipo:"ajuste",p_cantidad:count,p_nota:reason});}else result=await db.rpc("pos_ajustar_inventario",{p_producto_id:id,p_existencia_contada:count,p_motivo:reason});const {data,error}=result;if(error){status(`No se pudo ajustar el inventario: ${error.message}`,true);return;}$("adjust-stock-form").reset();await refreshAll();status(`Ajuste guardado para Ref ${data.referencia}${data.color||data.talla?` · ${[data.color,data.talla].filter(Boolean).join(" · ")}`:""}: ${data.diferencia>0?"+":""}${data.diferencia} unidades. Existencia: ${data.existencia}.`);}
  async function retireReference(product){const stock=state.stock.get(product.id)||0;if(stock!==0){status(`No se puede retirar Ref ${product.referencia}: primero deja sus existencias en cero mediante un ajuste con motivo.`,true);return;}if(!window.confirm(`¿Retirar Ref ${product.referencia} del inventario activo? Se conservarán sus ventas e historial.`))return;const {error}=await db.rpc("pos_retirar_referencia",{p_producto_id:product.id});if(error){status(`No se pudo retirar la referencia: ${error.message}`,true);return;}await refreshAll();status(`Ref ${product.referencia} retirada. Su historial se conserva y ya no aparecerá en ventas nuevas.`);}
  function parseCsv(text){
    const firstLine=text.split(/\r?\n/,1)[0]||"";const delimiter=(firstLine.match(/;/g)||[]).length>(firstLine.match(/,/g)||[]).length?";":",";const rows=[];let row=[],cell="",quoted=false;
    for(let i=0;i<text.length;i++){const ch=text[i];if(ch==='"'&&quoted&&text[i+1]==='"'){cell+='"';i++;}else if(ch==='"'){quoted=!quoted;}else if(ch===delimiter&&!quoted){row.push(cell);cell="";}else if((ch==='\n'||ch==='\r')&&!quoted){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(value=>value.trim()))rows.push(row);row=[];cell="";}else cell+=ch;}
    row.push(cell);if(row.some(value=>value.trim()))rows.push(row);return rows;
  }  function toggleDeliveryFields(){const carrier=$("delivery-type").value==="transportadora";$("carrier-field").hidden=!carrier;$("tracking-field").hidden=!carrier;$("carrier-other-field").hidden=!carrier||$("carrier-name").value!=="Otra";$("shipping-prepayment").hidden=!carrier;$("shipping-fee").required=false;const shippingFee=Number($("shipping-fee").value)||0;const transfer=carrier&&shippingFee>0&&$("shipping-method").value==="transferencia";$("shipping-transfer-fields").hidden=!transfer;$("shipping-bank").required=transfer;$("shipping-reference").required=transfer;updatePaymentSummary();}
  function customerIdentity(){return `${$("customer-document").value.trim()}|${$("customer-phone").value.trim()}`;}
  function normalizeCustomerName(value){return String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("es").trim();}
  function hideCustomerSuggestions(){const list=$("customer-name-suggestions");if(!list)return;list.hidden=true;list.replaceChildren();$("customer-name").setAttribute("aria-expanded","false");}
  function renderCustomerSuggestions(customers){
    const list=$("customer-name-suggestions");list.replaceChildren();
    for(const customer of customers){
      const option=document.createElement("button");option.type="button";option.className="customer-name-suggestion";option.setAttribute("role","option");
      const name=document.createElement("strong");name.textContent=customer.nombre||"Cliente sin nombre";
      const details=document.createElement("small");details.textContent=[customer.documento&&`CC/NIT ${customer.documento}`,customer.telefono&&`Tel. ${customer.telefono}`,customer.ciudad].filter(Boolean).join(" · ");
      option.append(name,details);option.addEventListener("pointerdown",event=>event.preventDefault());option.addEventListener("click",()=>selectCustomer(customer));list.append(option);
    }
    list.hidden=!customers.length;$("customer-name").setAttribute("aria-expanded",String(customers.length>0));
  }
  async function searchCustomersByName(){
    const query=$("customer-name").value.trim(),normalized=normalizeCustomerName(query),request=++state.customerSearchRequest;
    if(query.length<2){hideCustomerSuggestions();return;}
    const cached=state.customers.filter(customer=>customer.activo!==false&&normalizeCustomerName(customer.nombre).includes(normalized));
    const result=await db.from("pos_clientes").select("id,nombre,documento,telefono,ciudad,barrio,direccion,nivel_precio,actualizado_en,activo").eq("activo",true).ilike("nombre",`%${query}%`).order("nombre").limit(12);
    if(request!==state.customerSearchRequest||normalizeCustomerName($("customer-name").value)!==normalized)return;
    const combined=[...cached,...(result.error?[]:(result.data||[]))],unique=new Map();
    for(const customer of combined){if(customer.activo===false||!customer.nombre)continue;const key=customer.id??`${customer.documento||""}|${customer.telefono||""}|${normalizeCustomerName(customer.nombre)}`;if(!unique.has(key))unique.set(key,customer);}
    renderCustomerSuggestions([...unique.values()].slice(0,12));
  }
  function selectCustomer(customer){
    state.customerLookupRequest++;state.customerSearchRequest++;clearTimeout(customerNameSearchTimer);hideCustomerSuggestions();
    $("customer-name").value=customer.nombre||"";$("customer-document").value=customer.documento||"";$("customer-phone").value=customer.telefono||"";$("customer-city").value=customer.ciudad||"";$("customer-neighborhood").value=customer.barrio||"";$("customer-address").value=customer.direccion||"";$("customer-price-level").value=customer.nivel_precio||"";
    state.matchedCustomerIdentity=customerIdentity();$("customer-match").textContent="Cliente seleccionado; cargué sus datos guardados.";
    for(const item of state.cart.values())if(!item.manualPrice)item.unitPrice=priceFor(item.product,item.quantity);renderCart();
    if(customer.documento||customer.telefono){const request=++state.customerLookupRequest;refreshCustomerAccount(request);}
  }
  function clearCustomerFields({keepFocusField=null}={}){
    hideCustomerSuggestions();
    for(const id of ["customer-name","customer-document","customer-phone","customer-city","customer-neighborhood","customer-address"]){if(id!==keepFocusField)$(id).value="";}
    $("customer-price-level").value="";$("customer-match").textContent="";state.matchedCustomerIdentity=null;state.customerCredit=0;
    $("customer-credit").textContent=`Saldo a favor disponible: ${money(0)}`;$("customer-account-history").hidden=true;$("customer-account-movements").replaceChildren();
    for(const item of state.cart.values())if(!item.manualPrice)item.unitPrice=priceFor(item.product,item.quantity);renderCart();updatePaymentSummary();
  }
  async function lookupCustomer(){
    const documentNumber=$("customer-document").value.trim(),phone=$("customer-phone").value.trim();if(!documentNumber&&!phone)return;
    const request=++state.customerLookupRequest,identity=`${documentNumber}|${phone}`;
    const isCurrent=()=>request===state.customerLookupRequest;
    const isSameIdentity=()=>identity===customerIdentity();
    const digits=value=>String(value||"").replace(/\D/g,"");const normalizedPhone=value=>{const number=digits(value);return number.length===12&&number.startsWith("57")?number.slice(2):number;};let data=null,lastError=null;
    let customers=await db.from("pos_clientes").select("nombre,documento,telefono,ciudad,barrio,direccion,nivel_precio,actualizado_en,activo").order("actualizado_en",{ascending:false}).limit(1000);
    if(customers.error)customers=await db.from("pos_clientes").select("nombre,documento,telefono,ciudad,barrio,direccion,nivel_precio,actualizado_en").order("actualizado_en",{ascending:false}).limit(1000);
    if(!isCurrent()||!isSameIdentity())return;
    if(!customers.error){const all=customers.data||[];data=(documentNumber&&all.find(customer=>digits(customer.documento)===digits(documentNumber)))||(phone&&all.find(customer=>normalizedPhone(customer.telefono)===normalizedPhone(phone)))||null;}
    else lastError=customers.error;
    if(!data){
      const sales=await db.from("pos_ventas").select("cliente_nombre,cliente_documento,cliente_telefono,cliente_ciudad,nivel_precio,creada_en").order("creada_en",{ascending:false}).limit(1000);
      if(!isCurrent()||!isSameIdentity())return;
      if(!sales.error){lastError=null;const all=sales.data||[];const previous=(documentNumber&&all.find(sale=>digits(sale.cliente_documento)===digits(documentNumber)))||(phone&&all.find(sale=>normalizedPhone(sale.cliente_telefono)===normalizedPhone(phone)));if(previous)data={nombre:previous.cliente_nombre,documento:previous.cliente_documento,telefono:previous.cliente_telefono,ciudad:previous.cliente_ciudad,nivel_precio:previous.nivel_precio};}
      else lastError=sales.error;
    }
    if(!isCurrent()||!isSameIdentity())return;
    if(!data&&lastError){state.customerCredit=0;$("customer-credit").textContent=`Saldo a favor disponible: ${money(0)}`;$("customer-match").textContent=`No pude buscar el cliente: ${lastError.message}`;updatePaymentSummary();return;}
    if(!data){state.customerCredit=0;state.matchedCustomerIdentity=null;$("customer-credit").textContent=`Saldo a favor disponible: ${money(0)}`;$("customer-match").textContent="Cliente nuevo; quedará guardado al registrar la venta.";updatePaymentSummary();return;}
    $("customer-name").value=data.nombre||"";$("customer-document").value=data.documento||documentNumber;$("customer-phone").value=data.telefono||phone;$("customer-city").value=data.ciudad||"";$("customer-neighborhood").value=data.barrio||"";$("customer-address").value=data.direccion||"";$("customer-price-level").value=data.nivel_precio||"";
    state.matchedCustomerIdentity=customerIdentity();
    $("customer-match").textContent="Cliente encontrado; cargué sus datos guardados.";
    await refreshCustomerAccount(request);
    if(!isCurrent())return;
    for(const item of state.cart.values())if(!item.manualPrice)item.unitPrice=priceFor(item.product,item.quantity);renderCart();
  }
  async function refreshCustomerAccount(lookupRequest=state.customerLookupRequest){
    const {data,error}=await db.rpc("pos_obtener_cuenta_cliente",{p_documento:$('customer-document').value.trim()||null,p_telefono:$('customer-phone').value.trim()||null});
    if(lookupRequest!==state.customerLookupRequest)return;
    state.customerCredit=error?0:Number(data?.saldo_favor)||0;
    $("customer-credit").textContent=error?"Saldo a favor: no disponible (instala la migración)":`Saldo a favor disponible: ${money(state.customerCredit)}${Number(data?.saldo_pendiente)>0?` · Debe ${money(data.saldo_pendiente)}`:""}`;
    const history=$('customer-account-history'),list=$('customer-account-movements');list.replaceChildren();
    const movements=data?.movimientos||[];const movementsById=new Map(movements.map(movement=>[Number(movement.id),movement]));const reversedIds=new Set(movements.map(movement=>Number(movement.movimiento_reversado_id)).filter(Boolean));
    let missingAdvanceIds=false;
    for(const movement of movements){const row=document.createElement('p');row.className='account-movement';const restoredBySale=movement.tipo==='abono'&&(movement.nota||'').startsWith('Saldo a favor restaurado por anulación de ');const reversesRestored=movement.tipo==='anulacion_abono'&&(movementsById.get(Number(movement.movimiento_reversado_id))?.nota||'').startsWith('Saldo a favor restaurado por anulación de ');const names={abono:restoredBySale?'Saldo restaurado por factura anulada':'Abono recibido',uso_abono:'Abono aplicado',anulacion_abono:reversesRestored?'Saldo restaurado anulado':'Abono anulado',deuda:'Saldo pendiente',pago_deuda:'Pago de saldo pendiente'};const details=document.createElement('span');details.textContent=`${names[movement.tipo]||movement.tipo}: ${money(movement.monto)}${movement.medio?` · ${movement.medio}`:''}${movement.banco?` · ${movement.banco}`:''}${movement.referencia_pago?` · ${movement.referencia_pago}`:''} · ${new Date(movement.creado_en).toLocaleDateString('es-CO')}`;row.append(details);if(movement.tipo==='abono'&&!restoredBySale&&!reversedIds.has(Number(movement.id))){if(Number(movement.id)>0){const cancel=document.createElement('button');cancel.type='button';cancel.className='btn btn-small btn-danger cancel-advance';cancel.textContent='Anular';cancel.dataset.movementId=String(movement.id);cancel.dataset.amount=String(movement.monto);cancel.dataset.method=movement.medio||'';cancel.addEventListener('click',cancelAdvance);row.append(cancel);}else{missingAdvanceIds=true;}}list.append(row);}
    if(missingAdvanceIds){const hint=document.createElement('p');hint.className='hint';hint.textContent='Para habilitar la anulación, falta actualizar la migración de abonos en Supabase.';list.append(hint);}
    history.hidden=error||!list.childElementCount;
    updatePaymentSummary();
  }
  function openAdvance(){
    $("advance-name").value=$("customer-name").value.trim();$("advance-document").value=$("customer-document").value.trim();$("advance-phone").value=$("customer-phone").value.trim();$("advance-amount").value="";$("advance-method").value="transferencia";$("advance-bank").value="";$("advance-reference").value="";$("advance-note").value="";toggleAdvanceFields();$("advance-dialog").showModal();
  }
  function toggleAdvanceFields(){const show=$("advance-method").value==="transferencia";$('advance-bank-fields').hidden=!show;}
  async function submitAdvance(event){
    event.preventDefault();const button=$("save-advance");button.disabled=true;
    const client={nombre:$('advance-name').value.trim(),documento:$('advance-document').value.trim(),telefono:$('advance-phone').value.trim()};
    const {data,error}=await db.rpc("pos_registrar_abono",{p_cliente:client,p_monto:Number($('advance-amount').value),p_medio:$('advance-method').value,p_banco:$('advance-bank').value||null,p_referencia:$('advance-reference').value.trim()||null,p_nota:$('advance-note').value.trim()||null});
    button.disabled=false;
    if(error){status(`No se pudo registrar el abono: ${error.message}`,true);return;}
    $('customer-name').value=client.nombre;$('customer-document').value=client.documento;$('customer-phone').value=client.telefono;
    $('advance-dialog').close();$('advance-form').reset();await lookupCustomer();status(`Abono registrado. Saldo a favor disponible: ${money(data?.saldo_favor)}.`);
  }
  async function cancelAdvance(event){
    const button=event.currentTarget,id=Number(button.dataset.movementId),amount=Number(button.dataset.amount);if(!Number.isInteger(id)||id<=0){status('Supabase todavía no está devolviendo el identificador del abono. Ejecuta la migración de anulación de abonos y vuelve a buscar el cliente.',true);return;}
    if(!window.confirm(`¿Anular el abono de ${money(amount)}? Se conservará el movimiento en el historial y se ajustará el saldo del cliente${button.dataset.method==='efectivo'?' y la caja':''}.`))return;
    button.disabled=true;const {data,error}=await db.rpc('pos_anular_abono',{p_movimiento_id:id,p_motivo:'Anulación de abono'});button.disabled=false;
    if(error){status(`No se pudo anular el abono: ${error.message}`,true);return;}
    await refreshCustomerAccount();await refreshCash();status(`Abono anulado. Saldo a favor disponible: ${money(data?.saldo_favor)}.`);
  }
  function applyReceiptSettings(){
    const settings=JSON.parse(localStorage.getItem("martextiles-pos-receipt")||"{}");
    const paperSelect=$('receipt-paper'),fontSelect=$('receipt-font');
    if(settings.paper&&[...paperSelect.options].some(opt=>opt.value===settings.paper))paperSelect.value=settings.paper;
    if(settings.font&&[...fontSelect.options].some(opt=>opt.value===settings.font))fontSelect.value=settings.font;
    const paper=paperSelect.value||"half-letter",font=fontSelect.value||"normal";
    const isThermal=paper==="58mm"||paper==="80mm",isHalfLetter=paper==="half-letter"||paper==="half-letter-landscape";
    const widths={"58mm":"58mm","80mm":"80mm","half-letter":"127mm","half-letter-landscape":"204mm",a4:"185mm",letter:"190mm"};
    const pageSizes={"58mm":"58mm auto","80mm":"80mm auto","half-letter":"5.5in 8.5in","half-letter-landscape":"8.5in 5.5in",a4:"A4",letter:"Letter"};
    const pageMargins={"58mm":"0","80mm":"0","half-letter":"6mm","half-letter-landscape":"5mm",a4:"10mm",letter:"10mm"};
    const fontScale=isHalfLetter?{small:"9.5px",normal:"11px",large:"12.5px"}:isThermal?{small:"10.5px",normal:"12.5px",large:"15px"}:{small:"11px",normal:"12.5px",large:"14.5px"};
    const dialog=$('receipt-dialog');
    dialog.style.setProperty("--receipt-width",widths[paper]||"127mm");
    dialog.style.setProperty("--receipt-font-size",fontScale[font]||fontScale.normal);
    dialog.dataset.paper=paper;
    dialog.dataset.layout=isThermal?"thermal":"sheet";
    let printPage=document.getElementById("pos-print-page");if(!printPage){printPage=document.createElement("style");printPage.id="pos-print-page";document.head.append(printPage);}
    printPage.textContent=`@media print{@page{size:${pageSizes[paper]||"5.5in 8.5in"};margin:${pageMargins[paper]||"6mm"}}}`;
  }
  function parseCop(value){
    let clean=String(value??"").replace(/[^0-9,.-]/g,"");if(!clean)return null;
    const comma=clean.lastIndexOf(","),dot=clean.lastIndexOf(".");
    if(comma>=0&&dot>=0){const decimal=comma>dot?comma:dot,tail=clean.length-decimal-1;clean=clean.replace(/[,.]/g,"");if(tail>0)clean=clean.slice(0,-tail)+"."+clean.slice(-tail);}
    else if(comma>=0){const tail=clean.length-comma-1;clean=tail>0&&tail<=2?clean.replace(",","."):clean.replace(/,/g,"");}
    else if(dot>=0){const tail=clean.length-dot-1;clean=tail>0&&tail<=2?clean:clean.replace(/\./g,"");}
    const number=Number(clean);return Number.isFinite(number)&&number>=0?number:null;
  }
  async function importClassPrices(){
    const file=$("price-import-file").files[0];if(!file){status("Selecciona el CSV exportado desde la pestaña BD.",true);return;}
    const rows=parseCsv(await file.text());if(rows.length<2){status("El CSV no contiene filas de referencias.",true);return;}
    const normalizeHeaders=cells=>cells.map(value=>value.trim().replace(/^\uFEFF/,"").toLocaleUpperCase("es"));
    const headerIndex=rows.slice(0,20).findIndex(cells=>{const headers=normalizeHeaders(cells);return headers.some(value=>["REF","REFERENCIA"].includes(value))&&["A","B","C","D","E","F"].every(level=>headers.includes(level));});
    if(headerIndex<0){status("No encuentro una fila con columnas REF (o REFERENCIA), A, B, C, D, E y F en el CSV.",true);return;}
    const headers=normalizeHeaders(rows[headerIndex]);const refIndex=headers.findIndex(value=>["REF","REFERENCIA"].includes(value));
    const data=[];for(const cells of rows.slice(headerIndex+1)){const reference=(cells[refIndex]||"").trim();if(!reference)continue;const row={referencia:reference};for(const level of ["A","B","C","D","E","F"]){const value=parseCop(cells[headers.indexOf(level)]);if(value!==null)row[level]=value;}data.push(row);}
    if(!data.length){status("No encontré precios con referencias válidas en el CSV.",true);return;}
    const button=$("import-prices");button.disabled=true;const {data:result,error}=await db.rpc("pos_importar_precios_clase",{p_precios:data});button.disabled=false;
    if(error){status(`No se importaron los precios: ${error.message}`,true);return;}
    await refreshAll();status(`Precios importados: ${result.precios_importados}. Referencias sin coincidencia: ${result.referencias_no_encontradas}.`);
  }
  function reportTable(title,headers,rows){const section=document.createElement("section");section.className="card report-table-card";const heading=document.createElement("h2");heading.textContent=title;section.append(heading);if(!rows.length){const empty=document.createElement("p");empty.className="hint";empty.textContent="Sin datos para este periodo.";section.append(empty);return section;}const wrap=document.createElement("div");wrap.className="report-table-wrap";const table=document.createElement("table");table.className="report-table";const thead=document.createElement("thead"),headRow=document.createElement("tr");for(const label of headers){const th=document.createElement("th");th.textContent=label;headRow.append(th);}thead.append(headRow);table.append(thead);const tbody=document.createElement("tbody");for(const row of rows){const tr=document.createElement("tr");for(const value of row){const td=document.createElement("td");td.textContent=String(value??"");tr.append(td);}tbody.append(tr);}table.append(tbody);wrap.append(table);section.append(wrap);return section;}
  const EXPENSE_CATEGORY_DEFAULTS = {
    compra_mercancia: { naturaleza: "INVENTARIO", puc: "1435", centro: "BODEGA" },
    arriendo: { naturaleza: "OPEX_FIJO", puc: "5120", centro: "TIENDA" },
    nomina: { naturaleza: "NOMINA", puc: "5105", centro: "TIENDA" },
    seguridad_social: { naturaleza: "NOMINA", puc: "2370", centro: "ADMIN" },
    servicios: { naturaleza: "OPEX_FIJO", puc: "5135", centro: "ADMIN" },
    transporte: { naturaleza: "OPEX_VAR", puc: "5235", centro: "ONLINE" },
    empaques: { naturaleza: "OPEX_VAR", puc: "5295", centro: "BODEGA" },
    comisiones: { naturaleza: "OPEX_VAR", puc: "5295", centro: "ONLINE" },
    impuestos: { naturaleza: "OPEX_FIJO", puc: "5115", centro: "ADMIN" },
    mantenimiento: { naturaleza: "OPEX_VAR", puc: "5145", centro: "TIENDA" },
    compras_menores: { naturaleza: "OPEX_VAR", puc: "5195", centro: "ADMIN" },
    otro: { naturaleza: "OPEX_VAR", puc: "5195", centro: "ADMIN" }
  };
  const NATURE_DEFAULTS = {
    INVENTARIO: { puc: "1435", centro: "BODEGA" },
    OPEX_FIJO: { puc: "5135", centro: "ADMIN" },
    OPEX_VAR: { puc: "5235", centro: "ONLINE" },
    NOMINA: { puc: "5105", centro: "TIENDA" },
    BALANCE: { puc: "1305", centro: "ADMIN" }
  };
  const SUPPORT_THRESHOLD = 200000;

  function toColombiaDate(value) {
    if (!value) return "";
    const str = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
    const d = new Date(str);
    if (Number.isNaN(d.getTime())) return str.slice(0, 10);
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Bogota",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(d);
    const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
    return `${map.year}-${map.month}-${map.day}`;
  }

  function inferExpenseAccounting(item) {
    const fallback = EXPENSE_CATEGORY_DEFAULTS[item.categoria] || EXPENSE_CATEGORY_DEFAULTS.otro;
    const soporteTexto = String(item.numero_soporte || "").trim();
    const soporteVacio = !soporteTexto || /^(no\s*hay|sin\s*soporte|n\/?a|ninguno|pendiente|-+|\.+)$/i.test(soporteTexto);
    const inferredSupport = soporteVacio
      ? "PENDIENTE"
      : /^(fe|fve|fv|fac|sett|fc)\s*[-#]?\s*\d/i.test(soporteTexto)
        ? "FE"
        : /(cuenta\s+de\s+cobro|\bcc\b)/i.test(soporteTexto)
          ? "CUENTA_COBRO"
          : "COMPROBANTE";
    return {
      fecha_contable: item.fecha_contable || item.fecha || "",
      naturaleza_reporte: item.naturaleza_reporte || fallback.naturaleza,
      cuenta_puc: item.cuenta_puc || fallback.puc,
      centro_costo: item.centro_costo || fallback.centro,
      estado_soporte: item.estado_soporte || inferredSupport,
      id_referencia: item.id_referencia || `GASTO-${item.id}`
    };
  }

  function treasuryAccount(medio, banco) {
    const cleanBank = String(banco || "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "").toUpperCase();
    if (medio === "efectivo") return "CAJA_GENERAL";
    if (medio === "transferencia") return cleanBank ? `BANCO_${cleanBank}` : "BANCOS";
    if (medio === "tarjeta") return "DATAFONO_BANCOS";
    if (medio === "contra_entrega") return "CARTERA_CONTRA_ENTREGA";
    if (medio === "credito") return "CARTERA_CREDITO";
    if (medio === "saldo_favor") return "ANTICIPO_CLIENTES";
    return "TESORERIA_OTROS";
  }

  function treasuryPuc(medio) {
    if (medio === "efectivo") return "1105";
    if (medio === "contra_entrega" || medio === "credito") return "1305";
    if (medio === "saldo_favor") return "2805";
    return "1110";
  }

  function computeLocalBalanceFallback() {
    let codPending = 0, codCount = 0, creditPending = 0, creditCount = 0;
    for (const sale of state.sales || []) {
      if (sale.estado === "anulada") continue;
      const due = saleReceivables(sale);
      if (due.codPending > 0) { codPending += due.codPending; codCount++; }
      if (due.creditPending > 0) { creditPending += due.creditPending; creditCount++; }
    }
    return {
      contra_entrega_pendiente: codPending,
      ventas_contra_entrega_pendientes: codCount,
      creditos_pendientes: creditPending,
      ventas_credito_pendientes: creditCount,
      cartera_total_pendiente: codPending + creditPending,
      saldos_favor_clientes: null,
      clientes_con_saldo_favor: 0,
      fromFallback: true
    };
  }

  function renderReport(report){
    state.report=report;$("export-report").disabled=false;
    $("report-period").textContent=`Periodo: ${report.desde} a ${report.hasta}. Las ventas anuladas se excluyen de ventas netas y utilidad.${state.expensesError?" Falta ejecutar la migración de gastos/contabilidad para incluir egresos.":!state.expensesAccountingReady?" Ejecuta supabase-migration-pos-contabilidad-gastos.sql para activar clasificación PUC y cartera completa.":""}`;
    const refs=report.referencias||[],best=[...refs].filter(item=>Number(item.unidades_net)>0).sort((a,b)=>Number(b.unidades_net)-Number(a.unidades_net))[0];

    const normalizedExpenses = state.expenses.map(item => ({ ...item, ...inferExpenseAccounting(item) }));
    const sumByNature = nat => normalizedExpenses.filter(i => i.naturaleza_reporte === nat).reduce((s, i) => s + Number(i.monto || 0), 0);
    const opexFijo = sumByNature("OPEX_FIJO");
    const opexVar = sumByNature("OPEX_VAR");
    const nomina = sumByNature("NOMINA");
    const comprasInventario = sumByNature("INVENTARIO");
    const movBalance = sumByNature("BALANCE");
    const totalOpex = opexFijo + opexVar + nomina;
    const utilidadBruta = Number(report.utilidad_bruta || 0);
    const resultadoOperativo = utilidadBruta - totalOpex;

    const pendingSupportItems = normalizedExpenses.filter(i => i.estado_soporte === "PENDIENTE");
    const pendingSupportTotal = pendingSupportItems.reduce((s, i) => s + Number(i.monto || 0), 0);
    const highPendingCount = pendingSupportItems.filter(i => Number(i.monto || 0) > SUPPORT_THRESHOLD).length;
    const balance = state.balanceSummary || computeLocalBalanceFallback();

    const summary=$("report-summary");summary.replaceChildren();
    const addSectionTitle = text => {
      const h = document.createElement("div");
      h.className = "report-section-title";
      h.textContent = text;
      summary.append(h);
    };
    const addMetrics = list => {
      for (const [label, value, extraClass] of list) {
        const card = document.createElement("div");
        card.className = `metric${extraClass ? ` ${extraClass}` : ""}`;
        const span = document.createElement("span"), strong = document.createElement("strong");
        span.textContent = label; strong.textContent = String(value);
        card.append(span, strong);
        summary.append(card);
      }
    };

    addSectionTitle("Estado de Resultados (P&G del periodo)");
    addMetrics([
      ["Ventas registradas / anuladas", `${report.ventas} / ${report.anuladas}`],
      ["Venta bruta", money(report.venta_bruta)],
      ["Devoluciones (4175)", money(report.devoluciones)],
      ["Ventas netas", money(report.venta_neta), "metric-highlight"],
      ["Costo de mercancía vendida (CMV)", money(report.costo_mercancia)],
      ["Utilidad bruta", `${money(utilidadBruta)} (${Number(report.margen_porcentaje||0).toLocaleString("es-CO")} %)`, "metric-highlight"],
      ["OPEX fijo", state.expensesError ? "Migración pendiente" : money(opexFijo)],
      ["OPEX variable", state.expensesError ? "Migración pendiente" : money(opexVar)],
      ["Nómina y seguridad social", state.expensesError ? "Migración pendiente" : money(nomina)],
      ["Resultado operativo (P&G)", state.expensesError ? "Migración pendiente" : money(resultadoOperativo), "metric-highlight"],
      ["Unidades netas / Ticket prom.", `${report.unidades_net} unds. · ${money(report.ticket_promedio)}`],
      ["Referencia más vendida", best ? `Ref ${best.referencia} · ${best.unidades_net} unds.` : "Sin ventas"]
    ]);

    addSectionTitle("Balance, Inventario y Cartera (Informativo — fuera del P&G)");
    addMetrics([
      ["Compras de inventario (1435)", state.expensesError ? "Migración pendiente" : money(comprasInventario), "metric-balance"],
      ["Inventario actual a costo (1435)", `${report.inventario_actual?.unidades||0} unid. · ${money(report.inventario_actual?.valor_costo)}`, "metric-balance"],
      ["Créditos pendientes (1305)", `${money(balance.creditos_pendientes)} (${balance.ventas_credito_pendientes || 0} ventas)`, "metric-balance"],
      ["Contra entregas pendientes (1305)", `${money(balance.contra_entrega_pendiente)} (${balance.ventas_contra_entrega_pendientes || 0} ventas)`, "metric-balance"],
      ["Saldos a favor clientes (2805)", balance.saldos_favor_clientes === null ? "Ejecutar migración SQL" : `${money(balance.saldos_favor_clientes)} (${balance.clientes_con_saldo_favor || 0} clientes)`, "metric-balance"],
      ["Otros movimientos de balance", state.expensesError ? "Migración pendiente" : money(movBalance), "metric-balance"],
      ["Soportes PENDIENTES", state.expensesError ? "Migración pendiente" : `${pendingSupportItems.length} mov. · ${money(pendingSupportTotal)}${highPendingCount ? ` (${highPendingCount} > $200k)` : ""}`, pendingSupportItems.length ? "metric-warn" : "metric-balance"]
    ]);

    const breakdown=$("report-breakdown");breakdown.replaceChildren();
    const products=refs.map(item=>[item.referencia,`${item.nombre||""}${item.categoria?` · ${item.categoria}`:""}`,item.unidades_vendidas, item.unidades_net,money(item.venta_neta),money(item.costo),money(item.utilidad_bruta),`${Number(item.venta_neta)>0?(Number(item.utilidad_bruta)/Number(item.venta_neta)*100).toLocaleString("es-CO",{maximumFractionDigits:1}):"0"} %`]);
    breakdown.append(reportTable("Desempeño por referencia",["Referencia","Producto","Unidades","Unid. netas","Venta neta","Costo","Utilidad bruta","Margen"],products));
    breakdown.append(reportTable("Referencias menos vendidas (con ventas)",["Referencia","Producto","Unidades netas","Venta neta","Utilidad bruta"],[...refs].filter(item=>Number(item.unidades_net)>0).sort((a,b)=>Number(a.unidades_net)-Number(b.unidades_net)).map(item=>[item.referencia,item.nombre,item.unidades_net,money(item.venta_neta),money(item.utilidad_bruta)])));
    breakdown.append(reportTable("Referencias sin ventas netas",["Referencia","Producto","Categoría","Existencia"],(report.sin_ventas||[]).map(item=>[item.referencia,item.nombre,item.categoria,item.existencia])));
    breakdown.append(reportTable("Medios de pago",["Medio","Valor registrado","Registros"],(report.medios_pago||[]).map(item=>[item.medio==="contra_entrega"?"Contra entrega · pendiente de recaudo":item.medio,money(item.total),item.transacciones])));
    breakdown.append(reportTable("Clientes principales",["Cliente","Documento","Ventas","Venta neta"],(report.clientes||[]).map(item=>[item.cliente,item.documento,item.ventas,money(item.total)])));
    breakdown.append(reportTable("Ventas por día",["Fecha","Ventas","Venta neta","Unidades"],(report.por_dia||[]).map(item=>[item.fecha,item.ventas,money(item.venta_neta),item.unidades])));
    breakdown.append(reportTable("Gastos y compras registrados",["Fecha contable","Naturaleza","PUC","Centro","Categoría","Concepto","Proveedor","Soporte","Medio","Valor"],normalizedExpenses.map(item=>[item.fecha_contable,item.naturaleza_reporte,item.cuenta_puc,item.centro_costo,item.categoria,item.concepto,item.tercero||"",`${item.estado_soporte}${item.numero_soporte?` · ${item.numero_soporte}`:""}`,item.medio,money(item.monto)])));
    renderExpenseList();
  }

  function renderExpenseList(){
    const list=$("expense-list");list.replaceChildren();
    if(state.expensesError){const hint=document.createElement("p");hint.className="hint";hint.textContent="Ejecuta la migración contable en Supabase para activar el registro de gastos y compras.";list.append(hint);return;}
    if(!state.expenses.length){const hint=document.createElement("p");hint.className="hint";hint.textContent="No hay gastos ni compras pagadas en este periodo.";list.append(hint);return;}
    for(const rawItem of state.expenses){
      const item = { ...rawItem, ...inferExpenseAccounting(rawItem) };
      const card=document.createElement("article");card.className="sale-card";
      const row=document.createElement("div");row.className="sale-summary";
      const title=document.createElement("strong");title.textContent=`${item.fecha_contable} · ${item.concepto}`;
      const amount=document.createElement("strong");amount.textContent=money(item.monto);
      const category=document.createElement("small");category.textContent=`${item.categoria}${item.tercero?` · ${item.tercero}`:""}${item.documento_tercero?` (${item.documento_tercero})`:""}`;
      const method=document.createElement("small");method.textContent=`${item.medio}${item.banco?` · ${item.banco}`:""}${item.numero_soporte?` · ${item.numero_soporte}`:""}`;
      row.append(title,amount,category,method);card.append(row);

      const badges=document.createElement("div");badges.className="expense-badges";
      const natBadge=document.createElement("span");natBadge.className=`expense-badge nature-${item.naturaleza_reporte}`;natBadge.textContent=item.naturaleza_reporte;
      const pucBadge=document.createElement("span");pucBadge.className="expense-badge";pucBadge.textContent=`PUC ${item.cuenta_puc}`;
      const ccBadge=document.createElement("span");ccBadge.className="expense-badge";ccBadge.textContent=item.centro_costo;
      const isHighPending = item.estado_soporte === "PENDIENTE" && Number(item.monto || 0) > SUPPORT_THRESHOLD;
      const supBadge=document.createElement("span");supBadge.className=`expense-badge support-${isHighPending ? "PENDIENTE-HIGH" : item.estado_soporte}`;
      supBadge.textContent=isHighPending ? "Soporte PENDIENTE (> $200k)" : `Soporte: ${item.estado_soporte}`;
      badges.append(natBadge,pucBadge,ccBadge,supBadge);
      if(item.id_referencia){const refBadge=document.createElement("span");refBadge.className="expense-badge";refBadge.textContent=`Ref: ${item.id_referencia}`;badges.append(refBadge);}
      card.append(badges);

      if(item.nota){const note=document.createElement("p");note.textContent=item.nota;card.append(note);}
      const actions=document.createElement('div');actions.className='sale-actions';
      const edit=document.createElement('button');edit.type='button';edit.className='btn btn-secondary btn-small';edit.textContent='Modificar movimiento';
      edit.addEventListener('click',()=>startExpenseEdit(item));
      actions.append(edit);card.append(actions);list.append(card);
    }
  }

  function updateExpenseSupportWarning(){
    const box=$("expense-support-warning");if(!box)return;
    const statusVal=$("expense-support-status")?.value||"";
    const amount=Number($("expense-amount")?.value)||0;
    const doc=($("expense-third-party-document")?.value||"").trim();
    if(statusVal==="PENDIENTE" && amount>SUPPORT_THRESHOLD){
      box.hidden=false;box.classList.add("is-high");
      box.textContent=`Advertencia contable: este movimiento supera ${money(SUPPORT_THRESHOLD)} y tiene estado de soporte PENDIENTE. Puedes guardarlo ahora, pero solicita factura electrónica (FE) o cuenta de cobro para soportar el gasto/compra ante el contador.`;
      return;
    }
    if(statusVal==="PENDIENTE"){
      box.hidden=false;box.classList.remove("is-high");
      box.textContent=`Soporte marcado como PENDIENTE.${!doc?" Recuerda completar también el documento/NIT del proveedor cuando lo tengas.":""} Podrás editar este registro cuando llegue el soporte definitivo.`;
      return;
    }
    box.hidden=true;box.classList.remove("is-high");box.textContent="";
  }

  function applyExpenseCategoryDefaults({ force = false } = {}){
    const cat=$("expense-category")?.value||"";
    const preset=EXPENSE_CATEGORY_DEFAULTS[cat];
    if(!preset)return;
    if(force || !$("expense-nature").dataset.userEdited){$("expense-nature").value=preset.naturaleza;}
    if(force || !$("expense-puc").dataset.userEdited){$("expense-puc").value=preset.puc;}
    if(force || !$("expense-cost-center").dataset.userEdited){$("expense-cost-center").value=preset.centro;}
  }

  function applyExpenseNatureDefaults(){
    const nat=$("expense-nature")?.value||"";
    const preset=NATURE_DEFAULTS[nat];
    if(!preset)return;
    if(!$("expense-puc").dataset.userEdited){$("expense-puc").value=preset.puc;}
    if(!$("expense-cost-center").dataset.userEdited){$("expense-cost-center").value=preset.centro;}
  }

  function toggleExpensePaymentFields(){const transfer=$("expense-method").value==="transferencia";$("expense-transfer-fields").hidden=!transfer;$("expense-bank").required=transfer;$("expense-payment-reference").required=transfer;}
  function resetExpenseEditor(){
    state.editingExpenseId=null;$('expense-form').reset();$('expense-method').disabled=false;
    $('expense-edit-hint').hidden=true;$('cancel-expense-edit').hidden=true;
    $('save-expense').textContent='Registrar movimiento pagado';
    delete $('expense-nature').dataset.userEdited;delete $('expense-puc').dataset.userEdited;delete $('expense-cost-center').dataset.userEdited;
    const today=new Date();$('expense-date').value=`${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
    toggleExpensePaymentFields();updateExpenseSupportWarning();
  }
  function startExpenseEdit(rawItem){
    const item = { ...rawItem, ...inferExpenseAccounting(rawItem) };
    state.editingExpenseId=item.id;
    $('expense-date').value=item.fecha_contable||item.fecha;
    $('expense-category').value=item.categoria;
    $('expense-nature').value=item.naturaleza_reporte;
    $('expense-puc').value=item.cuenta_puc;
    $('expense-cost-center').value=item.centro_costo;
    $('expense-nature').dataset.userEdited="true";
    $('expense-puc').dataset.userEdited="true";
    $('expense-cost-center').dataset.userEdited="true";
    $('expense-concept').value=item.concepto;
    $('expense-amount').value=String(item.monto);
    $('expense-third-party').value=item.tercero||'';
    $('expense-third-party-document').value=item.documento_tercero||'';
    $('expense-support-status').value=item.estado_soporte||'PENDIENTE';
    $('expense-support').value=item.numero_soporte||'';
    $('expense-reference-id').value=item.id_referencia||'';
    $('expense-method').value=item.medio;$('expense-method').disabled=true;
    $('expense-bank').value=item.banco||'';$('expense-payment-reference').value=item.referencia_pago||'';
    $('expense-note').value=item.nota||'';
    $('expense-edit-hint').hidden=false;$('cancel-expense-edit').hidden=false;
    $('save-expense').textContent='Guardar cambios';
    toggleExpensePaymentFields();updateExpenseSupportWarning();
    $('expense-form').scrollIntoView({behavior:'smooth',block:'center'});$('expense-date').focus();
  }
  async function saveExpense(event){
    event.preventDefault();
    const button=$("save-expense");button.disabled=true;
    const editing=state.editingExpenseId!==null;
    const fechaContable=$('expense-date').value;
    const baseFields={
      p_fecha:fechaContable,
      p_categoria:$('expense-category').value,
      p_concepto:$('expense-concept').value.trim(),
      p_monto:Number($('expense-amount').value),
      p_tercero:$('expense-third-party').value.trim()||null,
      p_documento_tercero:$('expense-third-party-document').value.trim()||null,
      p_numero_soporte:$('expense-support').value.trim()||null,
      p_banco:$('expense-method').value==='transferencia'?$('expense-bank').value.trim():null,
      p_referencia_pago:$('expense-method').value==='transferencia'?$('expense-payment-reference').value.trim():null,
      p_nota:$('expense-note').value.trim()||null
    };
    const accountingFields={
      p_naturaleza_reporte:$('expense-nature').value,
      p_cuenta_puc:$('expense-puc').value.trim(),
      p_centro_costo:$('expense-cost-center').value,
      p_estado_soporte:$('expense-support-status').value,
      p_id_referencia:$('expense-reference-id').value.trim()||null,
      p_fecha_contable:fechaContable
    };
    let result = editing
      ? await db.rpc('pos_actualizar_gasto',{p_id:state.editingExpenseId,...baseFields,...accountingFields})
      : await db.rpc('pos_registrar_gasto',{...baseFields,...accountingFields,p_medio:$('expense-method').value});
    if(result.error && result.error.code==='PGRST202'){
      // Fallback a firma anterior si aún no se ejecutó supabase-migration-pos-contabilidad-gastos.sql
      result = editing
        ? await db.rpc('pos_actualizar_gasto',{p_id:state.editingExpenseId,...baseFields})
        : await db.rpc('pos_registrar_gasto',{...baseFields,p_medio:$('expense-method').value});
    }
    const {data,error}=result;
    button.disabled=false;
    if(error){status(`No se pudo ${editing?'modificar':'registrar'} el movimiento: ${error.message}${error.code==='PGRST202'?'. Ejecuta supabase-migration-pos-contabilidad-gastos.sql en Supabase.':''}`,true);return;}
    const wasHighPending = accountingFields.p_estado_soporte==='PENDIENTE' && baseFields.p_monto>SUPPORT_THRESHOLD;
    resetExpenseEditor();await refreshCash();await runReport();
    status((editing?'Movimiento actualizado. El registro de caja vinculado también quedó actualizado.':`Movimiento de ${money(data?.monto)} registrado (${accountingFields.p_naturaleza_reporte} · PUC ${accountingFields.p_cuenta_puc}).`)+(wasHighPending?' Recuerda adjuntar el soporte definitivo cuando lo recibas.':''));
  }

  async function runReport(){
    const from=$("report-from").value,to=$("report-to").value;
    if(!from||!to||to<from){status("Selecciona un rango de fechas válido.",true);return;}
    $("run-report").disabled=true;status("Generando reporte del periodo…");
    const {data,error}=await db.rpc("pos_reporte_ventas",{p_desde:from,p_hasta:to});
    $("run-report").disabled=false;
    if(error){status(`No se pudo generar el reporte: ${error.message}. Comprueba que ejecutaste la migración de reportes en Supabase.`,true);return;}

    let expenses = await db.from("pos_gastos")
      .select("id,fecha,fecha_contable,categoria,naturaleza_reporte,cuenta_puc,centro_costo,estado_soporte,id_referencia,concepto,tercero,documento_tercero,numero_soporte,monto,medio,banco,referencia_pago,nota,creado_en")
      .gte("fecha_contable",from).lte("fecha_contable",to)
      .order("fecha_contable",{ascending:false});
    if(expenses.error && (expenses.error.code==="42703" || String(expenses.error.message||"").includes("fecha_contable"))){
      state.expensesAccountingReady=false;
      expenses = await db.from("pos_gastos")
        .select("id,fecha,categoria,concepto,tercero,documento_tercero,numero_soporte,monto,medio,banco,referencia_pago,nota,creado_en")
        .gte("fecha",from).lte("fecha",to)
        .order("fecha",{ascending:false});
    } else {
      state.expensesAccountingReady=!expenses.error;
    }
    state.expensesError=expenses.error?.message||null;
    state.expenses=expenses.error?[]:expenses.data||[];

    const balanceRes = await db.rpc("pos_resumen_cartera_balance");
    state.balanceSummary = balanceRes.error ? null : balanceRes.data;

    renderReport(data||{});status("");
  }

  async function exportAccountantPackage(){
    const from=$("report-from").value,to=$("report-to").value;
    if(!from||!to||to<from){status("Selecciona un rango de fechas válido.",true);return;}
    if(!state.report||state.report.desde!==from||state.report.hasta!==to){await runReport();if(!state.report||state.report.desde!==from||state.report.hasta!==to)return;}
    const button=$("export-accountant");button.disabled=true;status("Preparando asientos en partida doble para el contador…");
    const next=new Date(`${to}T00:00:00-05:00`);next.setUTCDate(next.getUTCDate()+1);
    const lower=`${from}T00:00:00-05:00`,upper=next.toISOString();
    async function fetchAll(queryFactory){
      const rows=[];
      for(let start=0;;start+=1000){
        const result=await queryFactory().range(start,start+999);
        if(result.error)throw result.error;
        rows.push(...(result.data||[]));
        if((result.data||[]).length<1000)break;
      }
      return rows;
    }
    const timeRange=(table,columns,dateField)=>()=>db.from(table).select(columns).gte(dateField,lower).lt(dateField,upper).order(dateField,{ascending:true});
    const fetchExpenses = async () => {
      try {
        return await fetchAll(()=>db.from("pos_gastos")
          .select("id,fecha,fecha_contable,categoria,naturaleza_reporte,cuenta_puc,centro_costo,estado_soporte,id_referencia,concepto,tercero,documento_tercero,numero_soporte,monto,medio,banco,referencia_pago,nota,creado_en,caja_movimiento_id")
          .gte("fecha_contable",from).lte("fecha_contable",to).order("fecha_contable",{ascending:true}));
      } catch (err) {
        if (err?.code === "42703" || String(err?.message || "").includes("fecha_contable")) {
          return await fetchAll(()=>db.from("pos_gastos")
            .select("id,fecha,categoria,concepto,tercero,documento_tercero,numero_soporte,monto,medio,banco,referencia_pago,nota,creado_en,caja_movimiento_id")
            .gte("fecha",from).lte("fecha",to).order("fecha",{ascending:true}));
        }
        throw err;
      }
    };
    const tasks=[
      fetchAll(timeRange("pos_ventas","id,numero,estado,cliente_nombre,cliente_documento,tipo_entrega,total,envio_cobrado,envio_medio,envio_banco,envio_referencia,creada_en,anulada_en,motivo_anulacion,nota_anulacion,inventario_reintegrado,efectivo_reembolsado,pos_venta_items(*),pos_pagos(*)","creada_en")),
      fetchAll(timeRange("pos_devoluciones","id,venta_id,valor,motivo,nota,creada_en,pos_devolucion_items(venta_item_id,cantidad,reintegrar_inventario,valor_linea)","creada_en")),
      fetchAll(timeRange("pos_movimientos_caja","id,caja_id,tipo,direccion,monto,venta_id,gasto_id,nota,creado_en","creado_en")),
      fetchAll(timeRange("pos_movimientos_cuenta_cliente","id,cliente_id,tipo,monto,medio,banco,referencia_pago,venta_id,movimiento_reversado_id,nota,creado_en","creado_en")),
      fetchExpenses(),
      fetchAll(timeRange("pos_recaudos_contra_entrega","id,venta_id,monto,medio,banco,referencia,creado_en,pos_ventas(id,numero,cliente_nombre,cliente_documento)","creado_en")).catch(()=>[]),
      fetchAll(timeRange("pos_recaudos_credito","id,venta_id,monto,medio,banco,referencia,creado_en,pos_ventas(id,numero,cliente_nombre,cliente_documento,tipo_entrega)","creado_en")).catch(()=>[])
    ];
    let datasets;
    try{datasets=await Promise.all(tasks);}catch(error){
      // Fallback si pos_movimientos_cuenta_cliente no tiene movimiento_reversado_id
      try{
        datasets=await Promise.all([
          tasks[0],tasks[1],tasks[2],
          fetchAll(timeRange("pos_movimientos_cuenta_cliente","id,cliente_id,tipo,monto,medio,banco,referencia_pago,venta_id,nota,creado_en","creado_en")),
          fetchExpenses(),
          tasks[5],tasks[6]
        ]);
      }catch(innerError){
        button.disabled=false;
        status(`No se pudo armar el archivo: ${innerError.message}. Confirma que ejecutaste las migraciones contables en Supabase.`,true);
        return;
      }
    }
    const [sales,returns,cash,accounts,expenses,codCollections,creditCollections]=datasets;
    const columns=["id_movimiento","fecha_contable","tipo_doc","tercero_nombre","tercero_id","cuenta_puc","naturaleza_reporte","centro_costo","cuenta_tesoreria","debito","credito","estado_soporte","id_referencia"];
    const rows=[columns];
    let totalDebito=0,totalCredito=0;
    const fmtNum = n => { const v = Math.round((Number(n) || 0) * 100) / 100; return v ? String(v) : "0"; };
    const pushLine = entry => {
      const deb = Math.round((Number(entry.debito) || 0) * 100) / 100;
      const cred = Math.round((Number(entry.credito) || 0) * 100) / 100;
      if (deb === 0 && cred === 0) return;
      totalDebito += deb;
      totalCredito += cred;
      rows.push([
        entry.id_movimiento || "",
        entry.fecha_contable || "",
        entry.tipo_doc || "",
        entry.tercero_nombre || "",
        entry.tercero_id || "",
        entry.cuenta_puc || "",
        entry.naturaleza_reporte || "",
        entry.centro_costo || "ADMIN",
        entry.cuenta_tesoreria || "NO_APLICA",
        fmtNum(deb),
        fmtNum(cred),
        entry.estado_soporte || "COMPROBANTE",
        entry.id_referencia || ""
      ]);
    };

    const saleById = new Map(sales.map(s => [s.id, s]));
    const saleItemById = new Map();
    for (const s of sales) for (const it of s.pos_venta_items || []) saleItemById.set(it.id, it);
    const customers = new Map(state.customers.map(c => [c.id, c]));

    // 1. VENTAS + CMV + ANULACIONES (conservando la venta original y referenciando id_referencia)
    for (const sale of sales) {
      const saleDoc = sale.numero || `V-${sale.id}`;
      const saleDate = toColombiaDate(sale.creada_en);
      const costCenter = sale.tipo_entrega && sale.tipo_entrega !== "recoge_cliente" ? "ONLINE" : "TIENDA";
      const party = sale.cliente_nombre || "Clientes varios";
      const partyId = sale.cliente_documento || "";
      const shipping = Number(sale.envio_cobrado) || 0;
      const payments = (sale.pos_pagos || []).filter(p => Number(p.valor) > 0);
      let paySeq = 0;
      let totalPayDebits = 0;

      for (const pay of payments) {
        paySeq++;
        const val = Number(pay.valor) || 0;
        totalPayDebits += val;
        pushLine({
          id_movimiento: `VTA-${sale.id}-P${paySeq}`,
          fecha_contable: saleDate,
          tipo_doc: "VENTA",
          tercero_nombre: party,
          tercero_id: partyId,
          cuenta_puc: treasuryPuc(pay.medio),
          naturaleza_reporte: "BALANCE",
          centro_costo: costCenter,
          cuenta_tesoreria: treasuryAccount(pay.medio, pay.banco),
          debito: val,
          credito: 0,
          estado_soporte: "COMPROBANTE",
          id_referencia: saleDoc
        });
      }
      if (shipping > 0) {
        totalPayDebits += shipping;
        pushLine({
          id_movimiento: `VTA-${sale.id}-ENV-D`,
          fecha_contable: saleDate,
          tipo_doc: "VENTA",
          tercero_nombre: party,
          tercero_id: partyId,
          cuenta_puc: treasuryPuc(sale.envio_medio || "efectivo"),
          naturaleza_reporte: "BALANCE",
          centro_costo: "ONLINE",
          cuenta_tesoreria: treasuryAccount(sale.envio_medio || "efectivo", sale.envio_banco),
          debito: shipping,
          credito: 0,
          estado_soporte: "COMPROBANTE",
          id_referencia: saleDoc
        });
      }
      const saleTotal = Number(sale.total) || totalPayDebits;
      if (saleTotal > totalPayDebits) {
        const diff = saleTotal - totalPayDebits;
        totalPayDebits += diff;
        pushLine({
          id_movimiento: `VTA-${sale.id}-CAR-D`,
          fecha_contable: saleDate,
          tipo_doc: "VENTA",
          tercero_nombre: party,
          tercero_id: partyId,
          cuenta_puc: "1305",
          naturaleza_reporte: "BALANCE",
          centro_costo: costCenter,
          cuenta_tesoreria: "CARTERA_PENDIENTE",
          debito: diff,
          credito: 0,
          estado_soporte: "COMPROBANTE",
          id_referencia: saleDoc
        });
      }
      const merchIncome = Math.max(0, totalPayDebits - shipping);
      if (merchIncome > 0) {
        pushLine({
          id_movimiento: `VTA-${sale.id}-ING-C`,
          fecha_contable: saleDate,
          tipo_doc: "VENTA",
          tercero_nombre: party,
          tercero_id: partyId,
          cuenta_puc: "4135",
          naturaleza_reporte: "INGRESO",
          centro_costo: costCenter,
          cuenta_tesoreria: "NO_APLICA",
          debito: 0,
          credito: merchIncome,
          estado_soporte: "COMPROBANTE",
          id_referencia: saleDoc
        });
      }
      if (shipping > 0) {
        pushLine({
          id_movimiento: `VTA-${sale.id}-ENV-C`,
          fecha_contable: saleDate,
          tipo_doc: "VENTA",
          tercero_nombre: party,
          tercero_id: partyId,
          cuenta_puc: "4235",
          naturaleza_reporte: "INGRESO",
          centro_costo: "ONLINE",
          cuenta_tesoreria: "NO_APLICA",
          debito: 0,
          credito: shipping,
          estado_soporte: "COMPROBANTE",
          id_referencia: saleDoc
        });
      }

      // Costo de mercancía vendida (CMV 6135 Débito vs Inventario 1435 Crédito)
      const cmv = (sale.pos_venta_items || []).reduce((sum, item) => sum + ((Number(item.cantidad) || 0) * (Number(item.costo_unitario) || 0)), 0);
      if (cmv > 0) {
        pushLine({
          id_movimiento: `VTA-${sale.id}-CMV-D`,
          fecha_contable: saleDate,
          tipo_doc: "VENTA",
          tercero_nombre: party,
          tercero_id: partyId,
          cuenta_puc: "6135",
          naturaleza_reporte: "CMV",
          centro_costo: costCenter,
          cuenta_tesoreria: "NO_APLICA",
          debito: cmv,
          credito: 0,
          estado_soporte: "COMPROBANTE",
          id_referencia: saleDoc
        });
        pushLine({
          id_movimiento: `VTA-${sale.id}-INV-C`,
          fecha_contable: saleDate,
          tipo_doc: "VENTA",
          tercero_nombre: party,
          tercero_id: partyId,
          cuenta_puc: "1435",
          naturaleza_reporte: "INVENTARIO",
          centro_costo: "BODEGA",
          cuenta_tesoreria: "NO_APLICA",
          debito: 0,
          credito: cmv,
          estado_soporte: "COMPROBANTE",
          id_referencia: saleDoc
        });
      }

      // Si fue anulada: conservar asiento original y emitir reversión con id_referencia = saleDoc
      if (sale.estado === "anulada") {
        const cancelDate = toColombiaDate(sale.anulada_en || sale.creada_en);
        const reverseTotal = payments.reduce((sum, p) => sum + (Number(p.valor) || 0), 0);
        if (reverseTotal > 0) {
          pushLine({
            id_movimiento: `ANU-${sale.id}-REV-D`,
            fecha_contable: cancelDate,
            tipo_doc: "ANULACION_VENTA",
            tercero_nombre: party,
            tercero_id: partyId,
            cuenta_puc: "4175",
            naturaleza_reporte: "INGRESO",
            centro_costo: costCenter,
            cuenta_tesoreria: "NO_APLICA",
            debito: reverseTotal,
            credito: 0,
            estado_soporte: "COMPROBANTE",
            id_referencia: saleDoc
          });
          let rSeq = 0;
          for (const pay of payments) {
            rSeq++;
            pushLine({
              id_movimiento: `ANU-${sale.id}-P${rSeq}-C`,
              fecha_contable: cancelDate,
              tipo_doc: "ANULACION_VENTA",
              tercero_nombre: party,
              tercero_id: partyId,
              cuenta_puc: treasuryPuc(pay.medio),
              naturaleza_reporte: "BALANCE",
              centro_costo: costCenter,
              cuenta_tesoreria: treasuryAccount(pay.medio, pay.banco),
              debito: 0,
              credito: Number(pay.valor) || 0,
              estado_soporte: "COMPROBANTE",
              id_referencia: saleDoc
            });
          }
        }
        if (sale.inventario_reintegrado && cmv > 0) {
          pushLine({
            id_movimiento: `ANU-${sale.id}-INV-D`,
            fecha_contable: cancelDate,
            tipo_doc: "ANULACION_VENTA",
            tercero_nombre: party,
            tercero_id: partyId,
            cuenta_puc: "1435",
            naturaleza_reporte: "INVENTARIO",
            centro_costo: "BODEGA",
            cuenta_tesoreria: "NO_APLICA",
            debito: cmv,
            credito: 0,
            estado_soporte: "COMPROBANTE",
            id_referencia: saleDoc
          });
          pushLine({
            id_movimiento: `ANU-${sale.id}-CMV-C`,
            fecha_contable: cancelDate,
            tipo_doc: "ANULACION_VENTA",
            tercero_nombre: party,
            tercero_id: partyId,
            cuenta_puc: "6135",
            naturaleza_reporte: "CMV",
            centro_costo: costCenter,
            cuenta_tesoreria: "NO_APLICA",
            debito: 0,
            credito: cmv,
            estado_soporte: "COMPROBANTE",
            id_referencia: saleDoc
          });
        }
      }
    }

    // 1B. RECAUDOS CONTRA ENTREGA Y ABONOS DE CRÉDITO RECIBIDOS EN EL PERIODO (incluye ventas de periodos anteriores)
    for (const rec of codCollections || []) {
      const recDate = toColombiaDate(rec.creado_en);
      const val = Number(rec.monto) || 0;
      const saleInfo = rec.pos_ventas || saleById.get(rec.venta_id);
      const saleDoc = saleInfo?.numero || `V-${rec.venta_id}`;
      const party = saleInfo?.cliente_nombre || "Clientes varios";
      const partyId = saleInfo?.cliente_documento || "";
      pushLine({
        id_movimiento: `RCE-${rec.id}-D`,
        fecha_contable: recDate,
        tipo_doc: "RECAUDO_CE",
        tercero_nombre: party,
        tercero_id: partyId,
        cuenta_puc: treasuryPuc(rec.medio),
        naturaleza_reporte: "BALANCE",
        centro_costo: "ONLINE",
        cuenta_tesoreria: treasuryAccount(rec.medio, rec.banco),
        debito: val,
        credito: 0,
        estado_soporte: rec.referencia ? "COMPROBANTE" : "PENDIENTE",
        id_referencia: saleDoc
      });
      pushLine({
        id_movimiento: `RCE-${rec.id}-C`,
        fecha_contable: recDate,
        tipo_doc: "RECAUDO_CE",
        tercero_nombre: party,
        tercero_id: partyId,
        cuenta_puc: "1305",
        naturaleza_reporte: "BALANCE",
        centro_costo: "ONLINE",
        cuenta_tesoreria: "CARTERA_CONTRA_ENTREGA",
        debito: 0,
        credito: val,
        estado_soporte: rec.referencia ? "COMPROBANTE" : "PENDIENTE",
        id_referencia: saleDoc
      });
    }
    for (const rec of creditCollections || []) {
      const recDate = toColombiaDate(rec.creado_en);
      const val = Number(rec.monto) || 0;
      const saleInfo = rec.pos_ventas || saleById.get(rec.venta_id);
      const saleDoc = saleInfo?.numero || `V-${rec.venta_id}`;
      const party = saleInfo?.cliente_nombre || "Clientes varios";
      const partyId = saleInfo?.cliente_documento || "";
      const costCenter = saleInfo?.tipo_entrega && saleInfo.tipo_entrega !== "recoge_cliente" ? "ONLINE" : "TIENDA";
      pushLine({
        id_movimiento: `RCR-${rec.id}-D`,
        fecha_contable: recDate,
        tipo_doc: "ABONO_CREDITO",
        tercero_nombre: party,
        tercero_id: partyId,
        cuenta_puc: treasuryPuc(rec.medio),
        naturaleza_reporte: "BALANCE",
        centro_costo: costCenter,
        cuenta_tesoreria: treasuryAccount(rec.medio, rec.banco),
        debito: val,
        credito: 0,
        estado_soporte: rec.referencia ? "COMPROBANTE" : "PENDIENTE",
        id_referencia: saleDoc
      });
      pushLine({
        id_movimiento: `RCR-${rec.id}-C`,
        fecha_contable: recDate,
        tipo_doc: "ABONO_CREDITO",
        tercero_nombre: party,
        tercero_id: partyId,
        cuenta_puc: "1305",
        naturaleza_reporte: "BALANCE",
        centro_costo: costCenter,
        cuenta_tesoreria: "CARTERA_CREDITO",
        debito: 0,
        credito: val,
        estado_soporte: rec.referencia ? "COMPROBANTE" : "PENDIENTE",
        id_referencia: saleDoc
      });
    }

    // 2. DEVOLUCIONES (referenciando factura original en id_referencia sin borrar la venta)
    for (const ret of returns) {
      const sale = saleById.get(ret.venta_id);
      const saleDoc = sale?.numero || `V-${ret.venta_id}`;
      const retDate = toColombiaDate(ret.creada_en);
      const party = sale?.cliente_nombre || "Clientes varios";
      const partyId = sale?.cliente_documento || "";
      const val = Number(ret.valor) || 0;
      if (val > 0) {
        pushLine({
          id_movimiento: `DEV-${ret.id}-D`,
          fecha_contable: retDate,
          tipo_doc: "DEVOLUCION",
          tercero_nombre: party,
          tercero_id: partyId,
          cuenta_puc: "4175",
          naturaleza_reporte: "INGRESO",
          centro_costo: "TIENDA",
          cuenta_tesoreria: "NO_APLICA",
          debito: val,
          credito: 0,
          estado_soporte: "COMPROBANTE",
          id_referencia: saleDoc
        });
        pushLine({
          id_movimiento: `DEV-${ret.id}-C`,
          fecha_contable: retDate,
          tipo_doc: "DEVOLUCION",
          tercero_nombre: party,
          tercero_id: partyId,
          cuenta_puc: "2805",
          naturaleza_reporte: "BALANCE",
          centro_costo: "TIENDA",
          cuenta_tesoreria: "ANTICIPO_CLIENTES",
          debito: 0,
          credito: val,
          estado_soporte: "COMPROBANTE",
          id_referencia: saleDoc
        });
      }
      const restoredCost = (ret.pos_devolucion_items || []).reduce((sum, line) => {
        if (!line.reintegrar_inventario) return sum;
        const origItem = saleItemById.get(line.venta_item_id);
        return sum + ((Number(line.cantidad) || 0) * (Number(origItem?.costo_unitario) || 0));
      }, 0);
      if (restoredCost > 0) {
        pushLine({
          id_movimiento: `DEV-${ret.id}-INV-D`,
          fecha_contable: retDate,
          tipo_doc: "DEVOLUCION",
          tercero_nombre: party,
          tercero_id: partyId,
          cuenta_puc: "1435",
          naturaleza_reporte: "INVENTARIO",
          centro_costo: "BODEGA",
          cuenta_tesoreria: "NO_APLICA",
          debito: restoredCost,
          credito: 0,
          estado_soporte: "COMPROBANTE",
          id_referencia: saleDoc
        });
        pushLine({
          id_movimiento: `DEV-${ret.id}-CMV-C`,
          fecha_contable: retDate,
          tipo_doc: "DEVOLUCION",
          tercero_nombre: party,
          tercero_id: partyId,
          cuenta_puc: "6135",
          naturaleza_reporte: "CMV",
          centro_costo: "TIENDA",
          cuenta_tesoreria: "NO_APLICA",
          debito: 0,
          credito: restoredCost,
          estado_soporte: "COMPROBANTE",
          id_referencia: saleDoc
        });
      }
    }

    // 3. ANTICIPOS DE CLIENTES Y SUS ANULACIONES (saldo a favor 2805)
    for (const acc of accounts) {
      if (acc.tipo !== "abono" && acc.tipo !== "anulacion_abono") continue;
      const customer = customers.get(acc.cliente_id);
      const party = customer?.nombre || `Cliente ${acc.cliente_id}`;
      const partyId = customer?.documento || "";
      const accDate = toColombiaDate(acc.creado_en);
      const val = Number(acc.monto) || 0;
      const isCancel = acc.tipo === "anulacion_abono";
      const refId = isCancel
        ? (acc.movimiento_reversado_id ? `ABONO-${acc.movimiento_reversado_id}` : `ABONO-${acc.id}`)
        : (acc.venta_id ? (saleById.get(acc.venta_id)?.numero || `V-${acc.venta_id}`) : `ABONO-${acc.id}`);
      const support = acc.referencia_pago ? "COMPROBANTE" : (acc.medio === "efectivo" ? "COMPROBANTE" : "PENDIENTE");

      if (!isCancel) {
        pushLine({
          id_movimiento: `ABN-${acc.id}-D`,
          fecha_contable: accDate,
          tipo_doc: "ANTICIPO_CLIENTE",
          tercero_nombre: party,
          tercero_id: partyId,
          cuenta_puc: treasuryPuc(acc.medio),
          naturaleza_reporte: "BALANCE",
          centro_costo: "TIENDA",
          cuenta_tesoreria: treasuryAccount(acc.medio, acc.banco),
          debito: val,
          credito: 0,
          estado_soporte: support,
          id_referencia: refId
        });
        pushLine({
          id_movimiento: `ABN-${acc.id}-C`,
          fecha_contable: accDate,
          tipo_doc: "ANTICIPO_CLIENTE",
          tercero_nombre: party,
          tercero_id: partyId,
          cuenta_puc: "2805",
          naturaleza_reporte: "BALANCE",
          centro_costo: "TIENDA",
          cuenta_tesoreria: "ANTICIPO_CLIENTES",
          debito: 0,
          credito: val,
          estado_soporte: support,
          id_referencia: refId
        });
      } else {
        pushLine({
          id_movimiento: `AABN-${acc.id}-D`,
          fecha_contable: accDate,
          tipo_doc: "ANULACION_ANTICIPO",
          tercero_nombre: party,
          tercero_id: partyId,
          cuenta_puc: "2805",
          naturaleza_reporte: "BALANCE",
          centro_costo: "TIENDA",
          cuenta_tesoreria: "ANTICIPO_CLIENTES",
          debito: val,
          credito: 0,
          estado_soporte: "COMPROBANTE",
          id_referencia: refId
        });
        pushLine({
          id_movimiento: `AABN-${acc.id}-C`,
          fecha_contable: accDate,
          tipo_doc: "ANULACION_ANTICIPO",
          tercero_nombre: party,
          tercero_id: partyId,
          cuenta_puc: treasuryPuc(acc.medio),
          naturaleza_reporte: "BALANCE",
          centro_costo: "TIENDA",
          cuenta_tesoreria: treasuryAccount(acc.medio, acc.banco),
          debito: 0,
          credito: val,
          estado_soporte: "COMPROBANTE",
          id_referencia: refId
        });
      }
    }

    // 4. GASTOS Y COMPRAS DE INVENTARIO (pos_gastos) — Partida doble completa
    for (const rawExp of expenses) {
      const exp = { ...rawExp, ...inferExpenseAccounting(rawExp) };
      const val = Number(exp.monto) || 0;
      const tipoDoc = exp.naturaleza_reporte === "INVENTARIO"
        ? "COMPRA_INVENTARIO"
        : exp.naturaleza_reporte === "NOMINA"
          ? "NOMINA"
          : exp.naturaleza_reporte === "BALANCE"
            ? "MOV_BALANCE"
            : "GASTO";
      const treasury = treasuryAccount(exp.medio, exp.banco);
      const refId = exp.id_referencia || exp.numero_soporte || `GASTO-${exp.id}`;

      pushLine({
        id_movimiento: `GTO-${exp.id}-D`,
        fecha_contable: exp.fecha_contable,
        tipo_doc: tipoDoc,
        tercero_nombre: exp.tercero || exp.concepto || "Proveedor sin registrar",
        tercero_id: exp.documento_tercero || "",
        cuenta_puc: exp.cuenta_puc,
        naturaleza_reporte: exp.naturaleza_reporte,
        centro_costo: exp.centro_costo,
        cuenta_tesoreria: treasury,
        debito: val,
        credito: 0,
        estado_soporte: exp.estado_soporte,
        id_referencia: refId
      });
      pushLine({
        id_movimiento: `GTO-${exp.id}-C`,
        fecha_contable: exp.fecha_contable,
        tipo_doc: tipoDoc,
        tercero_nombre: exp.tercero || exp.concepto || "Proveedor sin registrar",
        tercero_id: exp.documento_tercero || "",
        cuenta_puc: treasuryPuc(exp.medio),
        naturaleza_reporte: "BALANCE",
        centro_costo: exp.centro_costo,
        cuenta_tesoreria: treasury,
        debito: 0,
        credito: val,
        estado_soporte: exp.estado_soporte,
        id_referencia: refId
      });
    }

    // 5. MOVIMIENTOS MANUALES DE CAJA (sin duplicar ventas, gastos ni abonos ya contabilizados)
    for (const mov of cash) {
      if (mov.venta_id || mov.gasto_id || !["ingreso", "retiro"].includes(mov.tipo)) continue;
      const movDate = toColombiaDate(mov.creado_en);
      const val = Number(mov.monto) || 0;
      const isIn = mov.tipo === "ingreso";
      const refId = `CAJA-${mov.caja_id}-${mov.id}`;
      pushLine({
        id_movimiento: `CAJ-${mov.id}-D`,
        fecha_contable: movDate,
        tipo_doc: isIn ? "INGRESO_CAJA" : "RETIRO_CAJA",
        tercero_nombre: mov.nota || "Movimiento manual de caja",
        tercero_id: "",
        cuenta_puc: isIn ? "1105" : "1110",
        naturaleza_reporte: "BALANCE",
        centro_costo: "TIENDA",
        cuenta_tesoreria: "CAJA_GENERAL",
        debito: val,
        credito: 0,
        estado_soporte: "COMPROBANTE",
        id_referencia: refId
      });
      pushLine({
        id_movimiento: `CAJ-${mov.id}-C`,
        fecha_contable: movDate,
        tipo_doc: isIn ? "INGRESO_CAJA" : "RETIRO_CAJA",
        tercero_nombre: mov.nota || "Movimiento manual de caja",
        tercero_id: "",
        cuenta_puc: isIn ? "1110" : "1105",
        naturaleza_reporte: "BALANCE",
        centro_costo: "TIENDA",
        cuenta_tesoreria: "CAJA_GENERAL",
        debito: 0,
        credito: val,
        estado_soporte: "COMPROBANTE",
        id_referencia: refId
      });
    }

    const safe = value => {
      let s = String(value ?? "");
      if (/^[\s]*[=+@-]/.test(s)) s = "'" + s;
      return `"${s.replaceAll('"', '""')}"`;
    };
    const csv = "\uFEFF" + rows.map(row => row.map(safe).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `contabilidad-partida-doble-${from}-${to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    button.disabled = false;
    const diff = Math.round((totalDebito - totalCredito) * 100) / 100;
    status(`CSV contable descargado (${rows.length - 1} líneas en partida doble · Débito ${money(totalDebito)} / Crédito ${money(totalCredito)}${diff !== 0 ? ` · Diferencia ${money(diff)}` : " · Cuadrado"}).`);
  }
  function exportReport(){const report=state.report;if(!report)return;const rows=[["Sección","Referencia o dato","Descripción","Unidades","Venta bruta","Devoluciones","Venta neta","Costo","Utilidad bruta","Margen"]];for(const key of ["ventas","anuladas","venta_bruta","devoluciones","venta_neta","unidades_net","costo_mercancia","utilidad_bruta","margen_porcentaje","ticket_promedio"]){rows.push(["Resumen",key,report[key]??""]);}for(const item of report.referencias||[])rows.push(["Referencias",item.referencia,item.nombre,item.unidades_net,item.venta_bruta,item.devoluciones,item.venta_neta,item.costo,item.utilidad_bruta,Number(item.venta_neta)>0?Number(item.utilidad_bruta)/Number(item.venta_neta):0]);for(const item of report.sin_ventas||[])rows.push(["Sin ventas",item.referencia,item.nombre,item.existencia]);for(const item of report.medios_pago||[])rows.push(["Medios de pago",item.medio,"",item.transacciones,"","",item.total]);for(const item of report.clientes||[])rows.push(["Clientes",item.documento,item.cliente,item.ventas,"","",item.total]);for(const item of report.por_dia||[])rows.push(["Por día",item.fecha,"",item.unidades,"","",item.venta_neta]);const csv="\uFEFF"+rows.map(row=>row.map(value=>`"${String(value??"").replaceAll('"','""')}"`).join(";")).join("\r\n");const blob=new Blob([csv],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download=`reporte-pos-${report.desde}-${report.hasta}.csv`;link.click();URL.revokeObjectURL(url);}  function setReportDefaultDates(){const today=new Date(),first=new Date(today.getFullYear(),today.getMonth(),1),iso=date=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;$("report-from").value=iso(first);$("report-to").value=iso(today);}
  async function loadHistory(){status("Cargando ventas recientes…");const result=await db.from("pos_ventas").select("id,numero,estado,cliente_nombre,cliente_documento,cliente_telefono,cliente_ciudad,barrio,direccion,tipo_entrega,transportadora,numero_guia,nivel_precio,total,envio_cobrado,envio_medio,envio_banco,envio_referencia,creada_en,anulada_en,motivo_anulacion,nota_anulacion,inventario_reintegrado,efectivo_reembolsado,pos_venta_items(*),pos_pagos(*),pos_recaudos_contra_entrega(*),pos_recaudos_credito(*)").order("creada_en",{ascending:false}).limit(1000);if(result.error){status(`No se pudo consultar el historial: ${result.error.message}. Ejecuta la migración de crédito/domicilio en Supabase.`,true);return;}state.sales=result.data||[];const changes=await db.from('pos_cambios').select('id,venta_origen_id,venta_nueva_id,valor_devuelto,valor_nuevo,diferencia,nota,creado_en').order('creado_en',{ascending:false}).limit(1000);state.exchanges=changes.error?[]:(changes.data||[]);renderHistory();await runReport();}
  async function reprintSale(sale){
    const payments=(sale.pos_pagos||[]).map(payment=>({medio:payment.medio,valor:Number(payment.valor)||0,banco:payment.banco||"",referencia_pago:payment.referencia_pago||""}));
    const lines=(sale.pos_venta_items||[]).map(item=>({reference:item.referencia,name:item.nombre||"",variant:item.color||item.talla?{color:item.color||null,talla:item.talla||null}:null,quantity:Number(item.cantidad)||0,price:Number(item.precio_unitario)||0}));
    const creditApplied=payments.filter(payment=>payment.medio==="saldo_favor").reduce((sum,payment)=>sum+payment.valor,0);
    const client={nombre:sale.cliente_nombre||"",documento:sale.cliente_documento||"",telefono:sale.cliente_telefono||"",ciudad:sale.cliente_ciudad||"",barrio:sale.barrio||"",direccion:sale.direccion||""};
    let creditRemaining=0;
    if(client.documento||client.telefono){const {data,error}=await db.rpc("pos_obtener_cuenta_cliente",{p_documento:client.documento||null,p_telefono:client.telefono||null});if(!error)creditRemaining=Number(data?.saldo_favor)||0;}
    const codCollected=(sale.pos_recaudos_contra_entrega||[]).reduce((sum,item)=>sum+Number(item.monto||0),0);
    showReceipt(sale.numero||`Venta ${sale.id}`,lines,Number(sale.total)||0,payments,{client,level:sale.nivel_precio||"",delivery:{tipo:sale.tipo_entrega||"",transportadora:sale.transportadora||"",guia:sale.numero_guia||""},shipping:{valor:sale.envio_cobrado||0,medio:sale.envio_medio||""},codCollected,creditApplied,creditRemaining,creditRemainingLabel:"Saldo a favor disponible actualmente",cancelled:sale.estado==="anulada",createdAt:sale.creada_en});
    $("receipt-dialog").showModal();
  }
  function saleReceivables(sale){
    const codTotal=(sale.pos_pagos||[]).filter(pay=>pay.medio==="contra_entrega").reduce((sum,pay)=>sum+Number(pay.valor||0),0);
    const codCollected=(sale.pos_recaudos_contra_entrega||[]).reduce((sum,item)=>sum+Number(item.monto||0),0);
    const creditTotal=(sale.pos_pagos||[]).filter(pay=>pay.medio==="credito").reduce((sum,pay)=>sum+Number(pay.valor||0),0);
    const creditCollected=(sale.pos_recaudos_credito||[]).reduce((sum,item)=>sum+Number(item.monto||0),0);
    return {codTotal,codCollected,codPending:Math.max(0,codTotal-codCollected),creditTotal,creditCollected,creditPending:Math.max(0,creditTotal-creditCollected)};
  }
  function renderHistory(){
    const term=$("history-search").value.trim().toLocaleLowerCase("es"),mode=$("sale-followup-filter").value,box=$("sales-list");box.replaceChildren();
    const filtered=state.sales.filter(sale=>{const due=saleReceivables(sale),match=[sale.numero,sale.cliente_nombre,sale.cliente_documento,...(sale.pos_venta_items||[]).map(i=>i.referencia)].join(" ").toLocaleLowerCase("es").includes(term);if(!match)return false;if(mode==="contra_pendiente")return due.codPending>0;if(mode==="credito_pendiente")return due.creditPending>0;if(mode==="contra_todas")return due.codTotal>0;if(mode==="credito_todas")return due.creditTotal>0;return true;});
    for(const sale of filtered){
      const due=saleReceivables(sale),card=document.createElement("details");card.className=`sale-card${due.codPending>0?" follow-up-cod":""}${due.creditPending>0?" follow-up-credit":""}${sale.nivel_precio==="F"?" sale-unit-level":""}`;const heading=document.createElement("summary");heading.className="sale-summary";const number=document.createElement("div"),when=document.createElement("div"),value=document.createElement("strong"),stateEl=document.createElement("div");
      const nStrong=document.createElement("strong");nStrong.textContent=sale.numero||`Venta ${sale.id}`;const nSmall=document.createElement("small");nSmall.textContent=sale.cliente_nombre||"Venta sin nombre de cliente";number.append(nStrong,nSmall);const dSmall=document.createElement("small");dSmall.textContent=new Date(sale.creada_en).toLocaleString("es-CO");when.append(dSmall);value.textContent=money(sale.total);const flags=[];if(sale.nivel_precio==="F")flags.push("Venta por unidad · F");if(due.codPending>0)flags.push(`Contra entrega pendiente ${money(due.codPending)}`);if(due.creditPending>0)flags.push(`Crédito pendiente ${money(due.creditPending)}`);stateEl.textContent=flags.length?flags.join(" · "):sale.estado.replaceAll("_"," ");heading.append(number,when,value,stateEl);card.append(heading);
      const details=document.createElement("details"),summaryEl=document.createElement("summary");summaryEl.textContent="Ver productos, pagos y entrega";details.append(summaryEl);const ul=document.createElement("ul");
      for(const item of sale.pos_venta_items||[]){const li=document.createElement("li");li.textContent=`${item.cantidad} × Ref ${item.referencia}${item.color||item.talla?` · ${[item.color,item.talla].filter(Boolean).join(" · ")}`:""} — ${money(item.total_linea)}`;ul.append(li);}details.append(ul);
      for(const pay of sale.pos_pagos||[]){const p=document.createElement("p"),method=pay.medio==="saldo_favor"?"Saldo a favor":pay.medio==="contra_entrega"?"Contra entrega pendiente":pay.medio==="credito"?"Venta a crédito":pay.medio;p.textContent=`${method}${pay.banco?` · ${pay.banco}`:""}: ${money(pay.valor)}${pay.referencia_pago?` · ${pay.referencia_pago}`:""}`;details.append(p);}
      if(Number(sale.envio_cobrado)>0){const p=document.createElement("p");p.textContent=`Envío cobrado por adelantado (no reembolsable): ${money(sale.envio_cobrado)} · ${sale.envio_medio||""}${sale.envio_banco?` · ${sale.envio_banco}`:""}${sale.envio_referencia?` · ${sale.envio_referencia}`:""}`;details.append(p);}
      for(const receipt of sale.pos_recaudos_contra_entrega||[]){const p=document.createElement("p");p.textContent=`Recaudo contra entrega recibido · ${receipt.medio}${receipt.banco?` · ${receipt.banco}`:""}${receipt.referencia?` · ${receipt.referencia}`:""}: ${money(receipt.monto)}`;details.append(p);}
      if(due.codTotal>0){const p=document.createElement("strong");p.textContent=`Pendiente contra entrega: ${money(due.codPending)}`;details.append(p);}
      for(const receipt of sale.pos_recaudos_credito||[]){const p=document.createElement("p");p.textContent=`Abono a crédito recibido · ${receipt.medio}${receipt.banco?` · ${receipt.banco}`:""}${receipt.referencia?` · ${receipt.referencia}`:""}: ${money(receipt.monto)}`;details.append(p);}
      if(due.creditTotal>0){const p=document.createElement("strong");p.textContent=`Saldo a crédito pendiente: ${money(due.creditPending)}`;details.append(p);}
      for(const exchange of state.exchanges.filter(item=>item.venta_origen_id===sale.id||item.venta_nueva_id===sale.id)){const p=document.createElement('p');p.className='exchange-history';p.textContent=`Cambio ${exchange.id}: ${exchange.venta_origen_id===sale.id?'venta original':'venta nueva'} · prendas recibidas ${money(exchange.valor_devuelto)} · nuevas ${money(exchange.valor_nuevo)}${Number(exchange.diferencia)>0?` · pagó ${money(exchange.diferencia)}`:Number(exchange.diferencia)<0?` · saldo a favor ${money(Math.abs(exchange.diferencia))}`:' · mismo valor'}${exchange.nota?` · ${exchange.nota}`:''}`;details.append(p);}
      if(sale.nivel_precio){const p=document.createElement("p");p.textContent=sale.nivel_precio==="F"?"Categoría de precio: F · Venta por unidad":`Categoría de precio: ${sale.nivel_precio}`;details.append(p);}if(sale.tipo_entrega){const p=document.createElement("p");p.textContent=sale.tipo_entrega==="transportadora"?`Envío: ${sale.transportadora||"Transportadora"}${sale.numero_guia?` · Guía ${sale.numero_guia}`:""}`:sale.tipo_entrega==="domicilio"?"Entrega a domicilio":"Recoge el cliente";details.append(p);}
      const address=[sale.direccion,sale.barrio,sale.cliente_ciudad].filter(Boolean).join(" · ");if(address){const p=document.createElement("p");p.textContent=`Dirección: ${address}`;details.append(p);}if(sale.estado==="anulada"){const p=document.createElement("p");p.textContent=`Anulada${sale.anulada_en?` el ${new Date(sale.anulada_en).toLocaleString("es-CO")}`:""}${sale.motivo_anulacion?` · Motivo: ${sale.motivo_anulacion}`:""}${sale.nota_anulacion?` · ${sale.nota_anulacion}`:""}`;details.append(p);if(sale.inventario_reintegrado){const stock=document.createElement("p");stock.textContent="Los productos se reingresaron al inventario.";details.append(stock);}if(Number(sale.efectivo_reembolsado)>0){const refund=document.createElement("p");refund.textContent=`Reembolso en efectivo registrado: ${money(sale.efectivo_reembolsado)}`;details.append(refund);}}card.append(details);
      const actions=document.createElement("div");actions.className="sale-actions";const print=document.createElement("button");print.type="button";print.className="btn btn-secondary";print.textContent=sale.estado==="anulada"?"Reimprimir copia anulada":"Reimprimir tirilla";print.addEventListener("click",()=>reprintSale(sale));actions.append(print);
      if(due.codPending>0&&sale.estado==="completada"){const collect=document.createElement("button");collect.type="button";collect.className="btn btn-primary";collect.textContent="Registrar recaudo contra entrega";collect.addEventListener("click",()=>openCodCollection(sale,due.codPending));actions.append(collect);}
      if(due.creditPending>0&&sale.estado==="completada"){const collect=document.createElement("button");collect.type="button";collect.className="btn btn-primary";collect.textContent="Registrar abono de crédito";collect.addEventListener("click",()=>openCreditCollection(sale,due.creditPending));actions.append(collect);}
      if(sale.estado!=="devuelta"&&sale.estado!=="anulada"){const button=document.createElement("button");button.type="button";button.className="btn btn-secondary";button.textContent="Registrar devolución";button.addEventListener("click",()=>openReturn(sale));actions.append(button);if(["completada","devuelta_parcial"].includes(sale.estado)){const exchange=document.createElement("button");exchange.type="button";exchange.className="btn btn-primary";exchange.textContent="Registrar cambio";exchange.addEventListener("click",()=>openExchange(sale));actions.append(exchange);}if(sale.estado==="completada"){const cancel=document.createElement("button");cancel.type="button";cancel.className="btn btn-danger";cancel.textContent="Anular venta";cancel.addEventListener("click",()=>openCancel(sale));actions.append(cancel);}}card.append(actions);box.append(card);
    }
    if(!filtered.length){const empty=document.createElement("p");empty.className="empty";empty.textContent="No hay ventas que coincidan con el filtro.";box.append(empty);}
  }
  function openCancel(sale){state.selectedCancelSale=sale;$("cancel-sale-label").textContent=`${sale.numero||`Venta ${sale.id}`} · ${sale.cliente_nombre||"Cliente no registrado"} · ${money(sale.total)}`;$("cancel-reason").value="";$("cancel-note").value="";$("cancel-restock").checked=true;$("cancel-cash-refund").checked=false;$("cancel-dialog").showModal();}
  function openCodCollection(sale,pending){state.selectedCodSale=sale;$("cod-collection-sale").textContent=`${sale.numero||`Venta ${sale.id}`} · Pendiente: ${money(pending)}`;$("cod-collection-amount").value=String(pending);$("cod-collection-amount").max=String(pending);$("cod-collection-method").value="transferencia";$("cod-collection-bank").value="";$("cod-collection-reference").value="";toggleCodCollectionFields();$("cod-collection-dialog").showModal();}
  function openCreditCollection(sale,pending){state.selectedCreditSale=sale;$("credit-collection-sale").textContent=`${sale.numero||`Venta ${sale.id}`} · ${sale.cliente_nombre||"Cliente"} · Pendiente: ${money(pending)}`;$("credit-collection-amount").value=String(pending);$("credit-collection-amount").max=String(pending);$("credit-collection-method").value="transferencia";$("credit-collection-bank").value="";$("credit-collection-reference").value="";toggleCreditCollectionFields();$("credit-collection-dialog").showModal();}
  function toggleCreditCollectionFields(){const transfer=$("credit-collection-method").value==="transferencia";$("credit-collection-transfer-fields").hidden=!transfer;$("credit-collection-bank").required=transfer;$("credit-collection-reference").required=transfer;}
  function toggleCodCollectionFields(){const transfer=$("cod-collection-method").value==="transferencia";$("cod-collection-transfer-fields").hidden=!transfer;$("cod-collection-bank").required=transfer;$("cod-collection-reference").required=transfer;}
  async function submitCodCollection(event){event.preventDefault();const sale=state.selectedCodSale;if(!sale)return;const button=$("save-cod-collection"),medio=$("cod-collection-method").value;button.disabled=true;const {data,error}=await db.rpc("pos_registrar_recaudo_contra_entrega",{p_venta_id:sale.id,p_monto:Number($("cod-collection-amount").value),p_medio:medio,p_banco:medio==="transferencia"?$("cod-collection-bank").value:null,p_referencia:medio==="transferencia"?$("cod-collection-reference").value.trim():null});button.disabled=false;if(error){status(`No se pudo registrar el recaudo: ${error.message}`,true);return;}$("cod-collection-dialog").close();state.selectedCodSale=null;await refreshCash();await loadHistory();status(`Recaudo registrado: ${money(data.recaudado)}. Pendiente por recibir: ${money(data.pendiente)}.`);}
  async function submitCreditCollection(event){event.preventDefault();const sale=state.selectedCreditSale;if(!sale)return;const button=$("save-credit-collection"),medio=$("credit-collection-method").value;button.disabled=true;const {data,error}=await db.rpc("pos_registrar_recaudo_credito",{p_venta_id:sale.id,p_monto:Number($("credit-collection-amount").value),p_medio:medio,p_banco:medio==="transferencia"?$("credit-collection-bank").value:null,p_referencia:medio==="transferencia"?$("credit-collection-reference").value.trim():null});button.disabled=false;if(error){status(`No se pudo registrar el abono del crédito: ${error.message}`,true);return;}$("credit-collection-dialog").close();state.selectedCreditSale=null;await refreshCash();await loadHistory();status(`Abono registrado: ${money(data.recaudado)}. Saldo pendiente: ${money(data.pendiente)}.`);}
  async function submitCancel(event){event.preventDefault();const sale=state.selectedCancelSale;if(!sale)return;const button=$("submit-cancel");button.disabled=true;const {data,error}=await db.rpc("pos_anular_venta",{p_venta_id:sale.id,p_motivo:$("cancel-reason").value,p_nota:$("cancel-note").value.trim()||null,p_reintegrar_inventario:$("cancel-restock").checked,p_reembolsar_efectivo:$("cancel-cash-refund").checked});button.disabled=false;if(error){status(`No se pudo anular la venta: ${error.message}`,true);return;}$("cancel-dialog").close();state.selectedCancelSale=null;await refreshAll();await loadHistory();if(sale.cliente_documento||sale.cliente_telefono){$("customer-document").value=sale.cliente_documento||"";$("customer-phone").value=sale.cliente_telefono||"";state.customerLookupRequest++;await refreshCustomerAccount();}status(`Venta ${sale.numero||sale.id} anulada. Se conservó en el historial${Number(data?.saldo_favor_restaurado)>0?`; saldo a favor restaurado: ${money(data.saldo_favor_restaurado)}`:""}${Number(data?.efectivo_reembolsado)>0?` y reembolso en efectivo de ${money(data.efectivo_reembolsado)}`:""}.`);}
  async function searchReturnInvoice(){const term=$('return-invoice-search').value.trim();if(!term){$('return-invoice-search').focus();return;}const resultsBox=$('return-invoice-results');resultsBox.replaceChildren();const button=$('search-return-invoice');button.disabled=true;button.textContent='Buscando…';const {data,error}=await db.from('pos_ventas').select('id,numero,estado,cliente_nombre,pos_venta_items(*)').ilike('numero',`%${term}%`).in('estado',['completada','devuelta_parcial']).order('creada_en',{ascending:false}).limit(20);button.disabled=false;button.textContent='Buscar factura';if(error){status(`No se pudo buscar la factura: ${error.message}`,true);return;}if(!data?.length){const empty=document.createElement('p');empty.className='empty';empty.textContent='No encontramos una factura activa con ese número.';resultsBox.append(empty);return;}for(const sale of data){const card=document.createElement('article');card.className='sale-card';const title=document.createElement('strong');title.textContent=`${sale.numero||`Venta ${sale.id}`} · ${sale.cliente_nombre||'Cliente no registrado'}`;const details=document.createElement('p');details.textContent=(sale.pos_venta_items||[]).map(item=>`${item.referencia}${item.color||item.talla?` ${[item.color,item.talla].filter(Boolean).join(' ')}`:''}: ${item.cantidad} unidades`).join(' · ');const choose=document.createElement('button');choose.type='button';choose.className='btn btn-primary';choose.textContent='Seleccionar factura';choose.addEventListener('click',async()=>{$('return-lookup-dialog').close();await openReturn(sale);});card.append(title,details,choose);resultsBox.append(card);}}
  async function openReturn(sale){state.selectedReturn=sale;$("return-sale-label").textContent=`${sale.numero} · ${sale.cliente_nombre||"Cliente no registrado"}`;$("return-reason").value="";$("return-note").value="";const rows=$("return-items");rows.replaceChildren();const {data:returns,error}=await db.from("pos_devoluciones").select("id,pos_devolucion_items(venta_item_id,cantidad)").eq("venta_id",sale.id);if(error){status(`No se pudo revisar las devoluciones anteriores de la factura: ${error.message}`,true);return;}const already=new Map();for(const ret of returns||[])for(const item of ret.pos_devolucion_items||[])already.set(item.venta_item_id,(already.get(item.venta_item_id)||0)+Number(item.cantidad));for(const item of sale.pos_venta_items||[]){const pending=Number(item.cantidad)-(already.get(item.id)||0);if(pending<=0)continue;const row=document.createElement("div");row.className="return-line";row.dataset.saleItemId=String(item.id);row.dataset.unitPrice=String(item.precio_unitario);const label=document.createElement("strong");label.textContent=`Ref ${item.referencia}${item.color||item.talla?` · ${[item.color,item.talla].filter(Boolean).join(" · ")}`:""} · pendientes ${pending}`;const quantity=document.createElement("input");quantity.type="number";quantity.min="0";quantity.max=String(pending);quantity.value="0";quantity.dataset.quantity="true";quantity.setAttribute("aria-label",`Cantidad a devolver de ${item.referencia}`);const restockLabel=document.createElement("label"),check=document.createElement("input");check.type="checkbox";check.dataset.restock="true";restockLabel.append(check,document.createTextNode(" Reingresar a inventario"));row.append(label,quantity,restockLabel);rows.append(row);}if(!rows.childElementCount){const empty=document.createElement('p');empty.className='empty';empty.textContent='Esta factura no tiene unidades pendientes de devolución.';rows.append(empty);}$('return-dialog').showModal();}
  async function openExchange(sale){
    state.selectedExchange=sale;$('exchange-sale-label').textContent=`${sale.numero||`Venta ${sale.id}`} · ${sale.cliente_nombre||'Cliente sin nombre'} · ${sale.nivel_precio||'Precio normal'}`;$('exchange-note').value='';$('exchange-cash-received').value='';$('exchange-return-items').replaceChildren();$('exchange-new-items').replaceChildren();
    const {data:returns,error}=await db.from('pos_devoluciones').select('pos_devolucion_items(venta_item_id,cantidad)').eq('venta_id',sale.id);if(error){status(`No se pudo revisar lo que ya se devolvió: ${error.message}`,true);return;}
    const returned=new Map();for(const ret of returns||[])for(const item of ret.pos_devolucion_items||[])returned.set(item.venta_item_id,(returned.get(item.venta_item_id)||0)+Number(item.cantidad));
    for(const item of sale.pos_venta_items||[]){const pending=Number(item.cantidad)-(returned.get(item.id)||0);if(pending<=0)continue;const row=document.createElement('div');row.className='exchange-line exchange-return-line';row.dataset.saleItemId=String(item.id);row.dataset.unitPrice=String(item.precio_unitario);const label=document.createElement('strong');label.textContent=`Ref ${item.referencia}${item.color||item.talla?` · ${[item.color,item.talla].filter(Boolean).join(' · ')}`:''} (máx. ${pending})`;const qty=document.createElement('input');qty.type='number';qty.min='0';qty.max=String(pending);qty.value='0';qty.dataset.qty='';qty.setAttribute('aria-label',`Unidades que devuelve de ${item.referencia}`);const price=document.createElement('span');price.textContent=`${money(item.precio_unitario)} c/u`;row.append(label,qty,price);$('exchange-return-items').append(row);qty.addEventListener('input',recalcExchange);}
    addExchangeItemRow();$('exchange-method').value='efectivo';$('exchange-bank').value='';$('exchange-reference').value='';recalcExchange();$('exchange-dialog').showModal();
  }
  function addExchangeItemRow(){const row=document.createElement('div');row.className='exchange-line exchange-new-line';const productLabel=document.createElement('label');productLabel.textContent='Referencia';const productSelect=document.createElement('select');productSelect.dataset.product='';productSelect.innerHTML='<option value="">Seleccionar</option>';for(const product of state.products){const option=document.createElement('option');option.value=String(product.id);option.textContent=`${product.referencia} · ${product.nombre}`;productSelect.append(option);}productLabel.append(productSelect);const qtyLabel=document.createElement('label');qtyLabel.textContent='Unidades';const qty=document.createElement('input');qty.type='number';qty.min='1';qty.step='1';qty.value='1';qty.dataset.qty='';qtyLabel.append(qty);const priceLabel=document.createElement('label');priceLabel.textContent='Precio c/u';const price=document.createElement('input');price.type='number';price.min='0';price.step='1';price.value='0';price.dataset.price='';priceLabel.append(price);const remove=document.createElement('button');remove.type='button';remove.className='exchange-remove';remove.textContent='×';remove.setAttribute('aria-label','Quitar prenda');const variantLabel=document.createElement('label');variantLabel.className='exchange-variant';variantLabel.textContent='Color y talla';const variantSelect=document.createElement('select');variantSelect.dataset.variant='';variantLabel.append(variantSelect);row.append(productLabel,qtyLabel,priceLabel,remove,variantLabel);$('exchange-new-items').append(row);
    const updateVariants=()=>{delete price.dataset.manual;const product=state.products.find(item=>item.id===Number(productSelect.value));const variants=product?(state.variants.get(product.id)||[]):[];variantSelect.replaceChildren();const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=variants.length?'Seleccionar color/talla':'No requiere talla';variantSelect.append(placeholder);for(const variant of variants){const opt=document.createElement('option');opt.value=String(variant.id);opt.textContent=[variant.color,variant.talla].filter(Boolean).join(' · ');variantSelect.append(opt);}variantLabel.hidden=!variants.length;variantSelect.required=variants.length>0;if(product)price.value=String(priceFor(product,Number(qty.value)||1,state.selectedExchange?.nivel_precio||''));recalcExchange();};productSelect.addEventListener('change',updateVariants);qty.addEventListener('input',()=>{const product=state.products.find(item=>item.id===Number(productSelect.value));if(product&&!price.dataset.manual)price.value=String(priceFor(product,Number(qty.value)||1,state.selectedExchange?.nivel_precio||''));recalcExchange();});price.addEventListener('input',()=>{price.dataset.manual='true';recalcExchange();});variantSelect.addEventListener('change',recalcExchange);remove.addEventListener('click',()=>{row.remove();recalcExchange();});const saleItem=state.selectedExchange?.pos_venta_items?.find(item=>item.id===Number($('exchange-return-items').querySelector('.exchange-return-line')?.dataset.saleItemId));if(saleItem){productSelect.value=String(saleItem.producto_id);updateVariants();}
  }
  function recalcExchange(){const returned=[...$('exchange-return-items').querySelectorAll('.exchange-return-line')].reduce((sum,row)=>sum+(Number(row.querySelector('[data-qty]').value)||0)*Number(row.dataset.unitPrice),0),newTotal=[...$('exchange-new-items').querySelectorAll('.exchange-new-line')].reduce((sum,row)=>sum+(Number(row.querySelector('[data-qty]').value)||0)*(Number(row.querySelector('[data-price]').value)||0),0),due=Math.max(0,newTotal-returned),credit=Math.max(0,returned-newTotal);$('exchange-return-total').textContent=money(returned);$('exchange-new-total').textContent=money(newTotal);$('exchange-due').textContent=money(due);$('exchange-credit').textContent=money(credit);$('exchange-difference-row').hidden=due===0;$('exchange-credit-row').hidden=credit===0;$('exchange-payment').hidden=due===0;$('exchange-cash-received-label').hidden=$('exchange-method').value!=='efectivo';const transfer=$('exchange-method').value==='transferencia';$('exchange-transfer-fields').hidden=due===0||!transfer;$('exchange-bank').required=due>0&&transfer;$('exchange-reference').required=due>0&&transfer;const cash=Number($('exchange-cash-received').value)||0;$('exchange-change-back').textContent=$('exchange-method').value==='efectivo'&&cash>due?`Cambio para entregar: ${money(cash-due)}`:'';}
  async function submitExchange(){const sale=state.selectedExchange;if(!sale)return;const oldItems=[...$('exchange-return-items').querySelectorAll('.exchange-return-line')].map(row=>({venta_item_id:Number(row.dataset.saleItemId),cantidad:Number(row.querySelector('[data-qty]').value)||0})).filter(item=>item.cantidad>0),newItems=[...$('exchange-new-items').querySelectorAll('.exchange-new-line')].map(row=>({producto_id:Number(row.querySelector('[data-product]').value),variante_id:row.querySelector('[data-variant]').value?Number(row.querySelector('[data-variant]').value):null,cantidad:Number(row.querySelector('[data-qty]').value)||0,precio_unitario:Number(row.querySelector('[data-price]').value)||0}));if(!oldItems.length){status('Indica las prendas y cantidades que el cliente entrega.',true);return;}if(!newItems.length||newItems.some(item=>!item.producto_id||item.cantidad<=0||item.precio_unitario<0)){status('Completa referencia, cantidad y precio de las prendas nuevas.',true);return;}for(const row of $('exchange-new-items').querySelectorAll('.exchange-new-line'))if(row.querySelector('[data-variant]').required&&!row.querySelector('[data-variant]').value){status('Selecciona el color y la talla de cada prenda que lo requiera.',true);return;}const returned=oldItems.reduce((sum,item)=>sum+item.cantidad*Number($(`exchange-return-items`).querySelector(`[data-sale-item-id="${item.venta_item_id}"]`).dataset.unitPrice),0),newTotal=newItems.reduce((sum,item)=>sum+item.cantidad*item.precio_unitario,0),due=Math.max(0,newTotal-returned);if(!newTotal){status('El valor de las prendas nuevas debe ser mayor que cero.',true);return;}if(due>0&&$('exchange-method').value==='transferencia'&&(!$('exchange-bank').value||!$('exchange-reference').value.trim())){status('Para la transferencia indica banco y comprobante.',true);return;}if(due>0&&$('exchange-method').value==='efectivo'&&(Number($('exchange-cash-received').value)||0)<due){status(`El efectivo recibido debe cubrir ${money(due)}.`,true);return;}
    const method=$('exchange-method').value,payments=due?[{medio:method,valor:due,valor_recibido:method==='efectivo'?Number($('exchange-cash-received').value)||due:undefined,banco:method==='transferencia'?$('exchange-bank').value:null,referencia_pago:method==='transferencia'?$('exchange-reference').value.trim():null}]:[];const button=$('submit-exchange');button.disabled=true;const {data,error}=await db.rpc('pos_registrar_cambio',{p_venta_origen_id:sale.id,p_items_devolver:oldItems,p_items_nuevos:newItems,p_pagos:payments,p_nota:$('exchange-note').value.trim()||null,p_solicitud_id:crypto.randomUUID()});button.disabled=false;if(error){status(`No se guardó el cambio: ${error.message}`,true);return;}$('exchange-dialog').close();state.selectedExchange=null;await refreshAll();await loadHistory();if(sale.cliente_documento||sale.cliente_telefono){$('customer-document').value=sale.cliente_documento||'';$('customer-phone').value=sale.cliente_telefono||'';await refreshCustomerAccount();}const delta=Number(data.diferencia)||0;status(`Cambio guardado. ${delta>0?`El cliente pagó ${money(delta)}.`:delta<0?`Quedó ${money(Math.abs(delta))} como saldo a favor.`:'El valor quedó igual.'} Venta nueva: ${data.venta_nueva_numero||data.venta_nueva_id}.`);}
  async function submitReturn(){const sale=state.selectedReturn;if(!sale)return;const items=[...$("return-items").querySelectorAll(".return-line")].map(row=>({venta_item_id:Number(row.dataset.saleItemId),cantidad:Number(row.querySelector('[data-quantity="true"]').value)||0,reintegrar_inventario:row.querySelector('[data-restock="true"]').checked})).filter(item=>item.cantidad>0);if(!items.length){status("Indica al menos una unidad devuelta.",true);return;}if(!$("return-reason").value){status("Selecciona el motivo de la devolución.",true);return;}const button=$("submit-return");button.disabled=true;const {data,error}=await db.rpc("pos_registrar_devolucion",{p_venta_id:sale.id,p_items:items,p_motivo:$("return-reason").value,p_nota:$("return-note").value.trim()||null});button.disabled=false;if(error){status(`No se registró la devolución: ${error.message}`,true);return;}$("return-dialog").close();await refreshAll();await loadHistory();status(`Devolución guardada. Valor registrado: ${money(data.valor)}. El ajuste de caja o reembolso debe quedar asentado por separado.`);}

  document.querySelectorAll("[data-password-toggle]").forEach(button=>button.addEventListener("click",()=>{const input=document.getElementById(button.dataset.passwordToggle);const visible=input.type==="password";input.type=visible?"text":"password";button.textContent=visible?"Ocultar":"Mostrar";button.setAttribute("aria-pressed",String(visible));input.focus();}));
  $("login-form").addEventListener("submit",async event=>{event.preventDefault();if(location.protocol==="file:"){status("No se puede iniciar sesión desde file://. En VS Code, abre pos.html con Live Server y entra por http://127.0.0.1:5500/pos.html.",true);return;}status("Validando acceso…");const {data,error}=await db.auth.signInWithPassword({email:$("email").value.trim(),password:$("password").value});if(error){status(`No se pudo iniciar sesión: ${error.message}`,true);return;}await authorizeSession(data.session);});
  $("invite-password-form").addEventListener("submit",async event=>{event.preventDefault();const password=$("invite-password").value,confirm=$("invite-password-confirm").value;if(password.length<8){status("La contraseña debe tener al menos 8 caracteres.",true);return;}if(password!==confirm){status("Las contraseñas no coinciden.",true);return;}const button=$("save-invite-password");button.disabled=true;const {error}=await db.auth.updateUser({password});button.disabled=false;if(error){status(`No se pudo guardar la contraseña: ${error.message}`,true);return;}invitePending=false;history.replaceState(null,"",location.pathname+location.search);$("invite-password-form").reset();await authorizeSession((await db.auth.getSession()).data.session);status("Contraseña creada. Ya puedes trabajar en el POS.");});
  $("logout").addEventListener("click",async()=>{await db.auth.signOut();state.cart.clear();showView(false);status("");});
  document.querySelectorAll(".tab").forEach(tab=>tab.addEventListener("click",async()=>{if(tab.hasAttribute("data-admin-only")&&state.role!=="admin")return;document.querySelectorAll(".tab").forEach(item=>item.classList.toggle("active",item===tab));document.querySelectorAll(".panel").forEach(panel=>panel.classList.toggle("active-panel",panel.id===tab.dataset.panel));if(tab.dataset.panel==="history-panel")await loadHistory();if(tab.dataset.panel==="stock-panel")renderStock();if(tab.dataset.panel==="cash-panel")await refreshCash();if(tab.dataset.panel==="quotes-panel")await refreshQuotes();if(tab.dataset.panel==="users-panel")await loadPosUsers();}));
  $("refresh-pos-users").addEventListener("click",loadPosUsers);
  $("create-pos-user-form").addEventListener("submit",async event=>{event.preventDefault();const button=$("create-pos-user");button.disabled=true;try{await posUsersRequest({action:"crear",nombre:$("pos-user-name").value.trim(),email:$("pos-user-email").value.trim(),rol:$("pos-user-role").value});$("create-pos-user-form").reset();await loadPosUsers();status("Invitación enviada. La persona podrá crear su contraseña desde el correo.");}catch(error){status(`No se pudo invitar al usuario: ${error.message}`,true);}finally{button.disabled=false;}});
  $("pos-users-list").addEventListener("change",event=>{const select=event.target.closest("[data-user-role]");if(select)updatePosUser(select.dataset.userRole,{rol:select.value});});
  $("pos-users-list").addEventListener("click",event=>{const button=event.target.closest("[data-user-active]");if(!button)return;const user=state.posUsers.find(item=>item.user_id===button.dataset.userActive);if(user)updatePosUser(user.user_id,{activo:!user.activo});});
  $("product-search").addEventListener("input",renderProducts);
  $("customer-price-level").addEventListener("change",()=>{for(const item of state.cart.values())if(!item.manualPrice)item.unitPrice=priceFor(item.product,item.quantity);renderCart();});
  $("customer-document").addEventListener("blur",lookupCustomer);
  $("customer-phone").addEventListener("blur",lookupCustomer);
  $("customer-name").addEventListener("input",()=>{state.customerSearchRequest++;state.customerLookupRequest++;clearTimeout(customerNameSearchTimer);if(state.matchedCustomerIdentity)clearCustomerFields({keepFocusField:"customer-name"});else{$("customer-match").textContent="";state.customerCredit=0;$('customer-credit').textContent=`Saldo a favor disponible: ${money(0)}`;$('customer-account-history').hidden=true;$('customer-account-movements').replaceChildren();updatePaymentSummary();}customerNameSearchTimer=setTimeout(searchCustomersByName,180);});
  $("customer-name").addEventListener("focus",()=>{if($("customer-name").value.trim().length>=2){clearTimeout(customerNameSearchTimer);customerNameSearchTimer=setTimeout(searchCustomersByName,0);}});
  $("customer-name").addEventListener("keydown",event=>{if(event.key==="Escape"){hideCustomerSuggestions();return;}if(event.key==="ArrowDown"&&!$("customer-name-suggestions").hidden){event.preventDefault();$("customer-name-suggestions").querySelector("button")?.focus();}});
  $("customer-name-suggestions").addEventListener("keydown",event=>{if(event.key==="Escape"){hideCustomerSuggestions();$("customer-name").focus();}});
  document.addEventListener("pointerdown",event=>{if(!$("customer-name-autocomplete").contains(event.target)){state.customerSearchRequest++;clearTimeout(customerNameSearchTimer);hideCustomerSuggestions();}});
  for(const field of [$('customer-document'),$('customer-phone')])field.addEventListener("input",event=>{state.customerLookupRequest++;if(state.matchedCustomerIdentity&&customerIdentity()!==state.matchedCustomerIdentity){clearCustomerFields({keepFocusField:event.currentTarget.id});}else{state.customerCredit=0;$('customer-credit').textContent=`Saldo a favor disponible: ${money(0)}`;$('customer-account-history').hidden=true;$('customer-account-movements').replaceChildren();updatePaymentSummary();}});
  $('clear-customer').addEventListener("click",()=>{state.customerLookupRequest++;clearCustomerFields();$('customer-match').textContent="Datos del cliente borrados. Puedes ingresar otro cliente; el carrito se conserva.";$('customer-document').focus();});
  $('register-advance').addEventListener("click",openAdvance);
  $('advance-form').addEventListener("submit",submitAdvance);
  $('advance-method').addEventListener("change",toggleAdvanceFields);
  $('close-advance').addEventListener("click",()=>$('advance-dialog').close());
  $('advance-dialog').addEventListener("click",event=>{if(event.target===$('advance-dialog'))$('advance-dialog').close();});
  for(const field of [$('receipt-paper'),$('receipt-font')])field.addEventListener("change",()=>{localStorage.setItem("martextiles-pos-receipt",JSON.stringify({paper:$('receipt-paper').value,font:$('receipt-font').value}));applyReceiptSettings();});
  $('receipt-print').addEventListener("click",()=>{applyReceiptSettings();document.activeElement?.blur?.();window.print();});
  $('close-receipt').addEventListener("click",()=>$('receipt-dialog').close());
  $('receipt-dialog').addEventListener("click",event=>{if(event.target===$('receipt-dialog'))$('receipt-dialog').close();});
  $("delivery-type").addEventListener("change",toggleDeliveryFields);
  $("carrier-name").addEventListener("change",toggleDeliveryFields);
  $("shipping-fee").addEventListener("input",toggleDeliveryFields);
  $("shipping-method").addEventListener("change",toggleDeliveryFields);
  $("shipping-bank").addEventListener("change",updatePaymentSummary);
  $("shipping-reference").addEventListener("input",updatePaymentSummary);
  $("cod-collection-form").addEventListener("submit",submitCodCollection);
  $("credit-collection-form").addEventListener("submit",submitCreditCollection);
  $("credit-collection-method").addEventListener("change",toggleCreditCollectionFields);
  $("close-credit-collection").addEventListener("click",()=>$("credit-collection-dialog").close());
  $("credit-collection-dialog").addEventListener("click",event=>{if(event.target===$("credit-collection-dialog"))$("credit-collection-dialog").close();});
  $("cod-collection-method").addEventListener("change",toggleCodCollectionFields);
  $("close-cod-collection").addEventListener("click",()=>$("cod-collection-dialog").close());
  $("cod-collection-dialog").addEventListener("click",event=>{if(event.target===$("cod-collection-dialog"))$("cod-collection-dialog").close();});
  $("product-search").addEventListener("keydown",event=>{if(event.key!=="Enter")return;event.preventDefault();const product=findProduct(event.currentTarget.value);if(product){if((state.variants.get(product.id)||[]).length){status(`Ref ${product.referencia} tiene colores o tallas; selecciónalos en la tarjeta del producto.`,true);return;}addToCart(product);event.currentTarget.value="";renderProducts();}else status("No encontramos ese código o referencia.",true);});
  $("clear-search").addEventListener("click",()=>{$("product-search").value="";renderProducts();$("product-search").focus();});
  $("add-payment").addEventListener("click",()=>addPaymentRow());
  $("save-quote").addEventListener("click",saveQuote);
  $("update-quote").addEventListener("click",updateQuote);
  $("open-quotes").addEventListener("click",()=>document.querySelector('[data-panel="quotes-panel"]').click());
  $("refresh-quotes").addEventListener("click",refreshQuotes);
  $("quote-search").addEventListener("input",renderQuotes);
  $("complete-sale").addEventListener("click",submitSale);
  $("stock-form").addEventListener("submit",submitStock);
  $("adjust-stock-form").addEventListener("submit",adjustStock);
  $("customer-edit-select").addEventListener("change",loadCustomerEditor);
  $("customer-edit-form").addEventListener("submit",saveCustomer);
  $("delete-customer").addEventListener("click",deleteCustomer);
  $("new-reference-form").addEventListener("submit",createReference);
  document.querySelectorAll("[data-category-select]").forEach(select=>select.addEventListener("change",handleCategorySelect));
  $("configure-variants-form").addEventListener("submit",saveVariants);
  $("config-form").addEventListener("submit",saveConfig);
  $("import-prices").addEventListener("click",importClassPrices);
  $("stock-product").addEventListener("change",()=>{const cfg=state.config.get(Number($("stock-product").value));fillVariantSelects();if(cfg){$("config-product").value=String($("stock-product").value);loadConfigFields();}});
  $("adjust-stock-product").addEventListener("change",()=>{fillVariantSelects();const productId=Number($("adjust-stock-product").value),variants=state.variants.get(productId)||[];if(variants.length===1){$("adjust-stock-variant").value=String(variants[0].id);$("adjust-stock-count").value=String(state.variantStock.get(variants[0].id)||0);}else if(!variants.length){$("adjust-stock-count").value=String(state.stock.get(productId)||0);}});
  $("config-product").addEventListener("change",loadConfigFields);
  $("variant-product").addEventListener("change",loadVariantEditor);
  $("variant-mode").addEventListener("change",()=>{$("variant-edit-fields").hidden=$("variant-mode").value==="ninguno";});
  const toggleNewVariantFields=()=>{const enabled=$("new-variant-mode").value!=="ninguno";$("new-variant-fields").hidden=!enabled;$("new-quantity-field").hidden=enabled;$("new-ref-quantity").disabled=enabled;};
  $("new-variant-mode").addEventListener("change",toggleNewVariantFields);
  $("adjust-stock-variant").addEventListener("change",()=>{$("adjust-stock-count").value=String(state.variantStock.get(Number($("adjust-stock-variant").value))||0);});
  $("stock-search").addEventListener("input",renderStock);
  $("history-search").addEventListener("input",renderHistory);
  $("sale-followup-filter").addEventListener("change",renderHistory);
  $("refresh-history").addEventListener("click",loadHistory);
  $('open-return-lookup').addEventListener('click',()=>{$('return-invoice-search').value='';$('return-invoice-results').replaceChildren();$('return-lookup-dialog').showModal();$('return-invoice-search').focus();});
  $('search-return-invoice').addEventListener('click',searchReturnInvoice);
  $('return-invoice-search').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();searchReturnInvoice();}});
  $('return-lookup-dialog').addEventListener('click',event=>{if(event.target===$('return-lookup-dialog'))$('return-lookup-dialog').close();});
  $("run-report").addEventListener("click",runReport);
  $("export-report").addEventListener("click",exportReport);
  $("export-accountant").addEventListener("click",exportAccountantPackage);
  $("expense-form").addEventListener("submit",saveExpense);
  $('cancel-expense-edit').addEventListener('click',resetExpenseEditor);
  $("expense-method").addEventListener("change",toggleExpensePaymentFields);
  $("expense-category").addEventListener("change",()=>applyExpenseCategoryDefaults({force:state.editingExpenseId===null}));
  $("expense-nature").addEventListener("change",()=>{$("expense-nature").dataset.userEdited="true";applyExpenseNatureDefaults();});
  $("expense-puc").addEventListener("input",()=>{$("expense-puc").dataset.userEdited="true";});
  $("expense-cost-center").addEventListener("change",()=>{$("expense-cost-center").dataset.userEdited="true";});
  $("expense-support-status").addEventListener("change",updateExpenseSupportWarning);
  $("expense-amount").addEventListener("input",updateExpenseSupportWarning);
  $("expense-third-party-document").addEventListener("input",updateExpenseSupportWarning);
  $("refresh-cash").addEventListener("click",refreshCash);
  $("cash-open-form").addEventListener("submit",openCash);
  $("cash-movement-form").addEventListener("submit",saveCashMovement);
  $("cash-close-form").addEventListener("submit",closeCash);
  $("cash-counted-amount").addEventListener("input",()=>{$("cash-close-difference").textContent=`Diferencia al cierre: ${money((Number($("cash-counted-amount").value)||0)-state.cashExpected)}`;});
  $("submit-return").addEventListener("click",submitReturn);
  $('add-exchange-item').addEventListener('click',addExchangeItemRow);
  $('submit-exchange').addEventListener('click',submitExchange);
  $('exchange-method').addEventListener('change',recalcExchange);
  $('exchange-cash-received').addEventListener('input',recalcExchange);
  $('exchange-dialog').addEventListener('click',event=>{if(event.target===$('exchange-dialog'))$('exchange-dialog').close();});
  $("return-dialog").addEventListener("click",event=>{if(event.target===$("return-dialog"))$("return-dialog").close();});
  $("cancel-form").addEventListener("submit",submitCancel);
  $("close-cancel").addEventListener("click",()=>$('cancel-dialog').close());
  $("dismiss-cancel").addEventListener("click",()=>$('cancel-dialog').close());
  $("cancel-dialog").addEventListener("click",event=>{if(event.target===$("cancel-dialog"))$("cancel-dialog").close();});
  addPaymentRow();
  setReportDefaultDates();
  {const today=new Date();$("expense-date").value=`${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,"0")}-${String(today.getDate()).padStart(2,"0")}`;}
  toggleExpensePaymentFields();
  toggleDeliveryFields();
  db.auth.getSession().then(({data})=>authorizeSession(data.session));
  db.auth.onAuthStateChange((_event,session)=>{if(!session)showView(false);});
})();


